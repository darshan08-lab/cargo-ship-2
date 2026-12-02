/**
 * CargoShipBalanceGame - Main orchestrator uniting Matter.js physics, OceanWaveSystem,
 * CargoShip stability, ContainerManager, GameRenderer, SoundEngine, StorageManager, and UIManager.
 */
(function (global) {
  'use strict';

  const { Engine, Events, Body } = global.Matter;
  const {
    StorageManager,
    SoundEngine,
    LevelData,
    OceanWaveSystem,
    CargoShip,
    ContainerManager,
    GameRenderer,
    UIManager
  } = global.CargoShipGame;

  class CargoShipBalanceGame {
    constructor() {
      this.canvas = document.getElementById('game-canvas');
      this.storage = new StorageManager();
      this.sound = new SoundEngine(this.storage.getSettings());

      this.engine = Engine.create({
        gravity: { x: 0, y: 1, scale: 0.00125 },
        positionIterations: 8,
        velocityIterations: 6
      });

      this.waveSystem = new OceanWaveSystem();
      this.ship = new CargoShip(this.engine.world, this.waveSystem);
      this.containerManager = new ContainerManager(this.engine.world, this.ship, this.waveSystem, LevelData);
      this.renderer = new GameRenderer(this.canvas, this.waveSystem, this.ship, this.containerManager);

      this.ui = new UIManager(this.storage, this.sound, LevelData, {
        onStartLevel: (id) => this.startLevel(id),
        onRestartLevel: () => this.startLevel(this.currentLevel.id),
        onNextLevel: () => this.startLevel(Math.min(10, this.currentLevel.id + 1)),
        onPause: () => this.pauseGame(),
        onResume: () => this.resumeGame(),
        onExitToMenu: () => this.returnToMenu(),
        onSettingsChanged: (settings) => this.applySettings(settings)
      });

      this.gameState = 'menu'; // menu | playing | paused | capsizing | won | lost
      this.currentLevel = LevelData.LEVELS[0];
      this.manifestQueue = []; // [{ index, spec }]
      this.activeDragFromDock = null;

      // Gameplay run metrics
      this.score = 0;
      this.elapsedSeconds = 0;
      this.timeLimit = null;
      this.maxStability = 100;
      this.minStabilitySeen = 100;
      this.holdProgress = 0;
      this.holdDuration = 2.0;
      this.lowStabilityGrace = 0;
      this.balanceBonusTimer = 0;
      this.pendingFailReason = '';

      // Fixed-timestep loop state
      this.lastFrameTime = performance.now();
      this.accumulator = 0;
      this.fixedStepMs = 1000 / 60;
      this.activePointerId = null;

      this._bindPhysicsEvents();
      this._bindInputEvents();
      this.applySettings(this.storage.getSettings());
      this.renderer.resize(this.storage.getSettings().lowFx);
      this._setupMenuShowcase();

      global.addEventListener('resize', () => this.renderer.resize(this.storage.getSettings().lowFx));
      global.addEventListener('orientationchange', () => {
        setTimeout(() => this.renderer.resize(this.storage.getSettings().lowFx), 120);
      });

      requestAnimationFrame((ts) => this._loop(ts));
    }

    _bindPhysicsEvents() {
      Events.on(this.engine, 'collisionStart', (event) => {
        if (this.gameState !== 'playing') return;
        const pairs = event.pairs;
        for (let i = 0; i < pairs.length; i++) {
          const { bodyA, bodyB } = pairs[i];
          if (bodyA.isSensor || bodyB.isSensor) continue;
          const relSpeed = Math.hypot(
            (bodyA.velocity.x || 0) - (bodyB.velocity.x || 0),
            (bodyA.velocity.y || 0) - (bodyB.velocity.y || 0)
          );
          if (relSpeed > 1.4) {
            this.sound.playCollision(relSpeed);
          }
        }
      });

      this.containerManager.onContainerPlaced = (container, firstTime, quality) => {
        this.sound.playPlace(container.weightKey);
        if (firstTime) {
          const basePts = container.weightKey === 'heavy' ? 160 : container.weightKey === 'medium' ? 120 : 90;
          const accuracyBonus = Math.round(quality * 60);
          const totalAdd = basePts + accuracyBonus;
          this.score += totalAdd;
          this.waveSystem.spawnScoreBurst(container.body.position.x, container.body.position.y, '#ffd166');
          this.renderer.addPopup(`+${totalAdd}`, container.body.position.x, container.body.position.y - 24, '#ffd166');
        }
      };

      this.containerManager.onContainerLost = (container) => {
        this.sound.playSplash();
        this.score = Math.max(0, this.score - 120);
        this.renderer.addPopup('-120 CARGO LOST!', container.body.position.x, this.waveSystem.baseWaterlineY - 25, '#f87171');

        // Return unplaced? No, falling overboard counts as lost cargo!
        if (this.containerManager.lostCount > this.currentLevel.maxLost && this.gameState === 'playing') {
          this._triggerFailure(`Too many containers fell into the sea (${this.containerManager.lostCount}/${this.currentLevel.maxLost} allowed).`);
        }
      };
    }

    _bindInputEvents() {
      const unlockAudio = () => this.sound.unlock();

      this.canvas.addEventListener('pointerdown', (e) => {
        unlockAudio();
        if (this.gameState !== 'playing') return;
        e.preventDefault();

        const world = this.renderer.screenToWorld(e.clientX, e.clientY);
        const isTouch = e.pointerType === 'touch';
        const hit = this.containerManager.findContainerAt(world.x, world.y, isTouch ? 18 : 8);

        if (hit && !hit.locked) {
          this.activePointerId = e.pointerId;
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.sound.playSelect();
          this.containerManager.startDrag(hit, world.x, world.y, isTouch ? 34 : 0);
          this.activeDragFromDock = null;
        } else if (hit && hit.locked) {
          this.containerManager.selectedContainer = hit;
          this.sound.playClick();
        } else {
          // If user tapped a dock card previously and now taps on the ship deck, place it there!
          if (this.ui.selectedDockIndex !== null) {
            const queueIdx = this.manifestQueue.findIndex((q) => q.index === this.ui.selectedDockIndex);
            if (queueIdx !== -1) {
              const entry = this.manifestQueue[queueIdx];
              const spawned = this.containerManager.spawnFromManifestItem(entry.spec, world.x, world.y, entry.index);
              this.manifestQueue.splice(queueIdx, 1);
              this.ui.selectedDockIndex = this.manifestQueue.length ? this.manifestQueue[0].index : null;
              this._refreshDock();

              this.activePointerId = e.pointerId;
              try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
              this.sound.playSelect();
              this.containerManager.startDrag(spawned, world.x, world.y, isTouch ? 34 : 0);
              this.activeDragFromDock = { entry };
              return;
            }
          }
          this.containerManager.selectedContainer = null;
        }
      });

      const handlePointerMove = (e) => {
        if (this.gameState !== 'playing') return;
        if (!this.containerManager.draggedContainer) return;
        if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
        e.preventDefault();

        const world = this.renderer.screenToWorld(e.clientX, e.clientY);
        this.containerManager.moveDrag(world.x, world.y);
        this.sound.playMoveTick();
      };

      const handlePointerUp = (e) => {
        if (this.gameState !== 'playing') return;
        if (!this.containerManager.draggedContainer) return;
        if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;

        // If dragged from dock and released right back over the dock tray area, cancel cleanly back to dock!
        const dockRect = this.ui.dockEl.getBoundingClientRect();
        if (this.activeDragFromDock && e.clientY >= dockRect.top - 8) {
          const dragged = this.containerManager.draggedContainer;
          this.containerManager.removeContainer(dragged);
          this.manifestQueue.unshift(this.activeDragFromDock.entry);
          this.manifestQueue.sort((a, b) => a.index - b.index);
          this.activeDragFromDock = null;
          this.activePointerId = null;
          this._refreshDock();
          return;
        }

        this.containerManager.endDrag();
        this.activeDragFromDock = null;
        this.activePointerId = null;
      };

      global.addEventListener('pointermove', handlePointerMove, { passive: false });
      global.addEventListener('pointerup', handlePointerUp);
      global.addEventListener('pointercancel', handlePointerUp);

      // Keyboard controls for desktop accessibility
      global.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
          if (this.gameState === 'playing') this.pauseGame();
          else if (this.gameState === 'paused') this.resumeGame();
          return;
        }
        if (e.key.toLowerCase() === 'r' && (this.gameState === 'playing' || this.gameState === 'paused')) {
          this.startLevel(this.currentLevel.id);
          return;
        }
        if (this.gameState !== 'playing') return;

        const dragged = this.containerManager.draggedContainer;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          const dir = e.key === 'ArrowLeft' ? -22 : 22;
          if (dragged) {
            this.containerManager.moveDrag(dragged.body.position.x + dir, dragged.body.position.y);
          } else if (this.containerManager.selectedContainer && !this.containerManager.selectedContainer.locked) {
            const c = this.containerManager.selectedContainer;
            this.containerManager.startDrag(c, c.body.position.x + dir, c.body.position.y - 24, 0);
          }
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          if (dragged) {
            const dy = e.key === 'ArrowUp' ? -20 : 20;
            this.containerManager.moveDrag(dragged.body.position.x, dragged.body.position.y + dy);
          } else if (this.manifestQueue.length) {
            // Cycle dock selection
            const curIdx = this.manifestQueue.findIndex((m) => m.index === this.ui.selectedDockIndex);
            const next = e.key === 'ArrowDown'
              ? (curIdx + 1) % this.manifestQueue.length
              : (curIdx - 1 + this.manifestQueue.length) % this.manifestQueue.length;
            this.ui.selectedDockIndex = this.manifestQueue[next].index;
            this._refreshDock();
          }
        } else if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          if (dragged) {
            this.containerManager.endDrag();
          } else if (this.manifestQueue.length) {
            const idx = this.manifestQueue.findIndex((m) => m.index === this.ui.selectedDockIndex);
            const chosenIdx = idx === -1 ? 0 : idx;
            const entry = this.manifestQueue.splice(chosenIdx, 1)[0];
            this.ui.selectedDockIndex = this.manifestQueue.length ? this.manifestQueue[0].index : null;
            this._refreshDock();
            const spawnWorld = this.ship.localToWorld(this.ship.deckCenterOffsetX, -155);
            const spawned = this.containerManager.spawnFromManifestItem(entry.spec, spawnWorld.x, spawnWorld.y, entry.index);
            this.sound.playSelect();
            this.containerManager.startDrag(spawned, spawnWorld.x, spawnWorld.y, 0);
          }
        }
      });
    }

    _refreshDock() {
      this.ui.renderDock(this.manifestQueue, (entry, pointerEvent) => {
        this.sound.unlock();
        if (this.gameState !== 'playing') return;

        const qIdx = this.manifestQueue.indexOf(entry);
        if (qIdx === -1) return;
        this.manifestQueue.splice(qIdx, 1);
        this.ui.selectedDockIndex = this.manifestQueue.length ? this.manifestQueue[0].index : null;
        this._refreshDock();

        const world = this.renderer.screenToWorld(pointerEvent.clientX, pointerEvent.clientY);
        const isTouch = pointerEvent.pointerType === 'touch';
        const spawned = this.containerManager.spawnFromManifestItem(entry.spec, world.x, world.y, entry.index);

        this.activePointerId = pointerEvent.pointerId;
        this.activeDragFromDock = { entry };
        this.sound.playSelect();
        this.containerManager.startDrag(spawned, world.x, world.y, isTouch ? 42 : 0);
      });
    }

    applySettings(settings) {
      this.sound.applySettings(settings);
      this.renderer.showGuides = settings.showGuides !== false;
      this.renderer.resize(settings.lowFx);
      this.waveSystem.lowFx = Boolean(settings.lowFx);
    }

    _setupMenuShowcase() {
      const settings = this.storage.getSettings();
      const diff = LevelData.DIFFICULTIES[settings.difficulty] || LevelData.DIFFICULTIES.medium;
      this.waveSystem.configure('moderate', 0.85, settings.lowFx);
      this.sound.setWaveCondition('calm');
      this.ship.configure({ deckSpan: 1.0, capsizeDeg: diff.capsizeDeg, weightFactor: 1.0 });
      this.containerManager.clear(diff);

      // Decorative containers on deck for lively main menu background
      const showcase = [
        { color: 'red', size: 'large', weight: 'medium', lockedOffset: -90 },
        { color: 'blue', size: 'large', weight: 'medium', lockedOffset: 30 },
        { color: 'green', size: 'medium', weight: 'light', lockedOffset: 135 },
        { color: 'yellow', size: 'medium', weight: 'light', lockedOffset: -30 }
      ];
      showcase.forEach((s) => this.containerManager.spawnPreloaded(s));
    }

    startLevel(levelId) {
      this.sound.unlock();
      const level = LevelData.LEVELS.find((l) => l.id === levelId) || LevelData.LEVELS[0];
      const settings = this.storage.getSettings();
      const diff = LevelData.DIFFICULTIES[settings.difficulty] || LevelData.DIFFICULTIES.medium;

      this.currentLevel = level;
      this.gameState = 'playing';

      this.waveSystem.configure(level.wave, diff.waveFactor, settings.lowFx);
      this.sound.setWaveCondition(level.wave);

      this.ship.configure({
        deckSpan: level.deckSpan,
        capsizeDeg: diff.capsizeDeg,
        weightFactor: diff.weightFactor
      });

      this.containerManager.clear(diff);
      level.preloaded.forEach((p) => this.containerManager.spawnPreloaded(p));

      this.manifestQueue = level.manifest.map((spec, idx) => ({ index: idx, spec }));
      this.ui.selectedDockIndex = this.manifestQueue.length ? 0 : null;
      this.activeDragFromDock = null;
      this.activePointerId = null;

      this.score = 0;
      this.elapsedSeconds = 0;
      this.timeLimit = level.timeLimit ? Math.round(level.timeLimit * diff.timeFactor) : null;
      this.maxStability = 0;
      this.minStabilitySeen = 100;
      this.holdProgress = 0;
      this.lowStabilityGrace = 0;
      this.balanceBonusTimer = 0;
      this.pendingFailReason = '';

      this.ui.hideAllOverlays();
      this.ui.setHudVisible(true);
      this._refreshDock();
      this.renderer.resize(settings.lowFx);
      this._syncHud();
    }

    pauseGame() {
      if (this.gameState !== 'playing') return;
      this.gameState = 'paused';
      this.ui.showPauseScreen(this.currentLevel);
    }

    resumeGame() {
      if (this.gameState !== 'paused') return;
      this.gameState = 'playing';
      this.ui.hideAllOverlays();
      this.lastFrameTime = performance.now();
    }

    returnToMenu() {
      this.gameState = 'menu';
      this.ui.setHudVisible(false);
      this.ui.refreshMenuStats();
      this.ui.showScreen('menu');
      this._setupMenuShowcase();
    }

    _loop(now) {
      const frameMs = Math.min(50, Math.max(0, now - this.lastFrameTime));
      this.lastFrameTime = now;

      if (this.gameState !== 'paused') {
        this.accumulator += frameMs;
        let subSteps = 0;
        while (this.accumulator >= this.fixedStepMs && subSteps < 4) {
          this._fixedUpdate(this.fixedStepMs / 1000);
          this.accumulator -= this.fixedStepMs;
          subSteps++;
        }
        this.renderer.update(frameMs / 1000);
      }

      this.renderer.render({ menuMode: this.gameState === 'menu' });
      requestAnimationFrame((ts) => this._loop(ts));
    }

    _fixedUpdate(dt) {
      this.waveSystem.update(dt);

      if (this.gameState === 'menu') {
        this.ship.update(dt, this.containerManager.containers, { menuMode: true });
        Engine.update(this.engine, this.fixedStepMs);
        return;
      }

      this.ship.update(dt, this.containerManager.containers, { menuMode: false });
      Engine.update(this.engine, this.fixedStepMs);
      this.containerManager.update(dt);

      if (this.gameState === 'capsizing') {
        if (this.ship.sinkProgress >= 1) {
          this.gameState = 'lost';
          this.ui.setHudVisible(false);
          this.ui.showGameOverScreen({
            reason: this.pendingFailReason || 'The cargo ship capsized and sank!',
            score: this.score,
            loaded: this.containerManager.loadedCount,
            total: this.currentLevel.manifest.length,
            lost: this.containerManager.lostCount
          });
        }
        return;
      }

      if (this.gameState !== 'playing') return;

      this.elapsedSeconds += dt;
      if (this.timeLimit !== null && this.elapsedSeconds >= this.timeLimit) {
        this._triggerFailure('Departure time ran out before cargo loading was completed!');
        return;
      }

      // Check ship capsize trigger
      if (this.ship.isCapsizing) {
        this._triggerCapsizeGameOver();
        return;
      }

      // Track stability metrics & awards
      const stab = this.ship.stabilityPct;
      if (this.containerManager.loadedCount > 0) {
        this.maxStability = Math.max(this.maxStability, stab);
      }
      if (this.elapsedSeconds > 1.2) {
        this.minStabilitySeen = Math.min(this.minStabilitySeen, stab);
      }

      // Warning audio & imbalance penalties
      if (this.ship.stabilityZone === 'red') {
        this.sound.playWarning(true);
        this.score = Math.max(0, this.score - 22 * dt);
      } else if (this.ship.stabilityZone === 'orange') {
        this.sound.playWarning(false);
        this.score = Math.max(0, this.score - 6 * dt);
      } else if (this.ship.stabilityZone === 'green' && this.containerManager.loadedCount > 0) {
        this.balanceBonusTimer += dt;
        if (this.balanceBonusTimer >= 2.0) {
          this.balanceBonusTimer = 0;
          this.score += 20;
        }
      }

      // Strict minimum stability floor check (e.g. Level 6 Titan Freight)
      if (stab < this.currentLevel.minStability && this.containerManager.loadedCount >= 2) {
        this.lowStabilityGrace += dt;
        if (this.lowStabilityGrace >= 2.4) {
          this._triggerFailure(`Ship stability dropped below ${this.currentLevel.minStability}% for too long!`);
          return;
        }
      } else {
        this.lowStabilityGrace = Math.max(0, this.lowStabilityGrace - dt * 1.5);
      }

      // Check Mission Completion
      const totalRequired = this.currentLevel.manifest.length;
      const allLoaded = this.manifestQueue.length === 0 &&
        this.containerManager.loadedCount + this.containerManager.lostCount >= totalRequired &&
        this.containerManager.loadedCount >= totalRequired - this.currentLevel.maxLost;

      const symmetryOk = !this.currentLevel.requireSymmetry || this.ship.isSymmetrical(28);
      const stabilityOk = stab >= Math.max(45, this.currentLevel.minStability);

      if (allLoaded && symmetryOk && stabilityOk && !this.containerManager.draggedContainer) {
        this.holdProgress += dt;
        if (this.holdProgress >= this.holdDuration) {
          this._completeLevel();
          return;
        }
      } else {
        this.holdProgress = Math.max(0, this.holdProgress - dt * 2.0);
      }

      this._syncHud(allLoaded && !symmetryOk);
    }

    _syncHud(showSymmetryWarn = false) {
      const timeRemaining = this.timeLimit !== null ? Math.max(0, this.timeLimit - this.elapsedSeconds) : null;
      const symmetryWarning = showSymmetryWarn
        ? `Balance Left & Right cargo (diff ${this.ship.getSymmetryDelta()}t <= 28t)`
        : '';

      this.ui.updateHUD({
        levelId: this.currentLevel.id,
        score: this.score,
        elapsedSeconds: this.elapsedSeconds,
        timeRemaining,
        stabilityPct: this.ship.stabilityPct,
        stabilityZone: this.ship.stabilityZone,
        leftWeight: this.ship.leftWeight,
        rightWeight: this.ship.rightWeight,
        tiltDegrees: this.ship.tiltDegrees,
        loadedCount: this.containerManager.loadedCount,
        totalRequired: this.currentLevel.manifest.length,
        totalCargoWeight: this.ship.totalCargoWeight,
        waveMode: this.waveSystem.mode,
        objectiveText: this.currentLevel.objectiveText,
        tutorialHint: this.currentLevel.tutorialHint,
        holdProgress: this.holdProgress,
        holdDuration: this.holdDuration,
        symmetryWarning
      });
    }

    _triggerCapsizeGameOver() {
      if (this.gameState === 'capsizing' || this.gameState === 'lost') return;
      this.gameState = 'capsizing';
      const side = this.ship.capsizeDir < 0 ? 'Port (Left)' : 'Starboard (Right)';
      this.pendingFailReason = `Ship capsized to ${side} due to extreme weight imbalance!`;
      this.sound.playGameOver();
    }

    _triggerFailure(reason) {
      if (this.gameState !== 'playing') return;
      this.gameState = 'lost';
      this.sound.playGameOver();
      this.ui.setHudVisible(false);
      this.ui.showGameOverScreen({
        reason,
        score: this.score,
        loaded: this.containerManager.loadedCount,
        total: this.currentLevel.manifest.length,
        lost: this.containerManager.lostCount
      });
    }

    _completeLevel() {
      this.gameState = 'won';
      this.sound.playWin();
      this.ui.setHudVisible(false);

      const settings = this.storage.getSettings();
      const diff = LevelData.DIFFICULTIES[settings.difficulty] || LevelData.DIFFICULTIES.medium;

      const waveBonus = this.waveSystem.mode === 'storm' ? 350 : this.waveSystem.mode === 'moderate' ? 180 : 80;
      const timeBonus = this.timeLimit !== null
        ? Math.round(Math.max(0, this.timeLimit - this.elapsedSeconds) * 8)
        : Math.round(Math.max(0, 90 - this.elapsedSeconds) * 4);
      const stabilityBonus = Math.round(this.ship.stabilityPct * 3);
      const perfectCargoBonus = this.containerManager.lostCount === 0 ? 250 : 0;

      const finalScore = Math.round((this.score + waveBonus + timeBonus + stabilityBonus + perfectCargoBonus) * diff.scoreMultiplier);
      this.score = finalScore;

      // 1-3 Stars based on actual performance
      let stars = 1;
      if (this.containerManager.lostCount === 0 && this.ship.stabilityPct >= 62) {
        stars = 2;
      }
      if (
        this.containerManager.lostCount === 0 &&
        this.ship.stabilityPct >= 76 &&
        this.minStabilitySeen >= Math.max(50, this.currentLevel.minStability)
      ) {
        stars = 3;
      }

      const summary = {
        levelId: this.currentLevel.id,
        score: finalScore,
        stars,
        loaded: this.containerManager.loadedCount,
        total: this.currentLevel.manifest.length,
        lost: this.containerManager.lostCount,
        maxStability: Math.max(this.ship.stabilityPct, Math.round(this.maxStability)),
        elapsedSeconds: this.elapsedSeconds
      };

      this.storage.recordLevelCompletion(this.currentLevel.id, summary);
      this.ui.showWinScreen(summary);
    }
  }

  global.addEventListener('DOMContentLoaded', () => {
    global.cargoShipApp = new CargoShipBalanceGame();
  });
})(window);
