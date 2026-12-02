/**
 * SoundEngine - Synthesizes maritime background music, ocean waves ambience, and game SFX via Web Audio API.
 */
(function (global) {
  'use strict';

  class SoundEngine {
    constructor(settings) {
      this.ctx = null;
      this.masterGain = null;
      this.sfxGain = null;
      this.musicGain = null;
      this.oceanGain = null;
      this.oceanFilter = null;
      this.oceanLfo = null;
      this.noiseBuffer = null;

      this.settings = Object.assign({
        sfxEnabled: true,
        musicEnabled: true,
        sfxVolume: 0.75,
        musicVolume: 0.45
      }, settings || {});

      this.musicTimer = null;
      this.musicStep = 0;
      this.isPlayingMusic = false;
      this.currentWaveMode = 'calm';
      this._lastCollisionTime = 0;
      this._lastMoveTickTime = 0;
      this._lastWarningTime = 0;
    }

    unlock() {
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return false;
        this.ctx = new AudioCtx();

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 1;
        this.masterGain.connect(this.ctx.destination);

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.connect(this.masterGain);

        this.musicGain = this.ctx.createGain();
        this.musicGain.connect(this.masterGain);

        this.oceanGain = this.ctx.createGain();
        this.oceanGain.gain.value = 0;
        this.oceanGain.connect(this.sfxGain);

        this._buildNoiseBuffer();
        this._startOceanAmbience();
        this.applySettings(this.settings);
      }

      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return true;
    }

    applySettings(settings) {
      this.settings = Object.assign({}, this.settings, settings);
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const sfxVol = this.settings.sfxEnabled ? this.settings.sfxVolume : 0;
      const musVol = this.settings.musicEnabled ? this.settings.musicVolume : 0;

      this.sfxGain.gain.setTargetAtTime(sfxVol, now, 0.05);
      this.musicGain.gain.setTargetAtTime(musVol, now, 0.08);

      if (this.settings.musicEnabled && !this.isPlayingMusic) {
        this.startMusic();
      } else if (!this.settings.musicEnabled && this.isPlayingMusic) {
        this.stopMusic();
      }
    }

    _buildNoiseBuffer() {
      const length = this.ctx.sampleRate * 3;
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        // Soft brown/pinkish noise for realistic surf
        data[i] = (lastOut + 0.03 * white) / 1.03;
        lastOut = data[i];
        data[i] *= 2.8;
      }
      this.noiseBuffer = buffer;
    }

    _startOceanAmbience() {
      if (!this.ctx || !this.noiseBuffer) return;

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      filter.Q.value = 0.8;

      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.18;

      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 140;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      src.connect(filter);
      filter.connect(this.oceanGain);

      src.start();
      lfo.start();
      this.oceanFilter = filter;
      this.oceanLfo = lfo;
      this.setWaveCondition(this.currentWaveMode);
    }

    setWaveCondition(mode) {
      this.currentWaveMode = mode;
      if (!this.ctx || !this.oceanGain) return;
      const now = this.ctx.currentTime;
      const presets = {
        calm: { gain: 0.08, freq: 290, lfoFreq: 0.14 },
        moderate: { gain: 0.15, freq: 420, lfoFreq: 0.22 },
        storm: { gain: 0.25, freq: 620, lfoFreq: 0.34 }
      };
      const cfg = presets[mode] || presets.calm;
      this.oceanGain.gain.setTargetAtTime(cfg.gain, now, 0.3);
      this.oceanFilter.frequency.setTargetAtTime(cfg.freq, now, 0.3);
      this.oceanLfo.frequency.setTargetAtTime(cfg.lfoFreq, now, 0.3);
    }

    startMusic() {
      if (!this.ctx || !this.settings.musicEnabled || this.isPlayingMusic) return;
      this.isPlayingMusic = true;
      // Gentle nautical steel-pan / marimba chord progression in C major / F / G / Am
      const melody = [
        523.25, 0, 659.25, 587.33, 523.25, 0, 392.00, 440.00,
        523.25, 0, 698.46, 659.25, 587.33, 0, 493.88, 392.00,
        440.00, 0, 523.25, 587.33, 659.25, 0, 523.25, 440.00,
        392.00, 440.00, 493.88, 0, 587.33, 0, 523.25, 0
      ];
      const bass = [
        130.81, 0, 0, 0, 196.00, 0, 0, 0,
        174.61, 0, 0, 0, 196.00, 0, 0, 0,
        110.00, 0, 0, 0, 164.81, 0, 0, 0,
        196.00, 0, 0, 0, 130.81, 0, 0, 0
      ];

      this.musicTimer = global.setInterval(() => {
        if (!this.ctx || !this.settings.musicEnabled || this.ctx.state !== 'running') return;
        const idx = this.musicStep % melody.length;
        const note = melody[idx];
        const bNote = bass[idx];
        const now = this.ctx.currentTime;

        if (note > 0) {
          this._playTone(note, now, 0.28, 'triangle', 0.085, this.musicGain);
        }
        if (bNote > 0) {
          this._playTone(bNote, now, 0.55, 'sine', 0.11, this.musicGain);
        }
        this.musicStep++;
      }, 280);
    }

    stopMusic() {
      this.isPlayingMusic = false;
      if (this.musicTimer) {
        global.clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
    }

    _playTone(freq, startTime, duration, type, volume, targetGain) {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startTime);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), startTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      osc.connect(gain);
      gain.connect(targetGain || this.sfxGain);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.02);
    }

    playClick() {
      if (!this.unlock() || !this.settings.sfxEnabled) return;
      const now = this.ctx.currentTime;
      this._playTone(580, now, 0.06, 'sine', 0.14);
      this._playTone(860, now + 0.02, 0.05, 'triangle', 0.09);
    }

    playSelect() {
      if (!this.unlock() || !this.settings.sfxEnabled) return;
      const now = this.ctx.currentTime;
      this._playTone(340, now, 0.07, 'triangle', 0.16);
      this._playTone(510, now + 0.03, 0.08, 'sine', 0.12);
    }

    playMoveTick() {
      if (!this.ctx || !this.settings.sfxEnabled || this.ctx.state !== 'running') return;
      const ts = performance.now();
      if (ts - this._lastMoveTickTime < 140) return;
      this._lastMoveTickTime = ts;
      const now = this.ctx.currentTime;
      this._playTone(220, now, 0.025, 'sine', 0.035);
    }

    playPlace(weightClass) {
      if (!this.unlock() || !this.settings.sfxEnabled) return;
      const now = this.ctx.currentTime;
      const baseFreq = weightClass === 'heavy' ? 88 : weightClass === 'medium' ? 115 : 148;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq * 1.4, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, now + 0.18);

      gain.gain.setValueAtTime(0.26, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.24);

      // Crisp latch click
      this._playTone(420, now, 0.05, 'square', 0.05);
    }

    playCollision(speed) {
      if (!this.ctx || !this.settings.sfxEnabled || this.ctx.state !== 'running') return;
      const ts = performance.now();
      if (ts - this._lastCollisionTime < 85) return;
      this._lastCollisionTime = ts;

      const intensity = Math.min(1, Math.max(0.1, speed / 10));
      const now = this.ctx.currentTime;
      this._playTone(130 + intensity * 70, now, 0.11, 'triangle', 0.18 * intensity);
      this._playTone(310 + intensity * 120, now, 0.06, 'square', 0.05 * intensity);
    }

    playSplash() {
      if (!this.unlock() || !this.settings.sfxEnabled || !this.noiseBuffer) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(750, now);
      filter.frequency.exponentialRampToValueAtTime(220, now + 0.45);
      filter.Q.value = 1.2;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.38, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      src.start(now);
      src.stop(now + 0.55);

      // Low water bloop
      const osc = this.ctx.createOscillator();
      const g2 = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(210, now + 0.05);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.28);
      g2.gain.setValueAtTime(0.2, now + 0.05);
      g2.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(g2);
      g2.connect(this.sfxGain);
      osc.start(now + 0.05);
      osc.stop(now + 0.32);
    }

    playWarning(isCritical) {
      if (!this.ctx || !this.settings.sfxEnabled || this.ctx.state !== 'running') return;
      const ts = performance.now();
      const cooldown = isCritical ? 900 : 1800;
      if (ts - this._lastWarningTime < cooldown) return;
      this._lastWarningTime = ts;

      const now = this.ctx.currentTime;
      const f1 = isCritical ? 740 : 540;
      const f2 = isCritical ? 560 : 440;
      this._playTone(f1, now, 0.12, 'sawtooth', 0.09);
      this._playTone(f2, now + 0.13, 0.14, 'sawtooth', 0.08);
    }

    playWin() {
      if (!this.unlock() || !this.settings.sfxEnabled) return;
      const now = this.ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => {
        this._playTone(n, now + idx * 0.09, 0.32, 'triangle', 0.18);
      });
    }

    playGameOver() {
      if (!this.unlock() || !this.settings.sfxEnabled) return;
      const now = this.ctx.currentTime;
      // Low ship horn + descending doom chord
      this._playTone(130.81, now, 0.65, 'sawtooth', 0.14);
      this._playTone(164.81, now, 0.65, 'sawtooth', 0.10);
      this._playTone(116.54, now + 0.45, 0.75, 'triangle', 0.18);
    }
  }

  global.CargoShipGame = global.CargoShipGame || {};
  global.CargoShipGame.SoundEngine = SoundEngine;
})(window);
