/**
 * OceanWaveSystem - Simulates animated ocean waves, sea conditions (calm/moderate/storm),
 * buoyancy heave/slope forces, rain, lightning, and pooled splash/foam particles.
 */
(function (global) {
  'use strict';

  const WAVE_PROFILES = {
    calm: {
      label: 'Calm Seas',
      amp1: 5.5, freq1: 0.012, speed1: 1.4,
      amp2: 2.8, freq2: 0.023, speed2: -0.9,
      amp3: 1.4, freq3: 0.041, speed3: 2.1,
      torqueAmp: 0.008,
      torqueFreq: 0.85,
      foamRate: 0.15,
      rainCount: 0
    },
    moderate: {
      label: 'Moderate Swells',
      amp1: 13.5, freq1: 0.011, speed1: 1.95,
      amp2: 6.5, freq2: 0.022, speed2: -1.35,
      amp3: 3.2, freq3: 0.038, speed3: 2.6,
      torqueAmp: 0.038,
      torqueFreq: 1.25,
      foamRate: 0.45,
      rainCount: 0
    },
    storm: {
      label: 'Storm Tempest',
      amp1: 23.0, freq1: 0.010, speed1: 2.55,
      amp2: 11.5, freq2: 0.021, speed2: -1.85,
      amp3: 5.5, freq3: 0.037, speed3: 3.2,
      torqueAmp: 0.088,
      torqueFreq: 1.65,
      foamRate: 0.85,
      rainCount: 75
    }
  };

  class OceanWaveSystem {
    constructor() {
      this.mode = 'calm';
      this.difficultyFactor = 1.0;
      this.time = 0;
      this.baseWaterlineY = 515;

      // Pooled particle arrays for mobile performance
      this.particles = [];
      this.maxParticles = 140;
      this.rain = [];
      this.lightningAlpha = 0;
      this._lightningTimer = 4.5;
    }

    configure(mode, difficultyFactor, lowFx) {
      this.mode = WAVE_PROFILES[mode] ? mode : 'calm';
      this.difficultyFactor = difficultyFactor || 1.0;
      this.lowFx = Boolean(lowFx);
      this.particles.length = 0;
      this.lightningAlpha = 0;
      this._lightningTimer = 3.5 + Math.random() * 5;

      const profile = this.getProfile();
      const targetRain = this.lowFx ? Math.floor(profile.rainCount * 0.45) : profile.rainCount;
      this.rain = [];
      for (let i = 0; i < targetRain; i++) {
        this.rain.push({
          x: Math.random() * 1400,
          y: Math.random() * 720,
          len: 12 + Math.random() * 14,
          speed: 580 + Math.random() * 240
        });
      }
    }

    getProfile() {
      return WAVE_PROFILES[this.mode] || WAVE_PROFILES.calm;
    }

    getHeightAt(x, tOffset = 0) {
      const p = this.getProfile();
      const t = this.time + tOffset;
      const scale = 0.72 + 0.28 * this.difficultyFactor;
      const y1 = Math.sin(x * p.freq1 + t * p.speed1) * p.amp1 * scale;
      const y2 = Math.sin(x * p.freq2 + t * p.speed2) * p.amp2 * scale;
      const y3 = Math.cos(x * p.freq3 + t * p.speed3) * p.amp3 * scale;
      return this.baseWaterlineY + y1 + y2 + y3;
    }

    getSlopeAt(centerX, spanHalf = 190) {
      const yLeft = this.getHeightAt(centerX - spanHalf);
      const yRight = this.getHeightAt(centerX + spanHalf);
      return Math.atan2(yRight - yLeft, spanHalf * 2);
    }

    getWaveTorque() {
      const p = this.getProfile();
      const t = this.time;
      const primary = Math.sin(t * p.torqueFreq) * p.torqueAmp;
      const secondary = Math.sin(t * p.torqueFreq * 1.73 + 1.1) * p.torqueAmp * 0.52;
      return (primary + secondary) * this.difficultyFactor;
    }

    spawnSplash(x, y, intensity = 1) {
      const count = this.lowFx ? Math.ceil(10 * intensity) : Math.ceil(22 * intensity);
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= this.maxParticles) {
          this.particles.shift();
        }
        const angle = -Math.PI * 0.12 - Math.random() * Math.PI * 0.76;
        const speed = (120 + Math.random() * 240) * Math.min(1.6, intensity);
        this.particles.push({
          type: 'splash',
          x: x + (Math.random() - 0.5) * 34,
          y: y + (Math.random() - 0.5) * 6,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          radius: 2.5 + Math.random() * 4.5,
          life: 0,
          maxLife: 0.55 + Math.random() * 0.45,
          color: Math.random() > 0.35 ? '#e6f7ff' : '#7fd3f7'
        });
      }
    }

    spawnFoam(x, y, vx = 0) {
      if (this.particles.length >= this.maxParticles) return;
      this.particles.push({
        type: 'foam',
        x,
        y,
        vx: vx + (Math.random() - 0.5) * 24,
        vy: -12 - Math.random() * 25,
        radius: 2 + Math.random() * 3,
        life: 0,
        maxLife: 0.5 + Math.random() * 0.4,
        color: 'rgba(255,255,255,0.75)'
      });
    }

    spawnSmoke(x, y) {
      if (this.lowFx || this.particles.length >= this.maxParticles) return;
      this.particles.push({
        type: 'smoke',
        x,
        y,
        vx: -28 - Math.random() * 18,
        vy: -22 - Math.random() * 14,
        radius: 5 + Math.random() * 5,
        life: 0,
        maxLife: 1.4 + Math.random() * 0.7,
        color: '#dce4ec'
      });
    }

    spawnScoreBurst(x, y, color = '#ffd166') {
      const count = this.lowFx ? 6 : 12;
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= this.maxParticles) this.particles.shift();
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.3;
        const speed = 70 + Math.random() * 90;
        this.particles.push({
          type: 'spark',
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 30,
          radius: 3 + Math.random() * 2.5,
          life: 0,
          maxLife: 0.55 + Math.random() * 0.25,
          color
        });
      }
    }

    update(dt) {
      this.time += dt;
      const p = this.getProfile();

      // Ambient crest foam
      if (!this.lowFx && Math.random() < p.foamRate * dt * 12) {
        const fx = 60 + Math.random() * 1160;
        this.spawnFoam(fx, this.getHeightAt(fx) - 2, -20);
      }

      // Storm lightning & rain
      if (this.mode === 'storm') {
        this._lightningTimer -= dt;
        if (this._lightningTimer <= 0) {
          this.lightningAlpha = this.lowFx ? 0.25 : 0.5;
          this._lightningTimer = 4 + Math.random() * 7;
        }
        if (this.lightningAlpha > 0) {
          this.lightningAlpha = Math.max(0, this.lightningAlpha - dt * 1.9);
        }
        for (let i = 0; i < this.rain.length; i++) {
          const r = this.rain[i];
          r.x -= r.speed * 0.26 * dt;
          r.y += r.speed * dt;
          if (r.y > 720 || r.x < -40) {
            r.x = Math.random() * 1450;
            r.y = -20;
          }
        }
      } else {
        this.lightningAlpha = 0;
      }

      // Update pooled particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.life += dt;
        if (pt.life >= pt.maxLife) {
          this.particles.splice(i, 1);
          continue;
        }
        if (pt.type === 'splash' || pt.type === 'spark') {
          pt.vy += 520 * dt;
        } else if (pt.type === 'smoke') {
          pt.radius += 7 * dt;
        }
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
      }
    }
  }

  global.CargoShipGame = global.CargoShipGame || {};
  global.CargoShipGame.OceanWaveSystem = OceanWaveSystem;
})(window);
