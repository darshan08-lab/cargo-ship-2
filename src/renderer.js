/**
 * GameRenderer - High-DPI, 60fps-optimized HTML5 Canvas 2D renderer for Cargo Ship: Balance the Ocean.
 * Handles responsive landscape & portrait camera framing, sky/harbor/waves, detailed side-view ship,
 * corrugated containers, placement previews, particles, and floating score popups.
 */
(function (global) {
  'use strict';

  class GameRenderer {
    constructor(canvas, waveSystem, ship, containerManager) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.waveSystem = waveSystem;
      this.ship = ship;
      this.containerManager = containerManager;

      this.dpr = 1;
      this.cssWidth = 1280;
      this.cssHeight = 720;
      this.isPortrait = false;
      this.lowFx = false;

      // Camera transform mapping world (1280x720 reference) -> CSS pixels
      this.cam = {
        scale: 1,
        offsetX: 0,
        offsetY: 0
      };

      this.clouds = this._initClouds();
      this.popups = [];
      this.showGuides = true;
    }

    _initClouds() {
      const clouds = [];
      for (let i = 0; i < 7; i++) {
        clouds.push({
          x: i * 220 + Math.random() * 90,
          y: 55 + Math.random() * 140,
          scale: 0.65 + Math.random() * 0.7,
          speed: 8 + Math.random() * 12
        });
      }
      return clouds;
    }

    resize(lowFx) {
      this.lowFx = Boolean(lowFx);
      const rect = this.canvas.getBoundingClientRect();
      this.cssWidth = Math.max(320, rect.width || global.innerWidth);
      this.cssHeight = Math.max(240, rect.height || global.innerHeight);
      this.isPortrait = this.cssHeight > this.cssWidth * 1.05;

      const maxDpr = this.lowFx ? 1.25 : 2;
      this.dpr = Math.min(global.devicePixelRatio || 1, maxDpr);

      this.canvas.width = Math.round(this.cssWidth * this.dpr);
      this.canvas.height = Math.round(this.cssHeight * this.dpr);

      if (this.isPortrait) {
        // Frame tightly around the ship (approx 760 world units wide) so mobile portrait stays playable
        const targetWorldW = 760;
        const scale = this.cssWidth / targetWorldW;
        this.cam.scale = scale;
        this.cam.offsetX = this.cssWidth / 2 - this.ship.baseX * scale;
        // Position ship in upper-middle half so bottom cargo dock never covers deck
        this.cam.offsetY = this.cssHeight * 0.48 - 475 * scale;
      } else {
        // Landscape: fit 1240x640 world cleanly while keeping deck clear of left dock & top HUD
        const scaleX = this.cssWidth / 1240;
        const scaleY = this.cssHeight / 670;
        const scale = Math.min(scaleX, scaleY);
        this.cam.scale = scale;
        this.cam.offsetX = this.cssWidth / 2 - 640 * scale;
        this.cam.offsetY = this.cssHeight * 0.52 - 385 * scale;
      }
    }

    screenToWorld(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return {
        x: (sx - this.cam.offsetX) / this.cam.scale,
        y: (sy - this.cam.offsetY) / this.cam.scale
      };
    }

    addPopup(text, x, y, color = '#ffd166') {
      this.popups.push({
        text,
        x,
        y,
        color,
        life: 0,
        maxLife: 1.25
      });
    }

    update(dt) {
      for (let i = 0; i < this.clouds.length; i++) {
        const cl = this.clouds[i];
        cl.x += cl.speed * dt;
        if (cl.x > 1650) {
          cl.x = -260;
        }
      }
      for (let i = this.popups.length - 1; i >= 0; i--) {
        const p = this.popups[i];
        p.life += dt;
        p.y -= 36 * dt;
        if (p.life >= p.maxLife) {
          this.popups.splice(i, 1);
        }
      }
    }

    render(options = {}) {
      const ctx = this.ctx;
      const w = this.cssWidth;
      const h = this.cssHeight;

      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      // 1. Sky backdrop (full viewport)
      this._drawSky(ctx, w, h);

      // Apply world camera
      ctx.save();
      ctx.translate(this.cam.offsetX, this.cam.offsetY);
      ctx.scale(this.cam.scale, this.cam.scale);

      // 2. Sun / Storm Clouds / Distant Harbor
      this._drawCelestialAndClouds(ctx);
      this._drawDistantHarbor(ctx);

      // 3. Back Ocean Wave Layer
      this._drawWaveLayer(ctx, true);

      // 4. Cargo Ship
      this._drawCargoShip(ctx, options.menuMode);

      // 5. Placement Preview & Active Deck Guides
      if (!options.menuMode) {
        this._drawPlacementGuide(ctx);
      }

      // 6. Containers (non-dragged first, dragged on top)
      const list = this.containerManager.containers;
      for (let i = 0; i < list.length; i++) {
        if (!list[i].isDragging) {
          this._drawContainer(ctx, list[i], list[i] === this.containerManager.selectedContainer);
        }
      }
      if (this.containerManager.draggedContainer) {
        this._drawContainer(ctx, this.containerManager.draggedContainer, true);
      }

      // 7. Foreground Translucent Waves & Particles
      this._drawWaveLayer(ctx, false);
      this._drawParticles(ctx);
      this._drawRain(ctx);
      this._drawPopups(ctx);

      ctx.restore();

      // 8. Critical Instability Screen Vignette (full screen)
      if (!options.menuMode && (this.ship.stabilityZone === 'red' || this.ship.isCapsizing)) {
        const pulse = 0.16 + 0.12 * Math.sin(this.waveSystem.time * 8);
        const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, Math.max(w, h) * 0.72);
        grad.addColorStop(0, 'rgba(230, 57, 70, 0)');
        grad.addColorStop(1, `rgba(220, 38, 38, ${pulse.toFixed(3)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }

      // Lightning flash overlay
      if (this.waveSystem.lightningAlpha > 0) {
        ctx.fillStyle = `rgba(235, 246, 255, ${this.waveSystem.lightningAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.restore();
    }

    _drawSky(ctx, w, h) {
      const mode = this.waveSystem.mode;
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      if (mode === 'storm') {
        grad.addColorStop(0, '#18283e');
        grad.addColorStop(0.5, '#304966');
        grad.addColorStop(1, '#58728c');
      } else if (mode === 'moderate') {
        grad.addColorStop(0, '#3a86c8');
        grad.addColorStop(0.55, '#78bce6');
        grad.addColorStop(1, '#bce3f7');
      } else {
        grad.addColorStop(0, '#228be6');
        grad.addColorStop(0.55, '#74c0fc');
        grad.addColorStop(1, '#d0ebff');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    _drawCelestialAndClouds(ctx) {
      const mode = this.waveSystem.mode;

      // Sun in calm/moderate
      if (mode !== 'storm') {
        const sunX = 1040;
        const sunY = 125;
        const sunGrad = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 85);
        sunGrad.addColorStop(0, 'rgba(255, 245, 195, 0.98)');
        sunGrad.addColorStop(0.35, 'rgba(255, 228, 130, 0.45)');
        sunGrad.addColorStop(1, 'rgba(255, 228, 130, 0)');
        ctx.fillStyle = sunGrad;
        ctx.beginPath();
        ctx.arc(sunX, sunY, 85, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fff5b8';
        ctx.beginPath();
        ctx.arc(sunX, sunY, 32, 0, Math.PI * 2);
        ctx.fill();
      }

      // Clouds
      const cloudFill = mode === 'storm' ? 'rgba(130, 148, 170, 0.72)'
        : mode === 'moderate' ? 'rgba(244, 250, 255, 0.85)'
        : 'rgba(255, 255, 255, 0.9)';

      ctx.fillStyle = cloudFill;
      for (let i = 0; i < this.clouds.length; i++) {
        const cl = this.clouds[i];
        ctx.save();
        ctx.translate(cl.x, cl.y);
        ctx.scale(cl.scale, cl.scale);
        ctx.beginPath();
        ctx.arc(0, 0, 24, 0, Math.PI * 2);
        ctx.arc(24, -10, 30, 0, Math.PI * 2);
        ctx.arc(54, -4, 24, 0, Math.PI * 2);
        ctx.arc(74, 4, 18, 0, Math.PI * 2);
        ctx.arc(-20, 5, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    _drawDistantHarbor(ctx) {
      const horizonY = 485;
      const isStorm = this.waveSystem.mode === 'storm';

      // Distant coastline / islands
      ctx.fillStyle = isStorm ? '#293d52' : '#6c98b5';
      ctx.beginPath();
      ctx.moveTo(-400, horizonY);
      ctx.lineTo(-120, horizonY - 26);
      ctx.lineTo(130, horizonY - 12);
      ctx.lineTo(310, horizonY - 30);
      ctx.lineTo(540, horizonY - 8);
      ctx.lineTo(840, horizonY - 18);
      ctx.lineTo(1180, horizonY - 34);
      ctx.lineTo(1480, horizonY - 14);
      ctx.lineTo(1650, horizonY);
      ctx.closePath();
      ctx.fill();

      // Distant port quay & warehouses on left
      ctx.fillStyle = isStorm ? '#223346' : '#537a96';
      ctx.fillRect(60, horizonY - 38, 175, 38);
      ctx.fillRect(92, horizonY - 58, 56, 20);
      ctx.fillRect(164, horizonY - 50, 48, 12);

      // Harbor gantry cranes silhouette
      ctx.strokeStyle = isStorm ? '#364d66' : '#3a627d';
      ctx.lineWidth = 4;
      const craneXs = [110, 205];
      for (let i = 0; i < craneXs.length; i++) {
        const cx = craneXs[i];
        ctx.beginPath();
        ctx.moveTo(cx - 12, horizonY - 38);
        ctx.lineTo(cx, horizonY - 128);
        ctx.lineTo(cx + 12, horizonY - 38);
        ctx.moveTo(cx - 26, horizonY - 115);
        ctx.lineTo(cx + 58, horizonY - 124);
        ctx.stroke();

        // Hanging crane cable
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx + 42, horizonY - 122);
        ctx.lineTo(cx + 42, horizonY - 76);
        ctx.stroke();
        ctx.lineWidth = 4;
      }

      // Distant Lighthouse on right headland
      const lx = 1155;
      const ly = horizonY - 32;
      ctx.fillStyle = isStorm ? '#354b62' : '#d6e4ef';
      ctx.beginPath();
      ctx.moveTo(lx - 10, ly);
      ctx.lineTo(lx - 6, ly - 54);
      ctx.lineTo(lx + 6, ly - 54);
      ctx.lineTo(lx + 10, ly);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#c84b31';
      ctx.fillRect(lx - 7, ly - 38, 14, 12);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(lx - 5, ly - 62, 10, 8);

      // Lighthouse beam sweep
      if (!this.lowFx) {
        const beamDir = Math.sin(this.waveSystem.time * 0.8);
        ctx.save();
        ctx.translate(lx, ly - 58);
        ctx.globalAlpha = isStorm ? 0.24 : 0.11;
        ctx.fillStyle = '#fff3b0';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(beamDir * 170 - 25, -48);
        ctx.lineTo(beamDir * 170 + 25, -22);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    _drawWaveLayer(ctx, isBack) {
      const startX = -900;
      const endX = 2200;
      const step = this.lowFx ? 28 : 18;
      const yShift = isBack ? -10 : 8;
      const tOffset = isBack ? 1.7 : 0;
      const mode = this.waveSystem.mode;

      ctx.beginPath();
      ctx.moveTo(startX, 2600);
      for (let x = startX; x <= endX; x += step) {
        const y = this.waveSystem.getHeightAt(x, tOffset) + yShift;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(endX, 2600);
      ctx.closePath();

      if (isBack) {
        ctx.fillStyle = mode === 'storm' ? '#123654' : mode === 'moderate' ? '#175e8a' : '#1b72a4';
        ctx.fill();
      } else {
        const waterGrad = ctx.createLinearGradient(0, 480, 0, 1250);
        if (mode === 'storm') {
          waterGrad.addColorStop(0, 'rgba(18, 66, 98, 0.84)');
          waterGrad.addColorStop(1, 'rgba(7, 26, 46, 0.99)');
        } else if (mode === 'moderate') {
          waterGrad.addColorStop(0, 'rgba(24, 114, 168, 0.80)');
          waterGrad.addColorStop(1, 'rgba(8, 49, 86, 0.98)');
        } else {
          waterGrad.addColorStop(0, 'rgba(32, 138, 198, 0.78)');
          waterGrad.addColorStop(1, 'rgba(10, 62, 108, 0.98)');
        }
        ctx.fillStyle = waterGrad;
        ctx.fill();

        // Crisp white foam crest line
        ctx.beginPath();
        for (let x = startX; x <= endX; x += step) {
          const y = this.waveSystem.getHeightAt(x, tOffset) + yShift;
          if (x === startX) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = mode === 'storm' ? 'rgba(220, 240, 255, 0.65)' : 'rgba(255, 255, 255, 0.6)';
        ctx.lineWidth = mode === 'storm' ? 3.5 : 2.5;
        ctx.stroke();
      }
    }

    _drawCargoShip(ctx, menuMode) {
      const s = this.ship;
      const bounds = s.getDeckBoundsLocal();

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);

      // 1. Bridge Superstructure (at stern / left side: x = -272 to -190)
      ctx.save();
      // Funnel / Smokestack
      ctx.fillStyle = '#c83e37';
      ctx.strokeStyle = '#152538';
      ctx.lineWidth = 2.5;
      this._roundRect(ctx, -244, -142, 24, 38, 3, true, true);
      ctx.fillStyle = '#1b263b';
      ctx.fillRect(-244, -142, 24, 10);

      // Mast & rotating radar
      ctx.strokeStyle = '#d9e4ec';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-212, -110);
      ctx.lineTo(-212, -158);
      ctx.moveTo(-224, -138);
      ctx.lineTo(-200, -138);
      ctx.stroke();

      // Rotating radar scanner
      const radarSpan = Math.abs(Math.cos(s.radarAngle)) * 14 + 3;
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(-212 - radarSpan / 2, -162, radarSpan, 4);

      // Bridge Tower Main Body
      ctx.fillStyle = '#f1f5f9';
      ctx.strokeStyle = '#243b55';
      ctx.lineWidth = 2.5;
      this._roundRect(ctx, -264, -110, 74, 86, 4, true, true);

      // Bridge Upper Wheelhouse overhang
      ctx.fillStyle = '#ffffff';
      this._roundRect(ctx, -270, -116, 86, 28, 4, true, true);

      // Wheelhouse panoramic blue glass windows
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-262, -110, 70, 12);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(-258, -108, 22, 4);

      // Lower deck cabin portholes & doors
      ctx.fillStyle = '#334e68';
      ctx.fillRect(-252, -74, 16, 10);
      ctx.fillRect(-226, -74, 16, 10);
      ctx.fillRect(-252, -52, 16, 10);
      ctx.fillRect(-226, -52, 16, 10);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(-204, -50, 9, 22);

      // Navigation port/starboard indicator light
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(-188, -104, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Orange lifeboat mounted on side davit
      ctx.fillStyle = '#f97316';
      ctx.strokeStyle = '#7c2d12';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(-262, -48, 12, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // 2. Main Cargo Ship Hull
      ctx.save();
      ctx.beginPath();
      // Stern -> keel -> bulbous bow -> foredeck -> deck line
      ctx.moveTo(-292, -24);
      ctx.lineTo(-284, 36);
      ctx.quadraticCurveTo(-280, 52, -248, 54);
      ctx.lineTo(255, 54);
      ctx.quadraticCurveTo(295, 52, 308, 30); // Bulbous bow curve
      ctx.quadraticCurveTo(318, 6, 326, -24); // Bow flare
      ctx.lineTo(-292, -24);
      ctx.closePath();

      // Clip to hull shape for two-tone upper/lower hull paint
      ctx.save();
      ctx.clip();

      // Upper navy hull
      const upperHullGrad = ctx.createLinearGradient(0, -24, 0, 26);
      upperHullGrad.addColorStop(0, '#24476e');
      upperHullGrad.addColorStop(1, '#162f4b');
      ctx.fillStyle = upperHullGrad;
      ctx.fillRect(-310, -28, 650, 52);

      // White boot-topping waterline stripe
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(-310, 21, 650, 5);

      // Anti-fouling red lower hull
      const lowerHullGrad = ctx.createLinearGradient(0, 26, 0, 58);
      lowerHullGrad.addColorStop(0, '#b93126');
      lowerHullGrad.addColorStop(1, '#7a1c15');
      ctx.fillStyle = lowerHullGrad;
      ctx.fillRect(-310, 26, 650, 34);

      // Hull plate rib details
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1.5;
      for (let rx = -240; rx <= 260; rx += 55) {
        ctx.beginPath();
        ctx.moveTo(rx, -20);
        ctx.lineTo(rx, 52);
        ctx.stroke();
      }
      ctx.restore();

      // Hull outer stroke
      ctx.strokeStyle = '#0c1b2e';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Gold deck coaming trim rail
      ctx.fillStyle = '#f5b041';
      ctx.fillRect(-290, -25, 614, 6);

      // Bow anchor & hawsehole
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(286, -4, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(286, -4);
      ctx.lineTo(286, 12);
      ctx.arc(286, 12, 6, 0.2, Math.PI - 0.2);
      ctx.stroke();

      // Plimsoll load line mark
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(25, 23, 6, 0, Math.PI * 2);
      ctx.moveTo(15, 23);
      ctx.lineTo(35, 23);
      ctx.stroke();

      // Ship name on bow
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('MV OCEAN BALANCER', 202, 2);

      // Portholes along hull
      ctx.fillStyle = '#fde68a';
      for (let px = -245; px <= -145; px += 24) {
        ctx.beginPath();
        ctx.arc(px, -3, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 3. Active Cargo Deck Surface & Restricted Zones
      const fullLeft = s.deckCenterOffsetX - s.maxDeckWidth / 2;
      const fullRight = s.deckCenterOffsetX + s.maxDeckWidth / 2;

      // Unused outer deck areas (shown with hazard stripes when deckSpan < 1)
      if (s.deckSpan < 0.99) {
        ctx.fillStyle = '#334155';
        if (bounds.minX > fullLeft) {
          ctx.fillRect(fullLeft, -28, bounds.minX - fullLeft, 5);
        }
        if (bounds.maxX < fullRight) {
          ctx.fillRect(bounds.maxX, -28, fullRight - bounds.maxX, 5);
        }
      }

      // Active deck steel platform
      ctx.fillStyle = '#475569';
      ctx.fillRect(bounds.minX, -27, s.deckWidth, 5);

      // Coaming posts at edges of active cargo bay
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.5;
      this._roundRect(ctx, bounds.minX - 9, -34, 9, 11, 2, true, true);
      this._roundRect(ctx, bounds.maxX, -34, 9, 11, 2, true, true);

      // Center balance triangle marker on deck
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(s.deckCenterOffsetX, -22);
      ctx.lineTo(s.deckCenterOffsetX - 6, -13);
      ctx.lineTo(s.deckCenterOffsetX + 6, -13);
      ctx.closePath();
      ctx.fill();

      // Live Center-of-Mass marker on hull when cargo loaded
      if (!menuMode && this.showGuides && s.totalCargoWeight > 0) {
        const comX = Math.max(bounds.minX, Math.min(bounds.maxX, s.deckCenterOffsetX + s.centerOfMassX));
        const comColor = s.stabilityZone === 'green' ? '#22c55e'
          : s.stabilityZone === 'yellow' ? '#eab308'
          : s.stabilityZone === 'orange' ? '#f97316' : '#ef4444';

        ctx.fillStyle = comColor;
        ctx.beginPath();
        ctx.moveTo(comX, -31);
        ctx.lineTo(comX - 5, -39);
        ctx.lineTo(comX + 5, -39);
        ctx.closePath();
        ctx.fill();
      }

      // Foredeck bow rail
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(260, -25);
      ctx.lineTo(260, -37);
      ctx.lineTo(318, -37);
      ctx.lineTo(324, -25);
      ctx.stroke();

      ctx.restore();
    }

    _drawPlacementGuide(ctx) {
      const preview = this.containerManager.previewState;
      const dragged = this.containerManager.draggedContainer;
      if (!dragged || !preview) return;

      const s = this.ship;
      const bounds = s.getDeckBoundsLocal();

      // Highlight valid cargo deck zone subtly
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.strokeStyle = preview.valid ? 'rgba(56, 239, 125, 0.7)' : 'rgba(248, 113, 113, 0.7)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.strokeRect(bounds.minX, bounds.deckY - 175, s.deckWidth, 175);
      ctx.setLineDash([]);
      ctx.restore();

      // Vertical drop laser guide from dragged container to preview target
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(dragged.body.position.x, dragged.body.position.y + dragged.height / 2);
      ctx.lineTo(preview.worldX, preview.worldY);
      ctx.strokeStyle = preview.valid ? 'rgba(74, 222, 128, 0.75)' : 'rgba(248, 113, 113, 0.75)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Ghost placement rectangle on target surface
      ctx.save();
      ctx.translate(preview.worldX, preview.worldY);
      ctx.rotate(preview.angle);
      ctx.fillStyle = preview.valid ? 'rgba(34, 197, 94, 0.24)' : 'rgba(239, 68, 68, 0.25)';
      ctx.strokeStyle = preview.valid ? '#4ade80' : '#f87171';
      ctx.lineWidth = 2.5;
      this._roundRect(ctx, -preview.width / 2, -preview.height / 2, preview.width, preview.height, 4, true, true);
      ctx.restore();
    }

    _drawContainer(ctx, c, isSelected) {
      const pos = c.body.position;
      const w = c.width;
      const h = c.height;

      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(c.body.angle);

      if (c.isDragging) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 8;
        ctx.scale(1.04, 1.04);
      }

      // Main painted corrugated steel body
      ctx.fillStyle = c.color.fill;
      ctx.strokeStyle = c.color.dark;
      ctx.lineWidth = 2.2;
      this._roundRect(ctx, -w / 2, -h / 2, w, h, 3, true, true);

      // Clear shadow for interior details
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      // Top highlight & bottom shadow bevel
      ctx.fillStyle = c.color.light;
      ctx.fillRect(-w / 2 + 4, -h / 2 + 2, w - 8, 4);
      ctx.fillStyle = c.color.dark;
      ctx.fillRect(-w / 2 + 4, h / 2 - 5, w - 8, 3);

      // Corrugated vertical steel ribs
      ctx.strokeStyle = c.color.dark;
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 0.42;
      for (let rx = -w / 2 + 10; rx <= w / 2 - 10; rx += 9) {
        ctx.beginPath();
        ctx.moveTo(rx, -h / 2 + 6);
        ctx.lineTo(rx, h / 2 - 6);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Corner castings
      ctx.fillStyle = c.color.dark;
      const cw = 6;
      ctx.fillRect(-w / 2, -h / 2, cw, cw);
      ctx.fillRect(w / 2 - cw, -h / 2, cw, cw);
      ctx.fillRect(-w / 2, h / 2 - cw, cw, cw);
      ctx.fillRect(w / 2 - cw, h / 2 - cw, cw, cw);

      // Center weight badge plate
      const badgeW = Math.min(w - 14, 38);
      const badgeH = 16;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      this._roundRect(ctx, -badgeW / 2, -badgeH / 2, badgeW, badgeH, 3, true, false);

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 10.5px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.badge, 0, 0.5);

      // Lock indicator icon for preloaded mission containers
      if (c.locked) {
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 1.2;
        ctx.fillRect(w / 2 - 14, -h / 2 + 4, 9, 8);
        ctx.strokeRect(w / 2 - 14, -h / 2 + 4, 9, 8);
        ctx.beginPath();
        ctx.arc(w / 2 - 9.5, -h / 2 + 4, 3, Math.PI, 0);
        ctx.stroke();
      }

      // Placement settle flash
      if (c.settleFlash > 0) {
        ctx.strokeStyle = `rgba(255, 255, 255, ${c.settleFlash.toFixed(2)})`;
        ctx.lineWidth = 3;
        this._roundRect(ctx, -w / 2 - 2, -h / 2 - 2, w + 4, h + 4, 4, false, true);
      }

      // Selection / active outline
      if (isSelected && !c.lost) {
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2.8;
        this._roundRect(ctx, -w / 2 - 3, -h / 2 - 3, w + 6, h + 6, 5, false, true);
      }

      ctx.restore();

      // World-space upright weight tooltip when selected or dragged
      if ((isSelected || c.isDragging) && !c.lost) {
        ctx.save();
        const label = `${c.weightLabel} · ${c.badge}${c.locked ? ' (Locked)' : ''}`;
        ctx.font = '700 11.5px "Segoe UI", system-ui, sans-serif';
        const textW = ctx.measureText(label).width;
        const pillW = textW + 18;
        const pillH = 22;
        const px = pos.x - pillW / 2;
        const py = pos.y - h / 2 - 32;

        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.5;
        this._roundRect(ctx, px, py, pillW, pillH, 11, true, true);

        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, pos.x, py + pillH / 2 + 0.5);
        ctx.restore();
      }
    }

    _drawParticles(ctx) {
      const pts = this.waveSystem.particles;
      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        const alpha = Math.max(0, 1 - pt.life / pt.maxLife);
        ctx.save();
        ctx.globalAlpha = pt.type === 'smoke' ? alpha * 0.45 : alpha;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    _drawRain(ctx) {
      const rain = this.waveSystem.rain;
      if (!rain.length) return;
      ctx.save();
      ctx.strokeStyle = 'rgba(205, 230, 255, 0.38)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < rain.length; i++) {
        const r = rain[i];
        ctx.moveTo(r.x, r.y);
        ctx.lineTo(r.x - r.len * 0.25, r.y + r.len);
      }
      ctx.stroke();
      ctx.restore();
    }

    _drawPopups(ctx) {
      for (let i = 0; i < this.popups.length; i++) {
        const p = this.popups[i];
        const alpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = '800 15px "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(10, 20, 35, 0.85)';
        ctx.lineWidth = 3.5;
        ctx.strokeText(p.text, p.x, p.y);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, p.x, p.y);
        ctx.restore();
      }
    }

    _roundRect(ctx, x, y, w, h, r, fill, stroke) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
      if (fill) ctx.fill();
      if (stroke) ctx.stroke();
    }
  }

  global.CargoShipGame = global.CargoShipGame || {};
  global.CargoShipGame.GameRenderer = GameRenderer;
})(window);
