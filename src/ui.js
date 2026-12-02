/**
 * UIManager - Controls all menus, Level Select, How To Play, Settings, Credits,
 * Pause/Win/GameOver modals, live HUD updates, and interactive Cargo Dock tray.
 */
(function (global) {
  'use strict';

  class UIManager {
    constructor(storage, sound, levelData, callbacks) {
      this.storage = storage;
      this.sound = sound;
      this.levelData = levelData;
      this.callbacks = callbacks;

      this.settingsReturnTarget = 'menu';
      this.selectedDockIndex = null;

      this._cacheElements();
      this._bindMenuEvents();
      this.syncSettingsUI();
      this.refreshMenuStats();
    }

    _cacheElements() {
      const $ = (id) => document.getElementById(id);
      this.screens = {
        menu: $('screen-menu'),
        levels: $('screen-levels'),
        howto: $('screen-howto'),
        settings: $('screen-settings'),
        credits: $('screen-credits'),
        pause: $('screen-pause'),
        win: $('screen-win'),
        gameover: $('screen-gameover')
      };

      this.hud = $('hud');
      this.hudLevel = $('hud-level');
      this.hudScore = $('hud-score');
      this.hudTimerBox = $('hud-timer-box');
      this.hudTimerLabel = $('hud-timer-label');
      this.hudTimer = $('hud-timer');
      this.hudStabilityBadge = $('hud-stability-badge');
      this.hudStabilityPct = $('hud-stability-pct');
      this.hudStabilityFill = $('hud-stability-fill');
      this.hudLeftWeight = $('hud-left-weight');
      this.hudRightWeight = $('hud-right-weight');
      this.hudTilt = $('hud-tilt');
      this.hudCargo = $('hud-cargo');
      this.hudWeight = $('hud-weight');
      this.hudWaveChip = $('hud-wave-chip');
      this.hudObjective = $('hud-objective');
      this.hudMissionProgress = $('hud-mission-progress');
      this.hudAlertBanner = $('hud-alert-banner');

      this.iconSoundOn = $('icon-sound-on');
      this.iconSoundOff = $('icon-sound-off');

      this.dockEl = $('cargo-dock');
      this.dockTray = $('dock-tray');
      this.dockHint = $('dock-hint');

      this.menuStats = $('menu-stats');
      this.levelsGrid = $('levels-grid');
      this.levelsDiffBadge = $('levels-difficulty-badge');

      this.optSfx = $('opt-sfx');
      this.optSfxVol = $('opt-sfx-vol');
      this.optMusic = $('opt-music');
      this.optMusicVol = $('opt-music-vol');
      this.optGuides = $('opt-guides');
      this.optLowFx = $('opt-lowfx');
      this.diffDesc = $('difficulty-desc');
      this.diffButtons = Array.from(document.querySelectorAll('#difficulty-selector .seg-btn'));
    }

    _bindMenuEvents() {
      const bindClick = (id, fn) => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener('click', () => {
            this.sound.playClick();
            fn();
          });
        }
      };

      bindClick('btn-play', () => {
        const startLevel = this.storage.data.unlockedLevel || 1;
        this.callbacks.onStartLevel(startLevel);
      });
      bindClick('btn-levels', () => {
        this.renderLevelsGrid();
        this.showScreen('levels');
      });
      bindClick('btn-howto', () => this.showScreen('howto'));
      bindClick('btn-settings', () => {
        this.settingsReturnTarget = 'menu';
        this.syncSettingsUI();
        this.showScreen('settings');
      });
      bindClick('btn-credits', () => this.showScreen('credits'));

      document.querySelectorAll('[data-back="menu"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sound.playClick();
          this.refreshMenuStats();
          this.showScreen('menu');
        });
      });

      const closeSettings = () => {
        this.sound.playClick();
        if (this.settingsReturnTarget === 'pause') {
          this.showScreen('pause');
        } else {
          this.refreshMenuStats();
          this.showScreen('menu');
        }
      };
      document.getElementById('btn-settings-close').addEventListener('click', closeSettings);
      document.getElementById('btn-settings-done').addEventListener('click', closeSettings);

      // Difficulty buttons
      this.diffButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sound.playClick();
          const diff = btn.getAttribute('data-diff');
          this.storage.updateSettings({ difficulty: diff });
          this.syncSettingsUI();
          this.callbacks.onSettingsChanged(this.storage.getSettings());
        });
      });

      const onToggle = (el, key) => {
        el.addEventListener('change', () => {
          this.sound.playClick();
          this.storage.updateSettings({ [key]: el.checked });
          this.syncSettingsUI();
          this.callbacks.onSettingsChanged(this.storage.getSettings());
        });
      };
      onToggle(this.optSfx, 'sfxEnabled');
      onToggle(this.optMusic, 'musicEnabled');
      onToggle(this.optGuides, 'showGuides');
      onToggle(this.optLowFx, 'lowFx');

      this.optSfxVol.addEventListener('input', () => {
        this.storage.updateSettings({ sfxVolume: Number(this.optSfxVol.value) / 100 });
        this.callbacks.onSettingsChanged(this.storage.getSettings());
      });
      this.optMusicVol.addEventListener('input', () => {
        this.storage.updateSettings({ musicVolume: Number(this.optMusicVol.value) / 100 });
        this.callbacks.onSettingsChanged(this.storage.getSettings());
      });

      bindClick('btn-reset-progress', () => {
        if (global.confirm('Reset all unlocked levels, stars, and high scores?')) {
          this.storage.resetProgress();
          this.refreshMenuStats();
          this.renderLevelsGrid();
        }
      });

      // HUD buttons
      bindClick('btn-hud-sound', () => {
        const s = this.storage.getSettings();
        const nextMuted = s.sfxEnabled || s.musicEnabled;
        this.storage.updateSettings({ sfxEnabled: !nextMuted, musicEnabled: !nextMuted });
        this.syncSettingsUI();
        this.callbacks.onSettingsChanged(this.storage.getSettings());
      });
      bindClick('btn-hud-restart', () => this.callbacks.onRestartLevel());
      bindClick('btn-hud-pause', () => this.callbacks.onPause());

      // Pause buttons
      bindClick('btn-resume', () => this.callbacks.onResume());
      bindClick('btn-pause-restart', () => this.callbacks.onRestartLevel());
      bindClick('btn-pause-settings', () => {
        this.settingsReturnTarget = 'pause';
        this.syncSettingsUI();
        this.showScreen('settings');
      });
      bindClick('btn-pause-menu', () => this.callbacks.onExitToMenu());

      // Win / Game Over buttons
      bindClick('btn-next-level', () => this.callbacks.onNextLevel());
      bindClick('btn-win-replay', () => this.callbacks.onRestartLevel());
      bindClick('btn-win-menu', () => this.callbacks.onExitToMenu());
      bindClick('btn-retry', () => this.callbacks.onRestartLevel());
      bindClick('btn-gameover-menu', () => this.callbacks.onExitToMenu());
    }

    showScreen(name) {
      Object.keys(this.screens).forEach((k) => {
        const el = this.screens[k];
        if (!el) return;
        if (k === name) {
          el.classList.remove('hidden');
          el.classList.add('active');
        } else {
          el.classList.add('hidden');
          el.classList.remove('active');
        }
      });
    }

    hideAllOverlays() {
      this.showScreen(null);
    }

    setHudVisible(visible) {
      if (visible) {
        this.hud.classList.remove('hidden');
        this.hud.setAttribute('aria-hidden', 'false');
      } else {
        this.hud.classList.add('hidden');
        this.hud.setAttribute('aria-hidden', 'true');
      }
    }

    refreshMenuStats() {
      const stars = this.storage.getTotalStars();
      const score = this.storage.getTotalScore();
      this.menuStats.textContent = `${stars} / 30 Stars · Best Total: ${score.toLocaleString()}`;
    }

    syncSettingsUI() {
      const s = this.storage.getSettings();
      const diffInfo = this.levelData.DIFFICULTIES[s.difficulty] || this.levelData.DIFFICULTIES.medium;
      this.diffButtons.forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-diff') === s.difficulty);
      });
      this.diffDesc.textContent = diffInfo.description;
      this.levelsDiffBadge.textContent = `Difficulty: ${diffInfo.label}`;

      this.optSfx.checked = s.sfxEnabled;
      this.optSfxVol.value = Math.round((s.sfxVolume ?? 0.75) * 100);
      this.optMusic.checked = s.musicEnabled;
      this.optMusicVol.value = Math.round((s.musicVolume ?? 0.45) * 100);
      this.optGuides.checked = s.showGuides !== false;
      this.optLowFx.checked = Boolean(s.lowFx);

      const soundOff = !s.sfxEnabled && !s.musicEnabled;
      this.iconSoundOn.classList.toggle('hidden', soundOff);
      this.iconSoundOff.classList.toggle('hidden', !soundOff);
    }

    renderLevelsGrid() {
      this.levelsGrid.innerHTML = '';
      const levels = this.levelData.LEVELS;
      for (let i = 0; i < levels.length; i++) {
        const lvl = levels[i];
        const unlocked = this.storage.isLevelUnlocked(lvl.id);
        const rec = this.storage.getLevelRecord(lvl.id);

        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'level-tile';
        tile.disabled = !unlocked;

        const starsHtml = [1, 2, 3].map((n) => `<span class="${n <= rec.stars ? 'lit' : ''}">★</span>`).join('');
        tile.innerHTML = `
          <div class="level-tile-top">
            <span>LEVEL ${lvl.id}</span>
            <span>${unlocked ? lvl.wave.toUpperCase() : 'LOCKED'}</span>
          </div>
          <div class="level-tile-name">${lvl.name}</div>
          <div class="level-tile-sub">${lvl.subtitle}</div>
          <div class="level-stars">${starsHtml}</div>
          <div class="level-best">${rec.bestScore > 0 ? 'Best: ' + rec.bestScore : (unlocked ? 'Ready to sail' : 'Complete prev level')}</div>
        `;
        if (unlocked) {
          tile.addEventListener('click', () => {
            this.sound.playClick();
            this.callbacks.onStartLevel(lvl.id);
          });
        }
        this.levelsGrid.appendChild(tile);
      }
    }

    renderDock(queueItems, onItemPointerDown) {
      this.dockTray.innerHTML = '';
      if (!queueItems.length) {
        const empty = document.createElement('div');
        empty.className = 'dock-empty';
        empty.textContent = 'All containers dispatched! Balance ship to complete mission.';
        this.dockTray.appendChild(empty);
        this.dockHint.textContent = 'Hold steady';
        return;
      }

      this.dockHint.textContent = `${queueItems.length} left · Drag to ship`;
      for (let i = 0; i < queueItems.length; i++) {
        const entry = queueItems[i];
        const item = entry.spec;
        const color = this.levelData.CONTAINER_COLORS[item.color];
        const weight = this.levelData.WEIGHT_CLASSES[item.weight];

        const btn = document.createElement('div');
        btn.className = 'dock-item' + (this.selectedDockIndex === entry.index ? ' selected' : '');
        btn.setAttribute('data-manifest-idx', String(entry.index));
        btn.innerHTML = `
          <div class="dock-item-box size-${item.size}" style="background:${color.fill}; border-color:${color.dark};">
            ${weight.badge}
          </div>
          <div class="dock-item-meta">${weight.label} · ${item.size.toUpperCase()}</div>
        `;
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          this.selectedDockIndex = entry.index;
          onItemPointerDown(entry, e);
        });
        this.dockTray.appendChild(btn);
      }
    }

    updateHUD(state) {
      this.hudLevel.textContent = `${state.levelId}/10`;
      this.hudScore.textContent = Math.max(0, Math.round(state.score)).toLocaleString();

      // Timer display
      if (state.timeRemaining !== null) {
        this.hudTimerLabel.textContent = 'TIME LEFT';
        this.hudTimer.textContent = this._formatTime(Math.max(0, state.timeRemaining));
        this.hudTimerBox.classList.toggle('urgent', state.timeRemaining <= 15);
      } else {
        this.hudTimerLabel.textContent = 'ELAPSED';
        this.hudTimer.textContent = this._formatTime(state.elapsedSeconds);
        this.hudTimerBox.classList.remove('urgent');
      }

      // Stability gauge
      const pct = state.stabilityPct;
      const zone = state.stabilityZone;
      this.hudStabilityPct.textContent = `${pct}%`;
      this.hudStabilityFill.style.width = `${pct}%`;

      const zoneColors = {
        green: '#22c55e',
        yellow: '#eab308',
        orange: '#f97316',
        red: '#ef4444'
      };
      const zoneNames = {
        green: 'SAFE',
        yellow: 'CAUTION',
        orange: 'UNSTABLE',
        red: 'CRITICAL'
      };

      this.hudStabilityFill.style.backgroundColor = zoneColors[zone] || '#22c55e';
      this.hudStabilityBadge.textContent = zoneNames[zone] || 'SAFE';
      this.hudStabilityBadge.className = `stability-status-badge ${zone}`;

      this.hudLeftWeight.textContent = `${state.leftWeight}t`;
      this.hudRightWeight.textContent = `${state.rightWeight}t`;
      const tiltSign = state.tiltDegrees > 0.2 ? '+' : '';
      this.hudTilt.textContent = `${tiltSign}${state.tiltDegrees.toFixed(1)}°`;

      this.hudCargo.textContent = `${state.loadedCount}/${state.totalRequired}`;
      this.hudWeight.textContent = `${state.totalCargoWeight}t`;

      this.hudWaveChip.textContent = state.waveMode.toUpperCase();
      this.hudWaveChip.className = `wave-chip ${state.waveMode}`;
      this.hudObjective.textContent = state.objectiveText;
      const progressPct = Math.min(100, Math.round((state.loadedCount / Math.max(1, state.totalRequired)) * 100));
      this.hudMissionProgress.style.width = `${progressPct}%`;

      // Alert banner priority: Critical > Hold Steady > Unstable > Symmetry Hint
      if (zone === 'red') {
        this.hudAlertBanner.textContent = 'CRITICAL INSTABILITY! REBALANCE IMMEDIATELY!';
        this.hudAlertBanner.className = 'alert-banner danger';
      } else if (state.holdProgress > 0) {
        const rem = Math.max(0, state.holdDuration - state.holdProgress).toFixed(1);
        this.hudAlertBanner.textContent = `HOLD STEADY TO DEPART... ${rem}s`;
        this.hudAlertBanner.className = 'alert-banner steady';
      } else if (zone === 'orange') {
        this.hudAlertBanner.textContent = 'WARNING: DANGEROUS CARGO IMBALANCE';
        this.hudAlertBanner.className = 'alert-banner warn';
      } else if (state.symmetryWarning) {
        this.hudAlertBanner.textContent = state.symmetryWarning;
        this.hudAlertBanner.className = 'alert-banner warn';
      } else if (state.tutorialHint && state.elapsedSeconds < 9) {
        this.hudAlertBanner.textContent = state.tutorialHint;
        this.hudAlertBanner.className = 'alert-banner steady';
      } else {
        this.hudAlertBanner.className = 'alert-banner hidden';
      }
    }

    showWinScreen(summary) {
      document.getElementById('win-title').textContent =
        summary.levelId === 10 ? 'ALL MISSIONS COMPLETE!' : `LEVEL ${summary.levelId} CLEARED!`;
      document.getElementById('win-score').textContent = summary.score.toLocaleString();
      document.getElementById('win-loaded').textContent = `${summary.loaded}/${summary.total}`;
      document.getElementById('win-lost').textContent = String(summary.lost);
      document.getElementById('win-stability').textContent = `${summary.maxStability}%`;
      document.getElementById('win-time').textContent = `${summary.elapsedSeconds.toFixed(1)}s`;

      const starsEl = document.getElementById('win-stars');
      starsEl.innerHTML = [1, 2, 3]
        .map((n) => `<span class="star ${n <= summary.stars ? 'lit' : ''}">★</span>`)
        .join('');

      const nextBtn = document.getElementById('btn-next-level');
      nextBtn.classList.toggle('hidden', summary.levelId >= 10);

      this.showScreen('win');
    }

    showGameOverScreen(summary) {
      document.getElementById('gameover-reason').textContent = summary.reason;
      document.getElementById('gameover-score').textContent = Math.max(0, Math.round(summary.score)).toLocaleString();
      document.getElementById('gameover-loaded').textContent = `${summary.loaded}/${summary.total}`;
      document.getElementById('gameover-lost').textContent = String(summary.lost);
      this.showScreen('gameover');
    }

    showPauseScreen(level) {
      document.getElementById('pause-level-name').textContent = `Level ${level.id}: ${level.name}`;
      this.showScreen('pause');
    }

    _formatTime(sec) {
      const s = Math.ceil(sec);
      const mins = Math.floor(s / 60);
      const rem = s % 60;
      return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }
  }

  global.CargoShipGame = global.CargoShipGame || {};
  global.CargoShipGame.UIManager = UIManager;
})(window);
