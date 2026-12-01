// Tiny synthesised sound effects, so the games need no audio files.

let ac = null;

function audio() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
  }
  if (ac.state === "suspended") ac.resume();
  return ac;
}

// Browsers only allow sound after a tap or key press, so wake audio up on the first one
for (const type of ["pointerdown", "keydown"]) {
  addEventListener(type, () => { if (sound.on) audio(); }, { once: true });
}

// The shared audio clock, for games that make music (it wakes up on the first tap)
export const audioContext = () => audio();

export function tone(from, to, seconds, type = "square", volume = 0.05) {
  const a = sound.on && audio();
  if (!a) return;
  const t = a.currentTime, osc = a.createOscillator(), gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  osc.connect(gain).connect(a.destination);
  osc.start(t);
  osc.stop(t + seconds);
}

export function noise(seconds, volume = 0.08) {
  const a = sound.on && audio();
  if (!a) return;
  const length = Math.floor(a.sampleRate * seconds);
  const buffer = a.createBuffer(1, length, a.sampleRate), data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  const src = a.createBufferSource(), gain = a.createGain();
  src.buffer = buffer;
  gain.gain.value = volume;
  src.connect(gain).connect(a.destination);
  src.start();
}

const MARCH = [110, 98, 87, 82];

export const sound = {
  on: true,
  shoot: () => tone(900, 220, 0.12),
  pop: () => { noise(0.16, 0.06); tone(320, 60, 0.14, "square", 0.035); },
  hurt: () => { noise(0.4, 0.12); tone(170, 40, 0.4, "sawtooth", 0.05); },
  wave: () => { tone(440, 880, 0.14, "triangle", 0.08); setTimeout(() => tone(660, 1320, 0.2, "triangle", 0.08), 150); },
  step: n => tone(MARCH[n % 4], MARCH[n % 4] * 0.9, 0.08, "square", 0.025)
};
