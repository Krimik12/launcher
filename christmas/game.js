    /* ================================
       AUDIO MANAGER & BACKGROUND MUSIC (Web Audio API)
       ================================ */
    const AudioFX = {
      ctx: null,
      muted: false,
      masterGain: null,
      musicGain: null,
      musicTimer: null,
      musicPlaying: false,
      step: 0,
      init() {
        if (!this.ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) {
            this.ctx = new AC();
            this.masterGain = this.ctx.createGain();
            this.masterGain.gain.value = this.muted ? 0 : 1;
            this.masterGain.connect(this.ctx.destination);

            this.musicGain = this.ctx.createGain();
            this.musicGain.gain.value = 0.28;
            this.musicGain.connect(this.masterGain);
          }
        }
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume();
        }
      },
      setMuted(isMuted) {
        this.muted = isMuted;
        if (this.masterGain && this.ctx) {
          this.masterGain.gain.setTargetAtTime(isMuted ? 0 : 1, this.ctx.currentTime, 0.03);
        }
      },
      startMusic() {
        this.init();
        if (!this.ctx) return;
        this.stopMusic();
        this.musicPlaying = true;
        this.step = 0;

        // 132 BPM upbeat festive Christmas music-box loop (16th/8th feel)
        const stepMs = 155;
        // Notes in Hz (C major festive melody inspired by Jingle Bells)
        const N = {
          _: 0,
          C3: 130.81, F3: 174.61, G3: 196.00,
          C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.00, A4: 440.00,
          C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.00
        };

        const melody = [
          N.E5, N._, N.E5, N._, N.E5, N._, N._, N._,
          N.E5, N._, N.E5, N._, N.E5, N._, N._, N._,
          N.E5, N._, N.G5, N._, N.C5, N._, N.D5, N._,
          N.E5, N._, N._,  N._, N._,  N._, N._,  N._,

          N.F5, N._, N.F5, N._, N.F5, N._, N.F5, N._,
          N.F5, N._, N.E5, N._, N.E5, N._, N.E5, N.E5,
          N.E5, N._, N.D5, N._, N.D5, N._, N.E5, N._,
          N.D5, N._, N._,  N._, N.G5, N._, N._,  N._,

          N.E5, N._, N.E5, N._, N.E5, N._, N._, N._,
          N.E5, N._, N.E5, N._, N.E5, N._, N._, N._,
          N.E5, N._, N.G5, N._, N.C5, N._, N.D5, N._,
          N.E5, N._, N._,  N._, N._,  N._, N._,  N._,

          N.F5, N._, N.F5, N._, N.F5, N._, N.F5, N._,
          N.F5, N._, N.E5, N._, N.E5, N._, N.E5, N.E5,
          N.G5, N._, N.G5, N._, N.F5, N._, N.D5, N._,
          N.C5, N._, N._,  N._, N._,  N._, N._,  N._
        ];

        const bass = [
          N.C3, N.G3, N.C3, N.G3,
          N.C3, N.G3, N.C3, N.G3,
          N.F3, N.C3, N.F3, N.C3,
          N.G3, N.D4, N.G3, N.D4,
          N.C3, N.G3, N.C3, N.G3,
          N.C3, N.G3, N.C3, N.G3,
          N.F3, N.C3, N.F3, N.C3,
          N.G3, N.G3, N.C3, N.C3
        ];

        const arpeggio = [
          N.C4, N.E4, N.G4, N.E4,
          N.C4, N.E4, N.G4, N.E4,
          N.F4, N.A4, N.C5, N.A4,
          N.G4, N.D4, N.G4, N.D4
        ];

        const playTone = (freq, type, dur, vol, detune = 0) => {
          if (!this.ctx || !this.musicGain || !freq) return;
          const now = this.ctx.currentTime;
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(freq, now);
          if (detune) osc.detune.setValueAtTime(detune, now);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(vol, now + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
          osc.connect(gain);
          gain.connect(this.musicGain);
          osc.start(now);
          osc.stop(now + dur + 0.02);
        };

        const playSleighTick = (vol) => {
          if (!this.ctx || !this.musicGain) return;
          const now = this.ctx.currentTime;
          const bufferSize = Math.floor(this.ctx.sampleRate * 0.04);
          const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
          const data = buffer.getChannelData(0);
          for (let i = 0; i < bufferSize; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
          }
          const noise = this.ctx.createBufferSource();
          noise.buffer = buffer;

          const filter = this.ctx.createBiquadFilter();
          filter.type = 'highpass';
          filter.frequency.setValueAtTime(6500, now);

          const gain = this.ctx.createGain();
          gain.gain.setValueAtTime(vol, now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

          noise.connect(filter);
          filter.connect(gain);
          gain.connect(this.musicGain);
          noise.start(now);
        };

        this.musicTimer = setInterval(() => {
          if (!this.musicPlaying || !this.ctx || this.ctx.state !== 'running') return;
          const i = this.step % melody.length;

          // Bright bell/glockenspiel melody
          const mFreq = melody[i];
          if (mFreq) {
            playTone(mFreq, 'sine', 0.28, 0.32);
            playTone(mFreq * 2, 'triangle', 0.14, 0.09);
          }

          // Warm chord arpeggio on every beat
          if (i % 2 === 0) {
            const aFreq = arpeggio[(i / 2) % arpeggio.length];
            playTone(aFreq, 'triangle', 0.26, 0.08);
          }

          // Gentle bassline on downbeats
          if (i % 4 === 0) {
            const bFreq = bass[(i / 4) % bass.length];
            playTone(bFreq, 'triangle', 0.42, 0.18);
          }

          // Crisp sleigh-bell rhythmic ticks on offbeats
          if (i % 2 === 1) {
            playSleighTick(0.08);
          }

          this.step++;
        }, stepMs);
      },
      stopMusic() {
        this.musicPlaying = false;
        if (this.musicTimer) {
          clearInterval(this.musicTimer);
          this.musicTimer = null;
        }
      },
      playHit(type) {
        if (this.muted || !this.ctx || !this.masterGain) return;
        const now = this.ctx.currentTime;

        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.connect(gain);
        gain.connect(this.masterGain);

        if (type === 'bauble') {
          osc.type = 'sine';
          osc.frequency.setValueAtTime(520, now);
          osc.frequency.exponentialRampToValueAtTime(880, now + 0.11);
          gain.gain.setValueAtTime(0.18, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
          osc.start(now);
          osc.stop(now + 0.19);
        } else if (type === 'gift') {
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(660, now);
          osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.14);
          gain.gain.setValueAtTime(0.2, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
          osc.start(now);
          osc.stop(now + 0.25);
        } else if (type === 'snowman') {
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(210, now);
          osc.frequency.exponentialRampToValueAtTime(95, now + 0.22);
          gain.gain.setValueAtTime(0.2, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
          osc.start(now);
          osc.stop(now + 0.27);
        } else {
          // Star chime (double sparkle)
          osc.type = 'sine';
          osc.frequency.setValueAtTime(987.77, now);
          osc.frequency.setValueAtTime(1318.51, now + 0.07);
          gain.gain.setValueAtTime(0.22, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
          osc.start(now);
          osc.stop(now + 0.36);
        }
      },
      playMiss() {
        if (this.muted || !this.ctx || !this.masterGain) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(170, now);
        osc.frequency.exponentialRampToValueAtTime(105, now + 0.11);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.14);
      },
      playSplash() {
        // Squishy meat "splat": noise burst sweeping down + low wet thud
        if (this.muted || !this.ctx || !this.masterGain) return;
        const now = this.ctx.currentTime;
        const dur = 0.26;

        const buffer = this.ctx.createBuffer(1, Math.ceil(this.ctx.sampleRate * dur), this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 1.2;
        filter.frequency.setValueAtTime(2400, now);
        filter.frequency.exponentialRampToValueAtTime(240, now + dur);

        const noiseGain = this.ctx.createGain();
        noiseGain.gain.setValueAtTime(0.5, now);
        noiseGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

        src.connect(filter);
        filter.connect(noiseGain);
        noiseGain.connect(this.masterGain);
        src.start(now);
        src.stop(now + dur);

        // Low wet thud underneath
        const osc = this.ctx.createOscillator();
        const og = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(170, now);
        osc.frequency.exponentialRampToValueAtTime(48, now + 0.13);
        og.gain.setValueAtTime(0.3, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.connect(og);
        og.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.17);
      },
      playGameOver() {
        if (this.muted || !this.ctx || !this.masterGain) return;
        const now = this.ctx.currentTime;
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, i) => {
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now + i * 0.09);
          gain.gain.setValueAtTime(0.12, now + i * 0.09);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.3);
          osc.connect(gain);
          gain.connect(this.masterGain);
          osc.start(now + i * 0.09);
          osc.stop(now + i * 0.09 + 0.31);
        });
      }
    };

      /* ================================
         DOM REFERENCES
         ================================ */
      const snowCanvas = document.getElementById('snow-canvas');
      const snowCtx = snowCanvas.getContext('2d');

      const gameCanvas = document.getElementById('game-canvas');
      const ctx = gameCanvas.getContext('2d');

      const scoreEl = document.getElementById('score-val');
      const timeEl = document.getElementById('time-val');
      const hitsEl = document.getElementById('hits-val');
      const bestEl = document.getElementById('best-val');
      const footerEl = document.getElementById('footer-text');

      const startOverlay = document.getElementById('start-overlay');
      const gameoverOverlay = document.getElementById('gameover-overlay');
    const gameoverBanner = document.getElementById('gameover-banner');
    const gameoverStatsText = document.getElementById('gameover-stats-text');
    const jumpscareOverlay = document.getElementById('jumpscare');
    const ghostOverlay = document.getElementById('santa-ghost');
    const redOverlay = document.getElementById('santa-red');
    const finalScoreEl = document.getElementById('final-score');
    const finalHitsEl = document.getElementById('final-hits');
      const startBtn = document.getElementById('start-btn');
      const replayBtn = document.getElementById('replay-btn');
      const soundBtn = document.getElementById('sound-btn');
      const soundIconOn = document.getElementById('sound-icon-on');
      const soundIconOff = document.getElementById('sound-icon-off');

      /* ================================
         OUTER BACKGROUND SNOWFALL
         ================================ */
      let outerSnow = [];

      function resizeSnow() {
        snowCanvas.width = window.innerWidth;
        snowCanvas.height = window.innerHeight;
        const count = Math.min(120, Math.max(40, Math.floor((snowCanvas.width * snowCanvas.height) / 11000)));
        outerSnow = Array.from({ length: count }, () => ({
          x: Math.random() * snowCanvas.width,
          y: Math.random() * snowCanvas.height,
          r: Math.random() * 2.2 + 0.7,
          vx: (Math.random() - 0.5) * 0.45,
          vy: Math.random() * 0.8 + 0.3,
          alpha: Math.random() * 0.5 + 0.2
        }));
      }

      function renderOuterSnow() {
        snowCtx.clearRect(0, 0, snowCanvas.width, snowCanvas.height);
        for (const f of outerSnow) {
          f.x += f.vx;
          f.y += f.vy;
          if (f.y > snowCanvas.height + 6) {
            f.y = -6;
            f.x = Math.random() * snowCanvas.width;
          }
          if (f.x > snowCanvas.width + 6) f.x = -6;
          if (f.x < -6) f.x = snowCanvas.width + 6;
          snowCtx.beginPath();
          snowCtx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          snowCtx.fillStyle = `rgba(255, 255, 255, ${f.alpha})`;
          snowCtx.fill();
        }
      }

      window.addEventListener('resize', resizeSnow);
      resizeSnow();

      /* ================================
         LOGICAL GAME STAGE (16:9)
         ================================ */
      const GW = 1120;
      const GH = 630;
      gameCanvas.width = GW;
      gameCanvas.height = GH;

    // Game State
    const ROUND_DURATION = 60;
    // Best score ever - kept between sessions
    let highScore = 0;
    try { highScore = parseInt(localStorage.getItem("xmas_highscore") || "0", 10) || 0; } catch (e) {}
    let isPlaying = false;
    let score = 0;
    let hits = 0;
    let misses = 0;
    let timeLeft = ROUND_DURATION;
    let elapsedTime = 0;
    let timerInterval = null;
    let lastTime = 0;
    let spawnAccumulator = 0;
    let lightsPhase = 0;

    let targets = [];
    let particles = [];
    let popups = [];
    let ripples = [];

    // Santa jumpscare state: while active everything is frozen (timer,
    // spawns, movement, aiming). After 3s it ends but Santa stays gone
    // until the next PLAY AGAIN (santaUsed).
    let jumpscareActive = false;
    let santaUsed = false;
    let jumpscareTimeout = null;

    // Post-jumpscare chaos: mini santas rain from the sides every 0.5s for
    // 10s while the big ghost Santa covers the screen. Mini santas are
    // pure visuals (separate array = no hitboxes = click-through).
    let miniSantas = [];
    let chaosSpawnTimer = null;
    let chaosEndTimer = null;
    // True during the 10s chaos: UI is red, targets are meat
    let santaChaosActive = false;
    const hoHoAudio = new Audio('santa-hoho.mp3');
    hoHoAudio.preload = 'auto';
    let hoHoActive = [];   // overlapping copies currently playing

      // Inner canvas stars & falling snow
      const stageStars = Array.from({ length: 50 }, () => ({
        x: Math.random() * GW,
        y: Math.random() * 340,
        r: Math.random() * 1.6 + 0.5,
        phase: Math.random() * Math.PI * 2
      }));

      const stageSnow = Array.from({ length: 65 }, () => ({
        x: Math.random() * GW,
        y: Math.random() * GH,
        r: Math.random() * 2 + 0.8,
        vx: (Math.random() - 0.5) * 14,
        vy: 22 + Math.random() * 34,
        alpha: 0.25 + Math.random() * 0.45
      }));

      // Static decorative pine trees
      const trees = [
        { x: 42, h: 118, w: 66, shade: '#17434a' },
        { x: 102, h: 94, w: 54, shade: '#1c4f57' },
        { x: 162, h: 138, w: 76, shade: '#133a41' },
        { x: 232, h: 104, w: 58, shade: '#1d5158' },
        { x: 298, h: 132, w: 74, shade: '#163f46' },
        { x: 372, h: 92, w: 52, shade: '#1f565d' },
        { x: 440, h: 144, w: 80, shade: '#143c43' },
        { x: 522, h: 112, w: 62, shade: '#1b4c53' },
        { x: 604, h: 138, w: 76, shade: '#133a41' },
        { x: 684, h: 98, w: 56, shade: '#1d5158' },
        { x: 754, h: 146, w: 82, shade: '#143c43' },
        { x: 834, h: 110, w: 60, shade: '#1c4f57' },
        { x: 904, h: 135, w: 74, shade: '#133a41' },
        { x: 980, h: 96, w: 54, shade: '#1f565d' },
        { x: 1054, h: 128, w: 70, shade: '#163f46' }
      ];

      function updateHUD() {
      scoreEl.textContent = score;
      scoreEl.classList.toggle('negative', score < 0);
      hitsEl.textContent = hits;
      timeEl.textContent = timeLeft;
      timeEl.classList.toggle('time-warning', isPlaying && timeLeft <= 10);
      bestEl.textContent = highScore;
    }

    function startGame() {
      AudioFX.init();
      AudioFX.startMusic();
      score = 0;
      hits = 0;
      misses = 0;
      timeLeft = ROUND_DURATION;
      targets = [];
      particles = [];
      popups = [];
      ripples = [];
      spawnAccumulator = 0;
      isPlaying = true;

      // Fresh round: clear any jumpscare and let Santa return
      jumpscareActive = false;
      santaUsed = false;
      clearTimeout(jumpscareTimeout);
      stopSantaChaos();
      if (jumpscareOverlay) jumpscareOverlay.classList.remove('active');
      try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}

        startOverlay.classList.add('hidden');
        gameoverOverlay.classList.add('hidden');
        updateHUD();

        // Launch a few immediate targets from the sides
        spawnTarget();
        spawnTarget();

        clearInterval(timerInterval);
        timerInterval = setInterval(() => {
          if (!isPlaying || jumpscareActive) return;
          timeLeft--;
          elapsedTime = ROUND_DURATION - timeLeft;
          updateHUD();
          if (timeLeft <= 0) {
            endGame();
          }
        }, 1000);
      }

      function endGame() {
      isPlaying = false;
      clearInterval(timerInterval);
      stopSantaChaos();
      AudioFX.stopMusic();
      AudioFX.playGameOver();
      // Keep the best score between sessions
      const isNewHigh = score > highScore;
      if (isNewHigh) {
        highScore = score;
        try { localStorage.setItem("xmas_highscore", String(highScore)); } catch (e) {}
      }
      gameoverBanner.textContent = isNewHigh ? "NEW HIGH SCORE!" : "TIME'S UP";
      finalScoreEl.textContent = score;
      finalHitsEl.textContent = hits;
      const totalClicks = hits + misses;
      const accuracy = totalClicks > 0 ? Math.round((hits / totalClicks) * 100) : 0;
      gameoverStatsText.textContent = `Hits: ${hits} · Misses: ${misses} · Accuracy: ${accuracy}%`;
      gameoverOverlay.classList.remove('hidden');
      updateHUD();
    }

    /* ================================
       DEEP-FRIED SANTA SPRITE (jumpscare)
       Ported from deep_fried_santa_claus.html — drawn once at boot.
       ================================ */
    function drawCleanSanta(c, w, h) {
      const cx = w / 2;
      const cy = h / 2;

      c.clearRect(0, 0, w, h);

      // Shoulders / red coat
      c.fillStyle = '#c0392b';
      c.beginPath();
      c.arc(cx, cy + 165, 165, Math.PI, 0, false);
      c.lineTo(cx + 165, h);
      c.lineTo(cx - 165, h);
      c.closePath();
      c.fill();

      // White coat trim
      c.fillStyle = '#f8fafc';
      c.fillRect(cx - 28, cy + 115, 56, h - (cy + 115));

      // Black belt
      c.fillStyle = '#1e293b';
      c.fillRect(cx - 155, cy + 205, 310, 34);

      // Gold belt buckle
      c.fillStyle = '#f6d365';
      c.fillRect(cx - 28, cy + 199, 56, 46);
      c.fillStyle = '#1e293b';
      c.fillRect(cx - 14, cy + 211, 28, 22);

      // Face
      c.fillStyle = '#f5cba7';
      c.beginPath();
      c.arc(cx, cy + 5, 92, 0, Math.PI * 2);
      c.fill();

      // Rosy cheeks
      c.fillStyle = '#e67e7e';
      c.beginPath();
      c.arc(cx - 48, cy + 18, 16, 0, Math.PI * 2);
      c.arc(cx + 48, cy + 18, 16, 0, Math.PI * 2);
      c.fill();

      // Beard
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(cx, cy + 68, 96, Math.PI, 0, false);
      c.lineTo(cx - 96, cy + 22);
      c.quadraticCurveTo(cx, cy + 48, cx + 96, cy + 22);
      c.closePath();
      c.fill();

      // Beard lower puff
      c.beginPath();
      c.arc(cx, cy + 128, 56, 0, Math.PI * 2);
      c.arc(cx - 48, cy + 106, 42, 0, Math.PI * 2);
      c.arc(cx + 48, cy + 106, 42, 0, Math.PI * 2);
      c.fill();

      // Mustache
      c.fillStyle = '#f1f5f9';
      c.beginPath();
      c.ellipse(cx - 32, cy + 32, 34, 15, -0.18, 0, Math.PI * 2);
      c.ellipse(cx + 32, cy + 32, 34, 15, 0.18, 0, Math.PI * 2);
      c.fill();

      // Nose
      c.fillStyle = '#e74c3c';
      c.beginPath();
      c.arc(cx, cy + 16, 15, 0, Math.PI * 2);
      c.fill();

      // Eyes (base dark dots before glowing white fry)
      c.fillStyle = '#0f172a';
      c.beginPath();
      c.arc(cx - 28, cy - 6, 10, 0, Math.PI * 2);
      c.arc(cx + 28, cy - 6, 10, 0, Math.PI * 2);
      c.fill();

      // Red Santa hat
      c.fillStyle = '#c0392b';
      c.beginPath();
      c.moveTo(cx - 98, cy - 42);
      c.quadraticCurveTo(cx - 10, cy - 220, cx + 125, cy - 90);
      c.quadraticCurveTo(cx + 92, cy - 45, cx + 98, cy - 42);
      c.closePath();
      c.fill();

      // Hat pom-pom
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(cx + 128, cy - 78, 24, 0, Math.PI * 2);
      c.fill();

      // Hat white fur brim
      c.fillStyle = '#ffffff';
      if (typeof c.roundRect === 'function') {
        c.beginPath();
        c.roundRect(cx - 106, cy - 58, 212, 36, 18);
        c.fill();
      } else {
        c.fillRect(cx - 106, cy - 58, 212, 36);
      }
    }

    // Deep-fry pass: crunch, contrast, chromatic aberration, grain and
    // blindingly white glowing eyes — applied directly to `octx`.
    function deepFrySanta(octx, w, h) {
      // 1) Low-res crunch pass
      const small = document.createElement('canvas');
      small.width = 160;
      small.height = 160;
      const sctx = small.getContext('2d');
      sctx.drawImage(octx.canvas, 0, 0, 160, 160);

      // 2) Draw back with dark contrast & deep fry
      octx.save();
      octx.clearRect(0, 0, w, h);
      octx.filter = 'contrast(420%) saturate(420%) brightness(48%) hue-rotate(-16deg)';
      octx.imageSmoothingEnabled = false;
      octx.drawImage(small, 0, 0, w, h);
      octx.filter = 'none';
      octx.restore();

      // 3) RGB chromatic aberration + heavy grain + crushed tones
      const imgData = octx.getImageData(0, 0, w, h);
      const d = imgData.data;
      const copy = new Uint8ClampedArray(d);
      const shift = 7;

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const leftIdx = (y * w + Math.max(0, x - shift)) * 4;
          const rightIdx = (y * w + Math.min(w - 1, x + shift)) * 4;

          let r = copy[rightIdx] * 0.92;
          let g = copy[i + 1] * 0.55;
          let b = copy[leftIdx + 2] * 0.38;

          const noise = (Math.random() - 0.5) * 58;
          r += noise;
          g += noise * 0.7;
          b += noise * 0.5;

          r = r > 175 ? 255 : r < 55 ? 0 : Math.round(r / 34) * 34;
          g = g > 190 ? 255 : g < 55 ? 0 : Math.round(g / 40) * 40;
          b = b > 200 ? 255 : b < 60 ? 0 : Math.round(b / 46) * 46;

          d[i] = Math.min(255, Math.max(0, r));
          d[i + 1] = Math.min(255, Math.max(0, g));
          d[i + 2] = Math.min(255, Math.max(0, b));
        }
      }
      octx.putImageData(imgData, 0, 0);

      // 4) Blindingly pure-white glowing eyes
      const eyes = [
        [w / 2 - 28, h / 2 - 6],
        [w / 2 + 28, h / 2 - 6]
      ];
      for (const eye of eyes) {
        const ex = eye[0];
        const ey = eye[1];
        octx.save();
        octx.globalCompositeOperation = 'screen';
        const flare = octx.createRadialGradient(ex, ey, 4, ex, ey, 90);
        flare.addColorStop(0, 'rgba(255, 255, 255, 1)');
        flare.addColorStop(0.28, 'rgba(255, 255, 255, 0.98)');
        flare.addColorStop(0.55, 'rgba(255, 255, 255, 0.45)');
        flare.addColorStop(1, 'rgba(255, 255, 255, 0)');
        octx.fillStyle = flare;
        octx.beginPath();
        octx.arc(ex, ey, 90, 0, Math.PI * 2);
        octx.fill();

        octx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        octx.fillRect(ex - 110, ey - 4, 220, 8);
        octx.restore();

        octx.fillStyle = '#ffffff';
        octx.beginPath();
        octx.arc(ex, ey, 14, 0, Math.PI * 2);
        octx.fill();
      }
    }

    // Bake the sprite once at boot so gameplay never pays for it.
    const santaSprite = (function buildSantaSprite() {
      const size = 512;
      const off = document.createElement('canvas');
      off.width = size;
      off.height = size;
      const octx = off.getContext('2d');
      drawCleanSanta(octx, size, size);
      deepFrySanta(octx, size, size);
      return off;
    })();

    function triggerJumpscare() {
      if (jumpscareActive || santaUsed) return;
      jumpscareActive = true;
      santaUsed = true;

      // Silence the music while the screen is black
      AudioFX.stopMusic();

      if (jumpscareOverlay) jumpscareOverlay.classList.add('active');

      // Creepy TTS — runs inside the click gesture, so it's allowed.
      try {
        const synth = window.speechSynthesis;
        if (synth) {
          synth.cancel();
          const utter = new SpeechSynthesisUtterance('why did you press me .....');
          utter.pitch = 0.1;
          utter.rate = 0.55;
          utter.volume = 1;
          synth.speak(utter);
        }
      } catch (e) {}

      // 3 seconds later: unpause and carry on like nothing happened.
      // Santa stays gone until PLAY AGAIN resets santaUsed.
      clearTimeout(jumpscareTimeout);
      jumpscareTimeout = setTimeout(() => {
        jumpscareActive = false;
        if (jumpscareOverlay) jumpscareOverlay.classList.remove('active');
        if (isPlaying) {
          AudioFX.startMusic();
          startSantaChaos();
        }
      }, 3000);
    }

    /* ---- Post-jumpscare chaos: ghost overlay + mini santa rain (10s) ---- */
    function spawnMiniSanta() {
      const r = 45 + Math.random() * 15;   // bigger: 90-120px wide
      miniSantas.push({
        // Spawn OFF the canvas, above the top of the screen, and fall in
        x: 40 + Math.random() * (GW - 80),
        y: -r - 24,
        vx: (Math.random() - 0.5) * 200,   // random sideways drift
        vy: 70 + Math.random() * 170,
        gravity: 300 + Math.random() * 160,
        rot: (Math.random() - 0.5) * 0.7,
        rotSpeed: (Math.random() - 0.5) * 2.4,
        r
      });
    }

    function playHoHo() {
      // New instance every burst so the ho-ho-hos OVERLAP and stack up
      try {
        const a = hoHoAudio.cloneNode();
        a.muted = !!AudioFX.muted;
        const p = a.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
        hoHoActive.push(a);
        a.addEventListener('ended', () => {
          const i = hoHoActive.indexOf(a);
          if (i !== -1) hoHoActive.splice(i, 1);
        });
      } catch (e) {}
    }

    function stopSantaChaos() {
      clearInterval(chaosSpawnTimer);
      chaosSpawnTimer = null;
      clearTimeout(chaosEndTimer);
      chaosEndTimer = null;
      miniSantas = [];
      santaChaosActive = false;
      if (ghostOverlay) ghostOverlay.classList.remove('active');
      if (redOverlay) redOverlay.classList.remove('active');
      for (const a of hoHoActive) { try { a.pause(); } catch (e) {} }
      hoHoActive = [];
    }

    function startSantaChaos() {
      stopSantaChaos();

      // Stretch the baked deep-fried Santa over the whole screen
      if (ghostOverlay) {
        try { ghostOverlay.style.backgroundImage = 'url(' + santaSprite.toDataURL() + ')'; } catch (e) {}
        ghostOverlay.classList.add('active');
      }
      // ...and turn the whole UI red
      if (redOverlay) redOverlay.classList.add('active');
      santaChaosActive = true;

      // A burst every 0.5s: one from each side, ho-ho-ho each time
      const burst = () => {
        spawnMiniSanta();
        spawnMiniSanta();
        playHoHo();
      };
      burst();
      chaosSpawnTimer = setInterval(burst, 500);

      // ...and after 10 seconds everything vanishes, like nothing happened
      chaosEndTimer = setTimeout(stopSantaChaos, 10000);
    }

    function spawnTarget() {
      const roll = Math.random();
      let type = 'bauble';
      let points = 10;
      let radius = 29;
      let speedMul = 1;

      if (!santaUsed && !jumpscareActive && roll < 0.05) {
        // Rare deep-fried Santa — hitting him triggers the jumpscare
        type = 'santa';
        points = 0;
        radius = 46;
        speedMul = 1.05;
      } else if (roll > 0.84) {
        type = 'snowman';
        points = -20;
        radius = 28;
        speedMul = 1.05;
      } else if (roll > 0.68) {
        type = 'star';
        points = 30;
        radius = 23;
        speedMul = 1.45;
      } else if (roll > 0.42) {
        type = 'gift';
        points = 20;
        radius = 28;
        speedMul = 1.15;
      }

      // Progressive speed-up at 30s remaining and in final 20s
      const timeSpeedBoost = timeLeft <= 20 ? 1.55 : timeLeft <= 30 ? 1.28 : 1;
      const speedScale = timeSpeedBoost;

      // Strictly spawn from the left or right sides along parabolic arcs
      const fromLeft = Math.random() < 0.5;
      const vxMag = (195 + Math.random() * 145) * speedMul * speedScale;
      const startY = 230 + Math.random() * 240;
      const peakLift = -(250 + Math.random() * 190);
      targets.push({
        type,
        points,
        radius,
        x: fromLeft ? -radius - 12 : GW + radius + 12,
        y: startY,
        vx: fromLeft ? vxMag : -vxMag,
        vy: peakLift,
        gravity: 340 + Math.random() * 120,
        rot: 0,
        rotSpeed: (Math.random() - 0.5) * 1.1,
        life: 0
      });
    }

    function spawnRipple(x, y, color) {
      ripples.push({ x, y, r: 8, color, life: 0, maxLife: 0.36 });
    }

      function spawnEffects(x, y, type, points) {
        const isPenalty = points < 0;
        // During the chaos everything is meat: hits explode into red gore
        const color = santaChaosActive
          ? '#ff2b2b'
          : isPenalty
          ? '#ff6b6b'
          : type === 'star'
          ? '#ffe066'
          : type === 'gift'
          ? '#7ce8db'
          : '#ffffff';

        // Expanding hit-ring ripple
        ripples.push({
          x,
          y,
          r: 12,
          maxR: 54,
          color,
          life: 0,
          maxLife: 0.38
        });

        // Particle burst
        const palette = santaChaosActive
          ? ['#ff2b2b', '#c40000', '#7a0000', '#ff9090']
          : isPenalty
          ? ['#ff6b6b', '#ffffff', '#e74c3c', '#cbd5e1']
          : type === 'star'
          ? ['#ffe066', '#ffd43b', '#ffffff', '#f59f00']
          : type === 'gift'
          ? ['#2a9d8f', '#f6d365', '#a8dadc', '#ffffff']
          : ['#ff5e57', '#f6d365', '#ffffff', '#e74c3c'];

        for (let i = 0; i < 16; i++) {
          const angle = (Math.PI * 2 * i) / 16 + (Math.random() - 0.5) * 0.3;
          const speed = 75 + Math.random() * 185;
          particles.push({
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            r: 2.5 + Math.random() * 3.8,
            color: palette[Math.floor(Math.random() * palette.length)],
            life: 0,
            maxLife: 0.42 + Math.random() * 0.25
          });
        }

        // Floating score popup
        popups.push({
          x,
          y: y - 10,
          text: points > 0 ? `+${points}` : `${points}`,
          color: isPenalty ? '#ff6b6b' : color,
          life: 0,
          maxLife: 0.8
        });
      }

      /* ================================
         DRAWING FUNCTIONS
         ================================ */
      function drawScene(dt) {
        // Dark teal-blue night sky gradient
        const skyGrad = ctx.createLinearGradient(0, 0, 0, GH);
        skyGrad.addColorStop(0, '#0c2238');
        skyGrad.addColorStop(0.65, '#193d56');
        skyGrad.addColorStop(1, '#26536d');
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, GW, GH);

        // Twinkling stars
        for (const s of stageStars) {
          const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(lightsPhase * 2.2 + s.phase));
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
          ctx.fill();
        }

        // Falling snow inside stage
        for (const f of stageSnow) {
          f.x += f.vx * dt;
          f.y += f.vy * dt;
          if (f.y > GH + 4) {
            f.y = -4;
            f.x = Math.random() * GW;
          }
          if (f.x > GW + 4) f.x = -4;
          if (f.x < -4) f.x = GW + 4;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha})`;
          ctx.fill();
        }

        // Glowing pale-yellow crescent moon (upper right)
        ctx.save();
        ctx.translate(935, 118);
        ctx.shadowColor = 'rgba(255, 245, 180, 0.5)';
        ctx.shadowBlur = 24;
        ctx.fillStyle = '#fff3b0';
        ctx.beginPath();
        ctx.arc(0, 0, 42, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#112c45';
        ctx.beginPath();
        ctx.arc(15, -11, 36, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Back layered mountain silhouettes
        ctx.fillStyle = '#254a63';
        ctx.beginPath();
        ctx.moveTo(0, GH);
        ctx.lineTo(0, 392);
        ctx.lineTo(190, 262);
        ctx.lineTo(395, 396);
        ctx.lineTo(615, 212);
        ctx.lineTo(845, 390);
        ctx.lineTo(1015, 276);
        ctx.lineTo(GW, 362);
        ctx.lineTo(GW, GH);
        ctx.closePath();
        ctx.fill();

        // Front layered mountain silhouettes
        ctx.fillStyle = '#366078';
        ctx.beginPath();
        ctx.moveTo(0, GH);
        ctx.lineTo(0, 446);
        ctx.lineTo(145, 366);
        ctx.lineTo(335, 456);
        ctx.lineTo(545, 332);
        ctx.lineTo(755, 452);
        ctx.lineTo(945, 356);
        ctx.lineTo(GW, 432);
        ctx.lineTo(GW, GH);
        ctx.closePath();
        ctx.fill();

        // Dark green pine trees along horizon
        for (const t of trees) {
          drawPineTree(t.x, 515, t.w, t.h, t.shade);
        }

        // Gently curved bright white snowy ground
        ctx.fillStyle = '#e2eff5';
        ctx.beginPath();
        ctx.moveTo(0, GH);
        ctx.lineTo(0, 520);
        ctx.quadraticCurveTo(280, 475, 580, 525);
        ctx.quadraticCurveTo(860, 565, GW, 505);
        ctx.lineTo(GW, GH);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#f8fcfe';
        ctx.beginPath();
        ctx.moveTo(0, GH);
        ctx.lineTo(0, 548);
        ctx.quadraticCurveTo(320, 585, 650, 535);
        ctx.quadraticCurveTo(920, 495, GW, 545);
        ctx.lineTo(GW, GH);
        ctx.closePath();
        ctx.fill();

        // Glowing multicolored Christmas lights draped across top edge
        drawChristmasLights();
      }

      function drawPineTree(cx, baseY, w, h, color) {
        ctx.fillStyle = '#5c3c28';
        ctx.fillRect(cx - 5, baseY - 12, 10, 26);

        ctx.fillStyle = color;
        for (let i = 0; i < 3; i++) {
          const tierW = w * (1 - i * 0.22);
          const tierH = h * 0.48;
          const yBottom = baseY - 10 - i * (h * 0.27);
          ctx.beginPath();
          ctx.moveTo(cx, yBottom - tierH);
          ctx.lineTo(cx - tierW / 2, yBottom);
          ctx.lineTo(cx + tierW / 2, yBottom);
          ctx.closePath();
          ctx.fill();
        }
      }

      function drawChristmasLights() {
        ctx.save();
        ctx.strokeStyle = 'rgba(15, 28, 42, 0.85)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-10, 20);
        ctx.quadraticCurveTo(GW * 0.5, 60, GW + 10, 20);
        ctx.stroke();

        const bulbColors = ['#ffd166', '#ff6b6b', '#64dfdf', '#fff5d6'];
        const count = 24;
        for (let i = 0; i < count; i++) {
          const u = (i + 0.5) / count;
          const x = -10 + u * (GW + 20);
          const y = (1 - u) * (1 - u) * 20 + 2 * (1 - u) * u * 60 + u * u * 20;
          const color = bulbColors[i % bulbColors.length];
          const glow = 0.65 + 0.35 * Math.sin(lightsPhase * 3.2 + i * 0.9);

          ctx.fillStyle = '#1e293b';
          ctx.fillRect(x - 3, y - 1, 6, 5);

          ctx.beginPath();
          ctx.arc(x, y + 8, 5.8, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.shadowColor = color;
          ctx.shadowBlur = 11 * glow;
          ctx.fill();
          ctx.shadowBlur = 0;
        }
        ctx.restore();
      }

      // Cartoon chunk of meat with a bone — replaces all targets during chaos
      function drawMeat(r) {
        const g = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.15, 0, 0, r);
        g.addColorStop(0, '#ff7a7a');
        g.addColorStop(0.5, '#ee3333');
        g.addColorStop(1, '#8b1a1a');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-r, 0);
        ctx.bezierCurveTo(-r * 0.95, -r * 0.75, -r * 0.3, -r * 1.05, r * 0.15, -r * 0.9);
        ctx.bezierCurveTo(r * 0.8, -r * 0.8, r * 1.05, -r * 0.2, r * 0.9, r * 0.35);
        ctx.bezierCurveTo(r * 0.7, r * 0.95, -r * 0.2, r * 1.05, -r * 0.7, r * 0.6);
        ctx.bezierCurveTo(-r * 1.05, r * 0.3, -r * 1.05, r * 0.2, -r, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#5c0f0f';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Fat marbling
        ctx.strokeStyle = 'rgba(255, 235, 225, 0.85)';
        ctx.lineWidth = Math.max(3, r * 0.14);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-r * 0.5, -r * 0.15);
        ctx.quadraticCurveTo(-r * 0.1, -r * 0.45, r * 0.35, -r * 0.2);
        ctx.moveTo(-r * 0.25, r * 0.35);
        ctx.quadraticCurveTo(r * 0.1, r * 0.1, r * 0.55, r * 0.35);
        ctx.stroke();

        // Bone sticking out the side
        ctx.save();
        ctx.rotate(0.7);
        ctx.fillStyle = '#f5f0e6';
        ctx.strokeStyle = '#d6ccbb';
        ctx.lineWidth = 2;
        ctx.fillRect(r * 0.55, -r * 0.18, r * 0.8, r * 0.36);
        ctx.strokeRect(r * 0.55, -r * 0.18, r * 0.8, r * 0.36);
        ctx.beginPath();
        ctx.arc(r * 1.35, -r * 0.14, r * 0.17, 0, Math.PI * 2);
        ctx.arc(r * 1.35, r * 0.14, r * 0.17, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      function drawTarget(t) {
        ctx.save();
        ctx.translate(t.x, t.y);
        ctx.rotate(t.rot);

        // During the 10s chaos everything is meat (same hitboxes, no changes)
        if (santaChaosActive) {
          drawMeat(t.radius);
          ctx.restore();
          return;
        }

        if (t.type === 'bauble') {
          const r = t.radius;
          // Gold cap & ring
          ctx.fillStyle = '#f6d365';
          ctx.fillRect(-7, -r - 7, 14, 9);
          ctx.strokeStyle = '#d4a017';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, -r - 9, 4, 0, Math.PI * 2);
          ctx.stroke();

          // Red sphere
          const grad = ctx.createRadialGradient(-r * 0.32, -r * 0.35, r * 0.1, 0, 0, r);
          grad.addColorStop(0, '#ff7b72');
          grad.addColorStop(0.55, '#e74c3c');
          grad.addColorStop(1, '#991b1b');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.fill();

          // White curved highlight
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.lineWidth = 3.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.68, Math.PI * 1.12, Math.PI * 1.48);
          ctx.stroke();
        } else if (t.type === 'gift') {
          const s = t.radius * 1.65;
          const half = s / 2;

          // Green box
          ctx.fillStyle = '#2a9d8f';
          ctx.fillRect(-half, -half + 4, s, s - 4);

          // Darker lid
          ctx.fillStyle = '#1f7a6f';
          ctx.fillRect(-half - 2, -half, s + 4, 10);

          // Yellow ribbons
          ctx.fillStyle = '#f6d365';
          ctx.fillRect(-5, -half, 10, s);
          ctx.fillRect(-half, -4, s, 9);

          // Bow
          ctx.strokeStyle = '#f6d365';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.ellipse(-8, -half - 4, 7, 4.5, -0.35, 0, Math.PI * 2);
          ctx.ellipse(8, -half - 4, 7, 4.5, 0.35, 0, Math.PI * 2);
          ctx.stroke();
        } else if (t.type === 'star') {
          const outerR = t.radius;
          const innerR = outerR * 0.45;
          ctx.shadowColor = 'rgba(255, 224, 102, 0.7)';
          ctx.shadowBlur = 14;
          ctx.fillStyle = '#ffd43b';
          ctx.strokeStyle = '#fff3bf';
          ctx.lineWidth = 2;
          ctx.beginPath();
          for (let i = 0; i < 10; i++) {
            const rad = i % 2 === 0 ? outerR : innerR;
            const angle = (Math.PI / 5) * i - Math.PI / 2;
            const px = Math.cos(angle) * rad;
            const py = Math.sin(angle) * rad;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.shadowBlur = 0;
        } else if (t.type === 'snowman') {
          // Snowman penalty target (-20)
          ctx.fillStyle = '#f8fafc';
          ctx.beginPath();
          ctx.arc(0, 12, 16, 0, Math.PI * 2);
          ctx.arc(0, -10, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          // Red scarf
          ctx.fillStyle = '#e74c3c';
          ctx.fillRect(-11, -1, 22, 5);
          ctx.fillRect(4, 2, 5, 11);

          // Eyes & carrot nose
          ctx.fillStyle = '#1e293b';
          ctx.beginPath();
          ctx.arc(-4.5, -13, 1.8, 0, Math.PI * 2);
          ctx.arc(4.5, -13, 1.8, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#f97316';
          ctx.beginPath();
          ctx.moveTo(0, -10);
          ctx.lineTo(10, -8);
          ctx.lineTo(0, -6.5);
          ctx.closePath();
          ctx.fill();

          // Hat
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(-13, -22, 26, 3.5);
          ctx.fillRect(-8.5, -34, 17, 12);
          ctx.fillStyle = '#e74c3c';
          ctx.fillRect(-8.5, -25, 17, 3);
        } else if (t.type === 'santa') {
          // Deep-fried Santa target (baked at boot)
          const s = t.radius;
          ctx.drawImage(santaSprite, -s, -s, s * 2, s * 2);
        }

        ctx.restore();
      }

      function drawEffects() {
        // Hit-ring ripples
        for (const rip of ripples) {
          const p = rip.life / rip.maxLife;
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - p);
          ctx.strokeStyle = rip.color;
          ctx.lineWidth = 3 * (1 - p);
          ctx.beginPath();
          ctx.arc(rip.x, rip.y, rip.r + p * 36, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        for (const p of particles) {
          const alpha = Math.max(0, 1 - p.life / p.maxLife);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Floating score popups
        for (const pop of popups) {
          const alpha = Math.max(0, 1 - pop.life / pop.maxLife);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.font = '800 24px "Segoe UI", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#0a1622';
          ctx.fillText(pop.text, pop.x + 2, pop.y + 2);
          ctx.fillStyle = pop.color;
          ctx.fillText(pop.text, pop.x, pop.y);
          ctx.restore();
        }
      }

      /* ================================
         MAIN ANIMATION LOOP
         ================================ */
      function loop(timestamp) {
        if (!lastTime) lastTime = timestamp;
        const dt = Math.min(0.05, (timestamp - lastTime) / 1000);
        lastTime = timestamp;
        lightsPhase += dt;

        renderOuterSnow();

        if (isPlaying && !jumpscareActive) {
          const timeSpeedBoost = timeLeft <= 20 ? 0.58 : timeLeft <= 30 ? 0.78 : 1;
          const spawnInterval = Math.max(0.35, 0.9 * timeSpeedBoost);
          spawnAccumulator += dt;
          if (spawnAccumulator >= spawnInterval) {
            spawnAccumulator = 0;
            if (targets.length < 12) spawnTarget();
          }
        }

        // Update targets along parabolic side arcs (frozen during jumpscare)
        if (!jumpscareActive) {
          for (let i = targets.length - 1; i >= 0; i--) {
            const t = targets[i];
            t.life += dt;
            t.rot += t.rotSpeed * dt;
            t.x += t.vx * dt;
            t.vy += t.gravity * dt;
            t.y += t.vy * dt;

            if (t.x < -90 || t.x > GW + 90 || t.y > GH + 90) {
              targets.splice(i, 1);
            }
          }
        }

        // Update ripples
        for (let i = ripples.length - 1; i >= 0; i--) {
          const rip = ripples[i];
          rip.life += dt;
          if (rip.life >= rip.maxLife) ripples.splice(i, 1);
        }

        // Update particles
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          p.life += dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy += 260 * dt;
          if (p.life >= p.maxLife) particles.splice(i, 1);
        }

        // Update popups
        for (let i = popups.length - 1; i >= 0; i--) {
          popups[i].life += dt;
          popups[i].y -= 52 * dt;
          if (popups[i].life >= popups[i].maxLife) popups.splice(i, 1);
        }

        // Update mini santas (visual only — no hitboxes, clicks pass through)
        for (let i = miniSantas.length - 1; i >= 0; i--) {
          const m = miniSantas[i];
          m.rot += m.rotSpeed * dt;
          m.x += m.vx * dt;
          m.vy += m.gravity * dt;
          m.y += m.vy * dt;
          if (m.x < -90 || m.x > GW + 90 || m.y > GH + 90) {
            miniSantas.splice(i, 1);
          }
        }

        // Draw stage
        drawScene(dt);
        for (const t of targets) drawTarget(t);
        for (const m of miniSantas) {
          ctx.save();
          ctx.globalAlpha = 0.55;   // transparent santas
          ctx.translate(m.x, m.y);
          ctx.rotate(m.rot);
          ctx.drawImage(santaSprite, -m.r, -m.r, m.r * 2, m.r * 2);
          ctx.restore();
        }
        drawEffects();

        requestAnimationFrame(loop);
      }

      /* ================================
         INPUT & CONTROLS
         ================================ */
      gameCanvas.addEventListener('pointerdown', (e) => {
        if (!isPlaying) return;
        if (jumpscareActive) return;   // no aiming while the screen is black
        AudioFX.init();

        const rect = gameCanvas.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * GW;
        const y = ((e.clientY - rect.top) / rect.height) * GH;

        let hitFound = false;
        for (let i = targets.length - 1; i >= 0; i--) {
          const t = targets[i];
          const dx = x - t.x;
          const dy = y - t.y;
          const hitRadius = t.radius + 14; // generous hitbox
          if (dx * dx + dy * dy <= hitRadius * hitRadius) {
            if (t.type === 'santa') {
              // Hit Santa = jumpscare. No score, no effects — just freeze.
              targets.splice(i, 1);
              triggerJumpscare();
              return;
            }
            score += t.points;
            if (t.points > 0) hits++;
            else misses++;
            hitFound = true;
            updateHUD();
            if (santaChaosActive) AudioFX.playSplash();
            else AudioFX.playHit(t.type);
            spawnEffects(t.x, t.y, t.type, t.points);
            targets.splice(i, 1);
            break;
          }
        }

        if (!hitFound) {
          score -= 2;
          misses++;
          updateHUD();
          AudioFX.playMiss();
          spawnRipple(x, y, '#ff6b6b');
          popups.push({
            x,
            y: y - 6,
            text: '-2',
            color: '#ff6b6b',
            life: 0,
            maxLife: 0.75
          });
        }
      });

      startBtn.addEventListener('click', () => startGame());
      replayBtn.addEventListener('click', () => startGame());

      if (soundBtn) {
        soundBtn.addEventListener('click', () => {
          AudioFX.init();
          AudioFX.setMuted(!AudioFX.muted);
          if (soundIconOn) soundIconOn.style.display = AudioFX.muted ? 'none' : 'block';
          if (soundIconOff) soundIconOff.style.display = AudioFX.muted ? 'block' : 'none';
        });
      }

      // Start immediately
      updateHUD();
      requestAnimationFrame(loop);
