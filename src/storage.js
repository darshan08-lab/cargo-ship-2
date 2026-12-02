/**
 * StorageManager - Persists unlocked levels, stars, high scores, and settings in LocalStorage.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'cargo_ship_balance_ocean_v1';

  const DEFAULT_DATA = {
    version: 1,
    unlockedLevel: 1,
    levels: {},
    settings: {
      difficulty: 'medium',
      sfxEnabled: true,
      musicEnabled: true,
      sfxVolume: 0.75,
      musicVolume: 0.45,
      lowFx: false,
      showGuides: true
    }
  };

  class StorageManager {
    constructor() {
      this.data = this._cloneDefaults();
      this.load();
    }

    _cloneDefaults() {
      return JSON.parse(JSON.stringify(DEFAULT_DATA));
    }

    load() {
      try {
        const raw = global.localStorage.getItem(STORAGE_KEY);
        if (!raw) {
          this.data = this._cloneDefaults();
          return this.data;
        }
        const parsed = JSON.parse(raw);
        this.data = {
          version: 1,
          unlockedLevel: Math.max(1, Math.min(10, Number(parsed.unlockedLevel) || 1)),
          levels: parsed.levels && typeof parsed.levels === 'object' ? parsed.levels : {},
          settings: Object.assign({}, DEFAULT_DATA.settings, parsed.settings || {})
        };
      } catch (err) {
        this.data = this._cloneDefaults();
      }
      return this.data;
    }

    save() {
      try {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      } catch (err) {
        // Ignore storage quota or private-mode restriction errors gracefully.
      }
    }

    getSettings() {
      return this.data.settings;
    }

    updateSettings(partial) {
      this.data.settings = Object.assign({}, this.data.settings, partial);
      this.save();
      return this.data.settings;
    }

    isLevelUnlocked(levelId) {
      return levelId <= this.data.unlockedLevel;
    }

    getLevelRecord(levelId) {
      return this.data.levels[levelId] || {
        bestScore: 0,
        stars: 0,
        bestTime: null,
        bestStability: 0,
        completed: false
      };
    }

    recordLevelCompletion(levelId, result) {
      const prev = this.getLevelRecord(levelId);
      const next = {
        completed: true,
        bestScore: Math.max(prev.bestScore || 0, result.score || 0),
        stars: Math.max(prev.stars || 0, result.stars || 0),
        bestTime: prev.bestTime === null
          ? result.elapsedSeconds
          : Math.min(prev.bestTime, result.elapsedSeconds),
        bestStability: Math.max(prev.bestStability || 0, result.maxStability || 0)
      };
      this.data.levels[levelId] = next;
      if (levelId >= this.data.unlockedLevel && levelId < 10) {
        this.data.unlockedLevel = levelId + 1;
      }
      this.save();
      return next;
    }

    getTotalStars() {
      let total = 0;
      for (let i = 1; i <= 10; i++) {
        const rec = this.data.levels[i];
        if (rec && rec.stars) total += rec.stars;
      }
      return total;
    }

    getTotalScore() {
      let total = 0;
      for (let i = 1; i <= 10; i++) {
        const rec = this.data.levels[i];
        if (rec && rec.bestScore) total += rec.bestScore;
      }
      return total;
    }

    resetProgress() {
      const currentSettings = Object.assign({}, this.data.settings);
      this.data = this._cloneDefaults();
      this.data.settings = currentSettings;
      this.save();
    }
  }

  global.CargoShipGame = global.CargoShipGame || {};
  global.CargoShipGame.StorageManager = StorageManager;
})(window);
