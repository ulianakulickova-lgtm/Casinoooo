/* Звуки синтезируются в браузере — никаких аудиофайлов, работает офлайн. */
window.Sound = (function () {
  let ctx = null;
  let muted = false;
  try { muted = localStorage.getItem('casino-muted') === '1'; } catch (e) {}

  function ac() {
    if (!ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur, opts) {
    if (muted) return;
    const a = ac(); if (!a) return;
    const o = opts || {};
    const t0 = a.currentTime + (o.delay || 0);
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, t0 + dur);
    const vol = o.vol == null ? 0.18 : o.vol;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(a.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise(dur, opts) {
    if (muted) return;
    const a = ac(); if (!a) return;
    const o = opts || {};
    const t0 = a.currentTime + (o.delay || 0);
    const len = Math.floor(a.sampleRate * dur);
    const buf = a.createBuffer(1, len, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = a.createBufferSource();
    src.buffer = buf;
    const f = a.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = o.freq || 1800; f.Q.value = 0.8;
    const g = a.createGain(); g.gain.value = o.vol || 0.25;
    src.connect(f).connect(g).connect(a.destination);
    src.start(t0);
  }

  return {
    unlock: function () { ac(); },
    isMuted: function () { return muted; },
    toggle: function () {
      muted = !muted;
      try { localStorage.setItem('casino-muted', muted ? '1' : '0'); } catch (e) {}
      return muted;
    },
    click: function () { tone(900, 0.05, { type: 'square', vol: 0.06 }); },
    tick: function () { tone(1400, 0.03, { type: 'square', vol: 0.05 }); },
    lever: function () { noise(0.25, { freq: 600, vol: 0.35 }); tone(140, 0.25, { type: 'triangle', vol: 0.2, slide: 70 }); },
    reelStop: function () { noise(0.08, { freq: 2400, vol: 0.3 }); tone(220, 0.09, { type: 'square', vol: 0.08 }); },
    chip: function (i) { tone(2400 + (i || 0) * 120, 0.06, { type: 'triangle', vol: 0.12, delay: (i || 0) * 0.05 }); },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.22, { type: 'triangle', vol: 0.16, delay: i * 0.09 }); }); },
    lose: function () { [392, 330, 262].forEach(function (f, i) { tone(f, 0.3, { type: 'sawtooth', vol: 0.06, delay: i * 0.14 }); }); },
    jackpot: function () {
      [523, 659, 784, 1047, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.18, { type: 'square', vol: 0.08, delay: i * 0.08 }); });
      for (let i = 0; i < 10; i++) tone(2200 + Math.random() * 1200, 0.05, { type: 'triangle', vol: 0.08, delay: 0.6 + i * 0.05 });
    },
    bankrupt: function () { tone(330, 0.6, { type: 'sawtooth', vol: 0.1, slide: 80 }); },
    countdown: function () { tone(880, 0.08, { type: 'square', vol: 0.07 }); },
    buzzer: function () { tone(180, 0.45, { type: 'square', vol: 0.1 }); },
    drum: function () { for (let i = 0; i < 14; i++) noise(0.05, { freq: 300, vol: 0.2 + i * 0.02, delay: i * 0.07 }); }
  };
})();
