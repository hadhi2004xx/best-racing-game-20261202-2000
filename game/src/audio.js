// Procedural WebAudio: engine hum, skid noise, countdown beeps, checkpoint chime.
// No audio files. Silent until the first user gesture (browser autoplay policy).

export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineGain = null;
  let skidSrc = null;
  let skidGain = null;
  let muted = false;
  let lastFreq = 55;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 55;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 700;
      engineOsc.connect(lp);
      lp.connect(engineGain);
      engineGain.connect(ctx.destination);
      engineOsc.start();

      const len = ctx.sampleRate * 1;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      skidSrc = ctx.createBufferSource();
      skidSrc.buffer = buf;
      skidSrc.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 900;
      bp.Q.value = 1.2;
      skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      skidSrc.connect(bp);
      bp.connect(skidGain);
      skidGain.connect(ctx.destination);
      skidSrc.start();
      return true;
    } catch (err) {
      ctx = null;
      return false;
    }
  }

  function beep(freq, dur, vol, when = 0) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  return {
    // Call on any real user gesture; safe to call repeatedly.
    unlock() {
      if (ensure() && ctx.state === 'suspended') ctx.resume();
    },
    toggleMute() {
      muted = !muted;
      if (engineGain) engineGain.gain.value = 0;
      if (skidGain) skidGain.gain.value = 0;
      return muted;
    },
    get isMuted() { return muted; },
    // Continuous engine + skid, driven every frame from car state.
    drive(speed01, drifting, racing) {
      if (!ctx || muted || !racing) {
        if (engineGain) engineGain.gain.value = 0;
        if (skidGain) skidGain.gain.value = 0;
        return;
      }
      // Smooth the engine pitch toward its target so rapid speed changes do
      // not zipper the oscillator frequency audibly.
      const targetFreq = 55 + speed01 * 165;
      lastFreq += (targetFreq - lastFreq) * 0.25;
      engineOsc.frequency.value = lastFreq;
      engineGain.gain.value = 0.028 + speed01 * 0.05;
      skidGain.gain.value = drifting ? 0.05 : 0;
    },
    countdown(final) {
      if (!ensure()) return;
      beep(final ? 880 : 440, final ? 0.35 : 0.15, 0.12);
    },
    checkpoint() { beep(660, 0.09, 0.08); },
    lap() { beep(523, 0.1, 0.1); beep(784, 0.16, 0.1, 0.09); },
    crash() { beep(110, 0.25, 0.14); },
    finish() {
      beep(523, 0.12, 0.1); beep(659, 0.12, 0.1, 0.11);
      beep(784, 0.2, 0.1, 0.22); beep(1046, 0.3, 0.1, 0.34);
    },
  };
}
