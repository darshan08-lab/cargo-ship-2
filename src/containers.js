/**
 * ContainerManager - Manages container Matter.js bodies, weights/dimensions,
 * drag-and-drop placement preview, stacking validation, and overboard splash detection.
 */
(function (global) {
  'use strict';

  const { Bodies, Body, Composite, Query } = global.Matter;

  class ContainerManager {
    constructor(world, ship, waveSystem, levelData) {
      this.world = world;
      this.ship = ship;
      this.waveSystem = waveSystem;
      this.levelData = levelData;

      this.containers = [];
      this.nextId = 1;
      this.difficulty = levelData.DIFFICULTIES.medium;

      this.selectedContainer = null;
      this.draggedContainer = null;
      this.dragOffset = { x: 0, y: 0 };
      this.previewState = null;

      this.loadedCount = 0;
      this.lostCount = 0;
      this.onContainerLost = null;
      this.onContainerPlaced = null;
    }

    clear(difficulty) {
      for (let i = 0; i < this.containers.length; i++) {
        Composite.remove(this.world, this.containers[i].body);
      }
      this.containers = [];
      this.nextId = 1;
      this.selectedContainer = null;
      this.draggedContainer = null;
      this.previewState = null;
      this.loadedCount = 0;
      this.lostCount = 0;
      if (difficulty) {
        this.difficulty = difficulty;
      }
    }

    spawnPreloaded(spec) {
      const size = this.levelData.CONTAINER_SIZES[spec.size];
      const weight = this.levelData.WEIGHT_CLASSES[spec.weight];
      const bounds = this.ship.getDeckBoundsLocal();
      const clampedX = Math.max(
        bounds.minX + size.width / 2 + 4,
        Math.min(bounds.maxX - size.width / 2 - 4, this.ship.deckCenterOffsetX + (spec.lockedOffset || 0))
      );
      const worldPos = this.ship.localToWorld(clampedX, bounds.deckY - size.height / 2 - 1);

      const container = this._createContainer(spec, worldPos.x, worldPos.y, true);
      container.placedOnShip = true;
      return container;
    }

    spawnFromManifestItem(item, worldX, worldY, manifestIndex) {
      const container = this._createContainer(item, worldX, worldY, false);
      container.manifestIndex = manifestIndex;
      return container;
    }

    _createContainer(spec, x, y, locked) {
      const size = this.levelData.CONTAINER_SIZES[spec.size];
      const weight = this.levelData.WEIGHT_CLASSES[spec.weight];
      const color = this.levelData.CONTAINER_COLORS[spec.color];

      const mass = weight.matterMass * (this.difficulty ? this.difficulty.weightFactor : 1);
      const body = Bodies.rectangle(x, y, size.width, size.height, {
        chamfer: { radius: 3 },
        friction: 0.84,
        frictionStatic: 0.98,
        frictionAir: 0.015,
        restitution: 0.04,
        slop: 0.01,
        label: 'Container'
      });
      Body.setMass(body, mass);

      const container = {
        id: this.nextId++,
        manifestIndex: null,
        colorKey: spec.color,
        color,
        sizeKey: spec.size,
        sizeLabel: size.label,
        weightKey: spec.weight,
        weightLabel: weight.label,
        tons: weight.tons,
        badge: weight.badge,
        width: size.width,
        height: size.height,
        body,
        locked: Boolean(locked),
        placedOnShip: Boolean(locked),
        wasEverPlaced: Boolean(locked),
        lost: false,
        isDragging: false,
        scoredInitialPlacement: Boolean(locked),
        settleFlash: 0
      };

      body.containerRef = container;
      Composite.add(this.world, body);
      this.containers.push(container);
      return container;
    }

    removeContainer(container) {
      if (!container) return;
      Composite.remove(this.world, container.body);
      const idx = this.containers.indexOf(container);
      if (idx !== -1) {
        this.containers.splice(idx, 1);
      }
      if (this.selectedContainer === container) this.selectedContainer = null;
      if (this.draggedContainer === container) {
        this.draggedContainer = null;
        this.previewState = null;
      }
    }

    findContainerAt(wx, wy, touchPadding = 12) {
      // Check in reverse order so top-most containers are picked first
      for (let i = this.containers.length - 1; i >= 0; i--) {
        const c = this.containers[i];
        if (c.lost) continue;
        const dx = wx - c.body.position.x;
        const dy = wy - c.body.position.y;
        const cos = Math.cos(-c.body.angle);
        const sin = Math.sin(-c.body.angle);
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;

        if (
          Math.abs(lx) <= c.width / 2 + touchPadding &&
          Math.abs(ly) <= c.height / 2 + touchPadding
        ) {
          return c;
        }
      }
      return null;
    }

    startDrag(container, wx, wy, touchLiftY = 0) {
      if (!container || container.locked || container.lost) return false;

      this.selectedContainer = container;
      this.draggedContainer = container;
      container.isDragging = true;
      container.body.isSensor = true;
      container.body.collisionFilter.mask = 0;

      Body.setVelocity(container.body, { x: 0, y: 0 });
      Body.setAngularVelocity(container.body, 0);

      this.dragOffset = { x: 0, y: -touchLiftY };
      this.moveDrag(wx, wy);
      return true;
    }

    moveDrag(wx, wy) {
      const c = this.draggedContainer;
      if (!c) return;

      const minX = 65 + c.width / 2;
      const maxX = 1215 - c.width / 2;
      const minY = 72 + c.height / 2;
      const maxY = this.waveSystem.baseWaterlineY - 28;

      const clampedX = Math.max(minX, Math.min(maxX, wx + this.dragOffset.x));
      const clampedY = Math.max(minY, Math.min(maxY, wy + this.dragOffset.y));

      Body.setPosition(c.body, { x: clampedX, y: clampedY });
      Body.setAngle(c.body, this.ship.angle * 0.45);
      Body.setVelocity(c.body, { x: 0, y: 0 });
      Body.setAngularVelocity(c.body, 0);

      this.previewState = this._computePlacementPreview(c);
    }

    _computePlacementPreview(container) {
      const bounds = this.ship.getDeckBoundsLocal();
      const local = this.ship.worldToLocal(container.body.position.x, container.body.position.y);
      const halfW = container.width / 2;
      const halfH = container.height / 2;

      const minValidX = bounds.minX + halfW + 4;
      const maxValidX = bounds.maxX - halfW - 4;

      const inHorizontalDeck = local.x >= minValidX - 18 && local.x <= maxValidX + 18;
      const clampedLocalX = Math.max(minValidX, Math.min(maxValidX, local.x));

      // Highest resting surface at clampedLocalX
      let surfaceLocalY = bounds.deckY;
      let supportingBody = null;

      for (let i = 0; i < this.containers.length; i++) {
        const other = this.containers[i];
        if (other === container || other.lost || other.isDragging) continue;

        const otherLocal = this.ship.worldToLocal(other.body.position.x, other.body.position.y);
        const horizontalOverlap = Math.abs(clampedLocalX - otherLocal.x) < (halfW + other.width / 2 - 8);
        if (horizontalOverlap) {
          const otherTopY = otherLocal.y - other.height / 2;
          if (otherTopY < surfaceLocalY) {
            surfaceLocalY = otherTopY;
            supportingBody = other;
          }
        }
      }

      const targetLocalY = surfaceLocalY - halfH;
      const stackHeight = bounds.deckY - surfaceLocalY;
      const tooHigh = stackHeight > 220;
      const valid = inHorizontalDeck && !tooHigh && local.y < bounds.deckY + 55;

      const worldPos = this.ship.localToWorld(clampedLocalX, targetLocalY);

      return {
        valid,
        inDeckZone: inHorizontalDeck,
        localX: clampedLocalX,
        localY: targetLocalY,
        worldX: worldPos.x,
        worldY: worldPos.y,
        angle: this.ship.angle,
        width: container.width,
        height: container.height,
        supportingBody,
        tooHigh
      };
    }

    endDrag() {
      const c = this.draggedContainer;
      if (!c) return { action: 'none' };

      const preview = this._computePlacementPreview(c);
      this.draggedContainer = null;
      this.previewState = null;

      c.isDragging = false;
      c.body.isSensor = false;
      c.body.collisionFilter.mask = 0xFFFFFFFF;

      if (preview && preview.valid) {
        // Snap gently just above the preview resting surface so Matter.js settles it cleanly without interpenetration
        const dropPos = this.ship.localToWorld(preview.localX, Math.min(preview.localY - 3, this.ship.worldToLocal(c.body.position.x, c.body.position.y).y));
        const finalPos = this.ship.worldToLocal(c.body.position.x, c.body.position.y).y > preview.localY - 4
          ? this.ship.localToWorld(preview.localX, preview.localY - 4)
          : { x: c.body.position.x, y: c.body.position.y };

        Body.setPosition(c.body, finalPos);
        Body.setAngle(c.body, this.ship.angle);
        Body.setVelocity(c.body, { x: 0, y: 1.4 });
        Body.setAngularVelocity(c.body, 0);

        const isFirstPlacement = !c.scoredInitialPlacement;
        c.placedOnShip = true;
        c.wasEverPlaced = true;
        c.scoredInitialPlacement = true;
        c.settleFlash = 1.0;

        const placementQuality = Math.max(0, 1 - Math.abs(preview.localX - this.ship.deckCenterOffsetX) / (this.ship.deckWidth / 2));
        if (this.onContainerPlaced) {
          this.onContainerPlaced(c, isFirstPlacement, placementQuality);
        }
        return { action: 'placed', container: c, firstTime: isFirstPlacement };
      }

      // Dropped outside deck area -> falls with gravity into the ocean
      Body.setVelocity(c.body, { x: 0, y: 1.5 });
      return { action: 'dropped_outside', container: c };
    }

    update(dt) {
      const bounds = this.ship.getDeckBoundsLocal();
      let activeOnShip = 0;

      for (let i = 0; i < this.containers.length; i++) {
        const c = this.containers[i];
        if (c.settleFlash > 0) {
          c.settleFlash = Math.max(0, c.settleFlash - dt * 2.5);
        }
        if (c.lost || c.isDragging) continue;

        const waterY = this.waveSystem.getHeightAt(c.body.position.x);
        // Check if container fell overboard into the sea
        if (c.body.position.y > waterY + 14) {
          c.lost = true;
          c.placedOnShip = false;
          this.lostCount++;
          this.waveSystem.spawnSplash(c.body.position.x, waterY, 1.25);

          // Slow buoyancy sink in water
          Body.setVelocity(c.body, { x: c.body.velocity.x * 0.3, y: 1.2 });
          c.body.frictionAir = 0.14;

          if (this.selectedContainer === c) {
            this.selectedContainer = null;
          }
          if (this.onContainerLost) {
            this.onContainerLost(c);
          }
          continue;
        }

        // Clean up deep sunken bodies off-screen
        if (c.body.position.y > 760) continue;

        const local = this.ship.worldToLocal(c.body.position.x, c.body.position.y);
        const onDeckSpan =
          local.x >= bounds.minX - 24 &&
          local.x <= bounds.maxX + 24 &&
          local.y <= bounds.deckY + 26 &&
          c.body.speed < 3.5;

        if (onDeckSpan) {
          c.placedOnShip = true;
          activeOnShip++;
        } else if (c.body.position.y > this.ship.y + 35) {
          c.placedOnShip = false;
        }
      }

      // Count non-preloaded containers currently safely on the ship
      let playerLoaded = 0;
      for (let i = 0; i < this.containers.length; i++) {
        const c = this.containers[i];
        if (!c.locked && !c.lost && !c.isDragging && c.placedOnShip) {
          playerLoaded++;
        }
      }
      this.loadedCount = playerLoaded;
    }

    getSettledPlayerContainers() {
      return this.containers.filter(c => !c.locked && !c.lost && !c.isDragging && c.placedOnShip);
    }

    getAllActiveContainers() {
      return this.containers.filter(c => !c.lost);
    }
  }

  global.CargoShipGame = global.CargoShipGame || {};
  global.CargoShipGame.ContainerManager = ContainerManager;
})(window);
