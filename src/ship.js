/**
 * CargoShip - Physics-coupled cargo vessel with Matter.js deck/bulkheads,
 * real weight distribution, center-of-mass calculation, stability meter, and capsize/sinking animations.
 */
(function (global) {
  'use strict';

  const { Bodies, Body, Composite } = global.Matter;

  class CargoShip {
    constructor(world, waveSystem) {
      this.world = world;
      this.waveSystem = waveSystem;

      this.baseX = 665;
      this.baseY = 505;
      this.x = this.baseX;
      this.y = this.baseY;
      this.angle = 0;
      this.angularVelocity = 0;
      this.verticalVelocity = 0;

      // Deck layout in local ship coordinates
      this.maxDeckWidth = 420;
      this.deckSpan = 1.0;
      this.deckWidth = 420;
      this.deckCenterOffsetX = 32; // Shifted right of bridge at stern
      this.deckSurfaceLocalY = -24;
      this.deckThickness = 28;

      // Stability metrics (live calculated)
      this.leftWeight = 0;
      this.rightWeight = 0;
      this.totalCargoWeight = 0;
      this.centerOfMassX = 0;
      this.centerOfMassY = 0;
      this.stabilityPct = 100;
      this.stabilityZone = 'green'; // green | yellow | orange | red
      this.tiltDegrees = 0;
      this.capsizeDeg = 26;
      this.weightFactor = 1.0;

      // Capsize & sink animation states
      this.capsizeTimer = 0;
      this.isCapsizing = false;
      this.capsizeDir = 1;
      this.isSinking = false;
      this.sinkProgress = 0;
      this.smokeTimer = 0;
      this.radarAngle = 0;

      this.parts = [];
      this.composite = Composite.create({ label: 'CargoShip' });
      Composite.add(this.world, this.composite);

      this.configure({ deckSpan: 1.0, capsizeDeg: 26, weightFactor: 1.0 });
    }

    configure(options) {
      this.deckSpan = Math.max(0.5, Math.min(1.0, options.deckSpan || 1.0));
      this.deckWidth = Math.round(this.maxDeckWidth * this.deckSpan);
      this.capsizeDeg = options.capsizeDeg || 26;
      this.weightFactor = options.weightFactor || 1.0;

      this.x = this.baseX;
      this.y = this.baseY;
      this.angle = 0;
      this.angularVelocity = 0;
      this.verticalVelocity = 0;
      this.capsizeTimer = 0;
      this.isCapsizing = false;
      this.isSinking = false;
      this.sinkProgress = 0;

      this.leftWeight = 0;
      this.rightWeight = 0;
      this.totalCargoWeight = 0;
      this.centerOfMassX = 0;
      this.centerOfMassY = 0;
      this.stabilityPct = 100;
      this.stabilityZone = 'green';
      this.tiltDegrees = 0;

      this._rebuildPhysicsParts();
      this._syncPhysicsTransforms();
    }

    _rebuildPhysicsParts() {
      Composite.clear(this.composite, false);
      this.parts = [];

      const deckLeftLocal = this.deckCenterOffsetX - this.deckWidth / 2;
      const deckRightLocal = this.deckCenterOffsetX + this.deckWidth / 2;

      const commonOpts = {
        isStatic: true,
        friction: 0.92,
        frictionStatic: 1.0,
        restitution: 0.03,
        slop: 0.01,
        label: 'ShipPart'
      };

      // Main cargo deck floor
      const deckBody = Bodies.rectangle(
        this.x + this.deckCenterOffsetX,
        this.y + this.deckSurfaceLocalY + this.deckThickness / 2,
        this.deckWidth + 16,
        this.deckThickness,
        Object.assign({}, commonOpts, { label: 'ShipDeck' })
      );
      this.parts.push({
        body: deckBody,
        lx: this.deckCenterOffsetX,
        ly: this.deckSurfaceLocalY + this.deckThickness / 2
      });

      // Lower hull body so falling containers glance realistically off the bow/stern hull
      const hullBody = Bodies.rectangle(
        this.x,
        this.y + 18,
        590,
        44,
        Object.assign({}, commonOpts, { friction: 0.5, label: 'ShipHull' })
      );
      this.parts.push({
        body: hullBody,
        lx: 0,
        ly: 18
      });

      // Stern bridge bulkhead wall (prevents containers entering wheelhouse)
      const bridgeWallX = -226;
      const bridgeWall = Bodies.rectangle(
        this.x + bridgeWallX,
        this.y - 74,
        66,
        104,
        Object.assign({}, commonOpts, { friction: 0.4, label: 'ShipBridge' })
      );
      this.parts.push({
        body: bridgeWall,
        lx: bridgeWallX,
        ly: -74
      });

      // Low deck coaming lips at edges of active cargo bay:
      // keeps cargo steady in calm seas, but allows sliding overboard under extreme tilt
      const coamingHeight = 9;
      const leftStop = Bodies.rectangle(
        this.x + deckLeftLocal - 6,
        this.y + this.deckSurfaceLocalY - coamingHeight / 2 + 1,
        10,
        coamingHeight,
        Object.assign({}, commonOpts, { friction: 0.4, label: 'ShipCoaming' })
      );
      const rightStop = Bodies.rectangle(
        this.x + deckRightLocal + 6,
        this.y + this.deckSurfaceLocalY - coamingHeight / 2 + 1,
        10,
        coamingHeight,
        Object.assign({}, commonOpts, { friction: 0.4, label: 'ShipCoaming' })
      );
      this.parts.push(
        { body: leftStop, lx: deckLeftLocal - 6, ly: this.deckSurfaceLocalY - coamingHeight / 2 + 1 },
        { body: rightStop, lx: deckRightLocal + 6, ly: this.deckSurfaceLocalY - coamingHeight / 2 + 1 }
      );

      this.parts.forEach(p => Composite.add(this.composite, p.body));
    }

    localToWorld(lx, ly) {
      const cos = Math.cos(this.angle);
      const sin = Math.sin(this.angle);
      return {
        x: this.x + lx * cos - ly * sin,
        y: this.y + lx * sin + ly * cos
      };
    }

    worldToLocal(wx, wy) {
      const dx = wx - this.x;
      const dy = wy - this.y;
      const cos = Math.cos(-this.angle);
      const sin = Math.sin(-this.angle);
      return {
        x: dx * cos - dy * sin,
        y: dx * sin + dy * cos
      };
    }

    getDeckBoundsLocal() {
      return {
        minX: this.deckCenterOffsetX - this.deckWidth / 2,
        maxX: this.deckCenterOffsetX + this.deckWidth / 2,
        deckY: this.deckSurfaceLocalY
      };
    }

    _syncPhysicsTransforms() {
      for (let i = 0; i < this.parts.length; i++) {
        const part = this.parts[i];
        const worldPos = this.localToWorld(part.lx, part.ly);
        Body.setPosition(part.body, worldPos, true);
        Body.setAngle(part.body, this.angle, true);
      }
    }

    evaluateCargoDistribution(containers) {
      let leftW = 0;
      let rightW = 0;
      let totalW = 0;
      let momentX = 0;
      let momentY = 0;

      const bounds = this.getDeckBoundsLocal();
      const bayCenter = this.deckCenterOffsetX;

      for (let i = 0; i < containers.length; i++) {
        const c = containers[i];
        if (c.lost || c.isDragging || !c.placedOnShip) continue;

        const local = this.worldToLocal(c.body.position.x, c.body.position.y);
        // Only count containers physically within the ship deck horizontal & vertical envelope
        if (
          local.x < bounds.minX - 45 ||
          local.x > bounds.maxX + 45 ||
          local.y > this.deckSurfaceLocalY + 45
        ) {
          continue;
        }

        const relX = local.x - bayCenter;
        const heightAboveDeck = Math.max(0, this.deckSurfaceLocalY - local.y);
        const tons = c.tons;

        totalW += tons;
        momentX += tons * relX;
        momentY += tons * heightAboveDeck;

        if (relX < -8) {
          leftW += tons;
        } else if (relX > 8) {
          rightW += tons;
        } else {
          // Straddling center splits evenly
          leftW += tons * 0.5;
          rightW += tons * 0.5;
        }
      }

      this.leftWeight = Math.round(leftW);
      this.rightWeight = Math.round(rightW);
      this.totalCargoWeight = Math.round(totalW);
      this.centerOfMassX = totalW > 0 ? momentX / totalW : 0;
      this.centerOfMassY = totalW > 0 ? momentY / totalW : 0;

      return { momentX, avgHeight: this.centerOfMassY, totalW };
    }

    update(dt, containers, options = {}) {
      const menuMode = Boolean(options.menuMode);
      this.radarAngle = (this.radarAngle + dt * 1.9) % (Math.PI * 2);

      // Chimney exhaust puffs
      this.smokeTimer += dt;
      if (this.smokeTimer > 0.24 && !this.isSinking) {
        this.smokeTimer = 0;
        const funnelTip = this.localToWorld(-232, -138);
        this.waveSystem.spawnSmoke(funnelTip.x, funnelTip.y);
      }

      if (this.isCapsizing) {
        this._updateCapsize(dt);
        this._syncPhysicsTransforms();
        return;
      }

      const dist = menuMode ? { momentX: 0, avgHeight: 0, totalW: 40 } : this.evaluateCargoDistribution(containers);

      // Metacentric height penalty: tall stacks reduce righting stiffness slightly
      const heightPenalty = Math.max(0.62, 1 - dist.avgHeight / 380);
      const rightingStiffness = 44000 * heightPenalty;

      // Target static list angle from cargo torque
      const cargoTiltRad = (dist.momentX * this.weightFactor) / rightingStiffness;
      const clampedCargoTilt = Math.max(-0.78, Math.min(0.78, cargoTiltRad));

      // Wave slope + dynamic wave roll torque
      const waveSlope = this.waveSystem.getSlopeAt(this.x, 195);
      const waveTorque = this.waveSystem.getWaveTorque();

      const targetAngle = clampedCargoTilt + waveSlope * 0.65 * this.waveSystem.difficultyFactor;
      const springK = 14.5 * heightPenalty;
      const damping = 4.6;

      const angularAccel = springK * (targetAngle - this.angle) - damping * this.angularVelocity + waveTorque;
      this.angularVelocity += angularAccel * dt;
      this.angle += this.angularVelocity * dt;

      // Vertical heave + cargo draft
      const waterY = this.waveSystem.getHeightAt(this.x);
      const cargoDraft = Math.min(24, dist.totalW * 0.082);
      const targetY = waterY - 11 + cargoDraft;
      const heaveAccel = 22 * (targetY - this.y) - 6.2 * this.verticalVelocity;
      this.verticalVelocity += heaveAccel * dt;
      this.y += this.verticalVelocity * dt;

      // Update stability metrics
      this.tiltDegrees = (this.angle * 180) / Math.PI;
      const absTilt = Math.abs(this.tiltDegrees);
      const tiltRatio = absTilt / this.capsizeDeg;
      const imbalanceRatio = dist.totalW > 0
        ? Math.abs(this.leftWeight - this.rightWeight) / Math.max(45, dist.totalW)
        : 0;

      const rawStability = 100 - tiltRatio * 78 - imbalanceRatio * 22;
      this.stabilityPct = Math.round(Math.max(0, Math.min(100, rawStability)));

      if (this.stabilityPct >= 72) {
        this.stabilityZone = 'green';
      } else if (this.stabilityPct >= 48) {
        this.stabilityZone = 'yellow';
      } else if (this.stabilityPct >= 24) {
        this.stabilityZone = 'orange';
      } else {
        this.stabilityZone = 'red';
      }

      if (!menuMode) {
        if (absTilt >= this.capsizeDeg) {
          this.capsizeTimer += dt;
          if (this.capsizeTimer >= 0.85 || absTilt >= this.capsizeDeg + 8) {
            this.triggerCapsize(this.tiltDegrees >= 0 ? 1 : -1);
          }
        } else {
          this.capsizeTimer = Math.max(0, this.capsizeTimer - dt * 1.6);
        }
      }

      this._syncPhysicsTransforms();
    }

    triggerCapsize(direction = 1) {
      if (this.isCapsizing) return;
      this.isCapsizing = true;
      this.isSinking = true;
      this.capsizeDir = direction >= 0 ? 1 : -1;
      this.sinkProgress = 0;
      this.stabilityPct = 0;
      this.stabilityZone = 'red';
      this.waveSystem.spawnSplash(this.x + this.capsizeDir * 110, this.y + 10, 1.8);
    }

    _updateCapsize(dt) {
      this.sinkProgress = Math.min(1, this.sinkProgress + dt * 0.44);
      const targetAngle = this.capsizeDir * 1.15; // ~66 degrees roll
      this.angle += (targetAngle - this.angle) * Math.min(1, dt * 2.2);
      this.y += (58 + 75 * this.sinkProgress) * dt;
      this.tiltDegrees = (this.angle * 180) / Math.PI;

      if (Math.random() < dt * 7) {
        this.waveSystem.spawnSplash(
          this.x + (Math.random() - 0.5) * 280,
          this.waveSystem.getHeightAt(this.x),
          0.9
        );
      }
    }

    getSymmetryDelta() {
      return Math.abs(this.leftWeight - this.rightWeight);
    }

    isSymmetrical(toleranceTons = 25) {
      return this.totalCargoWeight > 0 && this.getSymmetryDelta() <= toleranceTons;
    }
  }

  global.CargoShipGame = global.CargoShipGame || {};
  global.CargoShipGame.CargoShip = CargoShip;
})(window);
