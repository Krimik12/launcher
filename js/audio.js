/* ==========================================================================
   Web Audio hover/click SFX — no audio files, everything is synthesised.
   Exposed as the global `SFX`.
     SFX.blip(i)   short pleasant blip, pitch varies with i (play on hover)
     SFX.click()    slightly lower tick, used when a card is activated
     SFX.setMuted(bool) / SFX.toggleMute() / SFX.muted
     SFX.stats     { plays, skipped } — handy for debugging/testing
   ========================================================================== */

const SFX = (function () {
  const STORAGE_KEY = "launcher.muted";

  // Pentatonic-ish scale so different cards sound like a little melody.
  const SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];

  let ctx = null;
  let master = null;
  let muted = false;
  let unlocked = false;

  const stats = { plays: 0, skipped: 0 };

  try {
    muted = window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch (e) {
    muted = false;
  }

  /* --- context ---------------------------------------------------------- */
  function ensureContext() {
    if (!ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      try {
        ctx = new Ctor();
      } catch (e) {
        return null;
      }
      master = ctx.createGain();
      master.gain.value = 0.16; // gentle overall volume
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") {
      // Browsers only allow this after a user gesture; it may fail silently.
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  // Unlock audio on the first real user interaction (click / keypress).
  function unlock() {
    const c = ensureContext();
    if (c && c.state === "running") unlocked = true;
  }
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });

  /* --- voices ----------------------------------------------------------- */
  function tone(opts) {
    if (muted) {
      stats.skipped++;
      return false;
    }
    const c = ensureContext();
    if (!c || c.state !== "running") {
      stats.skipped++;
      return false;
    }

    const now = c.currentTime;
    const freq = opts.freq;
    const dur = opts.dur;
    const peak = opts.peak;

    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(peak, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 3200;
    filter.Q.value = 0.4;

    env.connect(filter);
    filter.connect(master);

    const o1 = c.createOscillator();
    o1.type = opts.type || "triangle";
    o1.frequency.setValueAtTime(freq, now);
    if (opts.glide) {
      o1.frequency.exponentialRampToValueAtTime(freq * opts.glide, now + dur);
    }
    o1.connect(env);

    // Shimmer: quiet octave-up sine for a softer, bell-like edge.
    const shimmer = c.createGain();
    shimmer.gain.value = 0.28;
    shimmer.connect(env);
    const o2 = c.createOscillator();
    o2.type = "sine";
    o2.frequency.setValueAtTime(freq * 2, now);
    o2.connect(shimmer);

    o1.start(now);
    o2.start(now);
    o1.stop(now + dur + 0.02);
    o2.stop(now + dur + 0.02);

    stats.plays++;
    return true;
  }

  /* --- public ------------------------------------------------------------ */
  function blip(index) {
    const i = (Number(index) || 0) % SCALE.length;
    return tone({ freq: SCALE[i], dur: 0.17, peak: 0.5, type: "triangle" });
  }

  function click() {
    return tone({
      freq: 392,
      dur: 0.11,
      peak: 0.42,
      type: "square",
      glide: 0.75
    });
  }

  function setMuted(value) {
    muted = !!value;
    try {
      window.localStorage.setItem(STORAGE_KEY, muted ? "1" : "0");
    } catch (e) {
      /* private mode — ignore */
    }
    return muted;
  }

  function toggleMute() {
    return setMuted(!muted);
  }

  return {
    blip: blip,
    click: click,
    setMuted: setMuted,
    toggleMute: toggleMute,
    get muted() {
      return muted;
    },
    get unlocked() {
      return unlocked;
    },
    stats: stats,
    _ensureContext: ensureContext
  };
})();
