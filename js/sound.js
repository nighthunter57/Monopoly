/* Coog Estates — tiny synthesized sound effects (Web Audio, no files). Silent until the first user gesture. */
(function () {
  'use strict';
  let ctx = null, muted = false;
  function ac() {
    if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; ctx = new C(); }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function tone(freq, t0, dur, type, vol, slideTo) {
    const a = ac(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, a.currentTime + t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, a.currentTime + t0 + dur);
    g.gain.setValueAtTime(0.0001, a.currentTime + t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.15, a.currentTime + t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + t0 + dur);
    o.connect(g).connect(a.destination);
    o.start(a.currentTime + t0); o.stop(a.currentTime + t0 + dur + 0.02);
  }
  function noise(t0, dur, vol, freq) {
    const a = ac(); if (!a) return;
    const len = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq || 2500; g.gain.value = vol || 0.2;
    src.connect(f).connect(g).connect(a.destination);
    src.start(a.currentTime + t0);
  }
  const FX = {
    dice: () => { for (let k = 0; k < 5; k++) noise(k * 0.07, 0.04, 0.18, 3000 + k * 300); },
    clack: () => { noise(0, 0.05, 0.25, 1800); noise(0.09, 0.04, 0.15, 2200); },
    step: () => tone(140, 0, 0.06, 'triangle', 0.06),
    whoosh: () => noise(0, 0.4, 0.12, 900),
    flag: () => { tone(220, 0, 0.12, 'triangle', 0.12); noise(0.02, 0.15, 0.08, 1200); },
    thunk: () => tone(110, 0, 0.14, 'square', 0.08, 70),
    crane: () => tone(90, 0, 0.6, 'sawtooth', 0.04, 140),
    coin: () => { tone(988, 0, 0.09, 'square', 0.05); tone(1319, 0.08, 0.2, 'square', 0.05); },
    chime: () => [523, 659, 784].forEach((f, k) => tone(f, k * 0.08, 0.3, 'sine', 0.09)),
    fanfare: () => [523, 659, 784, 1047].forEach((f, k) => tone(f, k * 0.1, 0.4, 'triangle', 0.09)),
    splat: () => { noise(0, 0.22, 0.22, 700); tone(180, 0, 0.16, 'sine', 0.1, 70); },
    boing: () => tone(260, 0, 0.28, 'triangle', 0.1, 620),
    pew: () => tone(1400, 0, 0.09, 'square', 0.04, 500),
    pop: () => { tone(320, 0, 0.09, 'sine', 0.16, 880); noise(0, 0.03, 0.05, 4000); },
    sparkle: () => [1568, 2093, 2637, 3136].forEach((f, k) => tone(f, k * 0.05, 0.16, 'sine', 0.045)),
    buzz: () => tone(160, 0, 0.3, 'sawtooth', 0.06, 110),
  };
  window.CoogSound = {
    play(name) { if (muted || !FX[name]) return; try { FX[name](); } catch (e) { /* audio is optional */ } },
    setMuted(m) { muted = !!m; },
    get muted() { return muted; },
    unlock() { ac(); },
  };
})();
