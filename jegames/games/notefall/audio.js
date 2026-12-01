// Notefall's instruments, all synthesised in the browser: no audio files needed.

// Each instrument: how its notes start, how long they ring, and what they're made of
const INSTRUMENTS = {
  // A soft electric piano
  keys: { waves: [["triangle", 1, 1], ["sine", 2, 0.25]], attack: 0.006, decay: 0.9, sustain: 0.25, release: 0.35, filter: 3200, volume: 0.36 },
  // Bright and chiming, for tunes that should sparkle
  bell: { waves: [["sine", 1, 1], ["sine", 2, 0.35], ["sine", 3.01, 0.12]], attack: 0.003, decay: 0.6, sustain: 0.12, release: 0.6, filter: 6000, volume: 0.36 },
  // A piano-like note that fades away on its own
  piano: { waves: [["triangle", 1, 1], ["sine", 2, 0.3], ["sine", 3, 0.08]], attack: 0.004, decay: 1.3, sustain: 0, release: 0.3, filter: 4200, volume: 0.4, fades: true },
  // A plucked string
  pluck: { waves: [["square", 1, 0.5], ["triangle", 1, 1]], attack: 0.004, decay: 0.35, sustain: 0.1, release: 0.25, filter: 1600, volume: 0.32 },
  // A breathy flute, with a little vibrato on long notes
  flute: { waves: [["sine", 1, 1], ["triangle", 2, 0.06]], attack: 0.05, decay: 0.3, sustain: 0.8, release: 0.25, filter: 3000, volume: 0.34, vibrato: 5 },
  // Bowed strings
  strings: { waves: [["sawtooth", 1, 0.5], ["sawtooth", 1.004, 0.5]], attack: 0.07, decay: 0.4, sustain: 0.75, release: 0.4, filter: 2000, volume: 0.42, vibrato: 4 },
  // A warm bass
  bass: { waves: [["sawtooth", 1, 0.6], ["sine", 1, 0.8]], attack: 0.008, decay: 0.5, sustain: 0.55, release: 0.15, filter: 700, volume: 0.32 },
  // A cello for the low ground bass
  cello: { waves: [["sawtooth", 1, 0.8], ["sine", 1, 0.5]], attack: 0.05, decay: 0.5, sustain: 0.7, release: 0.3, filter: 900, volume: 0.3 }
};

export function createSynth(ctx) {
  const master = ctx.createGain();
  const squash = ctx.createDynamicsCompressor();
  squash.threshold.value = -14;
  squash.ratio.value = 4;
  master.gain.value = 0.85;
  master.connect(squash).connect(ctx.destination);

  // Play one note. `when` is in the audio clock; `len` is how long the note is in the song.
  function note(inst, freq, when, len, volume = 1) {
    const ins = INSTRUMENTS[inst] || INSTRUMENTS.keys;
    const t = Math.max(when, ctx.currentTime);
    const amp = ctx.createGain(), filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = ins.filter;
    const peak = Math.max(0.0002, ins.volume * volume), level = Math.max(0.0001, peak * Math.max(ins.sustain, 0.05));
    let end;
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(peak, t + ins.attack);
    if (ins.fades) {
      end = t + ins.attack + ins.decay;
      amp.gain.exponentialRampToValueAtTime(0.0001, end);
    } else {
      // Rise, settle to a steady level, hold for the length of the note, then let go
      const hold = Math.max(0.08, len * 0.92);
      const settled = t + ins.attack + Math.max(0.005, Math.min(ins.decay, hold - ins.attack));
      const letGo = Math.max(settled + 0.005, t + hold);
      end = letGo + ins.release;
      amp.gain.exponentialRampToValueAtTime(level, settled);
      amp.gain.setValueAtTime(level, letGo);
      amp.gain.exponentialRampToValueAtTime(0.0001, end);
    }
    amp.connect(filter).connect(master);
    for (const [type, mult, level] of ins.waves) {
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq * mult;
      g.gain.value = level;
      if (ins.vibrato && len > 0.5) {
        const lfo = ctx.createOscillator(), depth = ctx.createGain();
        lfo.frequency.value = ins.vibrato;
        depth.gain.setValueAtTime(0, t);
        depth.gain.linearRampToValueAtTime(freq * mult * 0.004, t + 0.35);
        lfo.connect(depth).connect(osc.frequency);
        lfo.start(t);
        lfo.stop(end + 0.05);
      }
      osc.connect(g).connect(amp);
      osc.start(t);
      osc.stop(end + 0.05);
    }
  }

  // The count-in: a short tick, higher on the first beat
  function tick(when, accent) {
    const t = Math.max(when, ctx.currentTime), osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = accent ? 1568 : 1046;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    osc.connect(g).connect(master);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  // A soft thump for a tap with no note there
  function thud() {
    const t = ctx.currentTime, osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(180, t);
    osc.frequency.exponentialRampToValueAtTime(90, t + 0.08);
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    osc.connect(g).connect(master);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  return { note, tick, thud, setVolume: v => master.gain.setTargetAtTime(v, ctx.currentTime, 0.02) };
}
