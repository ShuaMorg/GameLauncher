// Tiny synthesised sound effects, so the games need no audio files.

let ac = null;

function context() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
  }
  return ac;
}

function audio() {
  const a = context();
  if (a && (a.state === "suspended" || a.state === "interrupted")) a.resume().catch(() => {});
  return a;
}

// Browsers only allow sound after a tap or key press, so wake audio up then. Keep trying on every tap
// until it's running: on phones a touch only counts once the finger lifts (not as it lands), and a
// phone call can stop it again. Older iPhones also need a moment of silence played during the tap.
let primed = false;
function wake() {
  if (!sound.on) return;
  const a = audio();
  if (!a || (a.state === "running" && primed)) return;
  try { const s = a.createBufferSource(); s.buffer = a.createBuffer(1, 1, 22050); s.connect(a.destination); s.start(); primed = true; } catch {}
}
for (const type of ["pointerdown", "pointerup", "touchend", "click", "keydown"]) addEventListener(type, wake, { capture: true, passive: true });

// The shared audio clock, for games that make music (it wakes up on the first tap)
export const audioContext = () => audio();

// A recorded sound (the Home Life and Office Life voices): fetched and decoded once, then played on
// the shared audio clock, which the first tap wakes up. (Plain <audio> elements stayed silent on
// iPhones the first time each one played, so a one-off sound, like Matt saying hi as he arrives,
// was never heard there.) play() returns something to stop it with, and to ask if it's still going,
// or null if it can't be heard yet (sound off, not loaded, or nobody's tapped yet).
export function recording(url) {
  let buffer = null, loading = null;
  const load = () => {
    const a = context();
    if (!a || loading) return;
    loading = fetch(url)
      .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`))))
      .then(data => new Promise((ok, fail) => { const p = a.decodeAudioData(data, ok, fail); if (p?.catch) p.catch(() => {}); })) // (older Safari: callbacks only)
      .then(b => { buffer = b; })
      .catch(() => { loading = null; }); // (try again next time)
  };
  load();
  return {
    play(volume = 1) {
      const a = sound.on && audio();
      if (!a || !buffer || a.state !== "running") { if (!buffer) load(); return null; }
      // Play like a video does: through the ring/silent switch, as the <audio> elements used to
      try { if (navigator.audioSession && navigator.audioSession.type !== "playback") navigator.audioSession.type = "playback"; } catch {}
      const src = a.createBufferSource(), gain = a.createGain(), until = a.currentTime + buffer.duration;
      src.buffer = buffer;
      gain.gain.value = volume;
      src.connect(gain).connect(a.destination);
      src.start();
      let stopped = false;
      return {
        stop() { if (stopped) return; stopped = true; try { src.stop(); } catch {} },
        get playing() { return !stopped && a.currentTime < until; }
      };
    }
  };
}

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
