// Starfront: the solar system, the ships, the towers, and the maths for moving around in 3D.
//
// Units are metres-ish: ships are about 25 long, planets a few hundred across, and the
// system is about 20,000 across. Time is in seconds unless a name ends in "Ms".

/* ---------- Vectors [x, y, z] ---------- */

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/* ---------- Rotations as quaternions [x, y, z, w] ---------- */
// A ship's own axes: forward is +z, up is +y, right is +x.

export const qIdentity = () => [0, 0, 0, 1];
export function qMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
  ];
}
export const qConj = q => [-q[0], -q[1], -q[2], q[3]];
export function qNorm(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; }
export function qAxis(axis, angle) { const s = Math.sin(angle / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]; }
export function qRotate(q, v) {
  // v' = q * v * q^-1, written out
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
export const forwardOf = q => qRotate(q, [0, 0, 1]);
export const upOf = q => qRotate(q, [0, 1, 0]);
export const rightOf = q => qRotate(q, [1, 0, 0]);
// A rotation that points forward along `dir`, keeping `up` roughly up
export function qLook(dir, up = [0, 1, 0]) {
  const f = norm(dir);
  let r = cross(up, f);
  if (len(r) < 1e-6) r = cross([1, 0, 0], f);
  r = norm(r);
  const u = cross(f, r);
  const m00 = r[0], m01 = u[0], m02 = f[0], m10 = r[1], m11 = u[1], m12 = f[1], m20 = r[2], m21 = u[2], m22 = f[2];
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; }
  return qNorm(q);
}
// Smoothly blend two rotations (for the chase camera)
export function qBlend(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1;
  return qNorm([a[0] + (b[0] * s - a[0]) * t, a[1] + (b[1] * s - a[1]) * t, a[2] + (b[2] * s - a[2]) * t, a[3] + (b[3] * s - a[3]) * t]);
}
// Turn a direction towards another by at most `maxAngle` radians
export function turnTowards(dir, want, maxAngle) {
  const a = norm(dir), b = norm(want);
  const c = Math.max(-1, Math.min(1, dot(a, b)));
  const angle = Math.acos(c);
  if (angle <= maxAngle || angle < 1e-5) return b;
  const t = maxAngle / angle;
  return norm(lerp(a, b, t));
}
// Does a moving point (from p0 to p1) pass within r of centre c?
export function segmentHits(p0, p1, c, r) {
  const d = sub(p1, p0), f = sub(p0, c);
  const a = dot(d, d) || 1e-9;
  const t = Math.max(0, Math.min(1, -dot(f, d) / a));
  const closest = add(p0, scale(d, t));
  return dist(closest, c) <= r;
}
// Where to aim so a shot at `speed` meets a target moving at velocity v
export function leadPoint(from, targetPos, targetVel, speed) {
  let t = dist(from, targetPos) / speed;
  for (let i = 0; i < 3; i++) t = dist(from, add(targetPos, scale(targetVel, t))) / speed;
  return add(targetPos, scale(targetVel, t));
}

/* ---------- The solar system ---------- */

export const STAR = { radius: 360, colour: "#ffd27a" };
// Each planet goes round the star on a slightly tilted circle. Cinder and Azure start on the
// side facing the enemy gate, so they're usually hit first. Verdant is home for the defenders.
export const PLANETS = [
  { name: "Verdant", orbit: 1800, radius: 170, period: 1500, phase: 0.6, tilt: 0.05, colour: "#4f9d6b", hp: 5000 },
  { name: "Ochre", orbit: 2900, radius: 220, period: 2100, phase: 2.4, tilt: -0.04, colour: "#c79a52", hp: 5000 },
  { name: "Azure", orbit: 4000, radius: 250, period: 2900, phase: 4.2, tilt: 0.03, colour: "#4f86c9", hp: 5000 },
  { name: "Cinder", orbit: 5200, radius: 150, period: 3700, phase: 5.5, tilt: -0.06, colour: "#b0503f", hp: 5000 }
];
export const GATE = { pos: [900, 500, -8200], radius: 420 };
export const HOME = 0; // defenders launch from the first planet
export const BOUNDS = 15000; // past this you're leaving the battle

export function planetPos(i, t) {
  const p = PLANETS[i], a = p.phase + (2 * Math.PI * t) / p.period;
  return [Math.cos(a) * p.orbit, Math.sin(a) * p.orbit * p.tilt, Math.sin(a) * p.orbit];
}
export function planetVel(i, t) {
  const a = planetPos(i, t), b = planetPos(i, t + 0.5);
  return scale(sub(b, a), 2);
}

/* ---------- Ships, enemies and towers ---------- */

export const TEAMS = {
  def: { name: "System Defence", short: "Defence", colour: "#6fe0ff", bolt: "#7dff9a" },
  att: { name: "Marauders", short: "Marauders", colour: "#ff8a5c", bolt: "#ff5a4a" }
};

// The ships people fly. turn = [pitch, yaw, roll] in radians per second.
export const SHIPS = {
  def: { name: "Interceptor", hull: 100, shield: 100, speed: 260, boost: 520, turn: [1.6, 1.25, 2.4], fireRate: 6, damage: 6, boltSpeed: 1700, boltLife: 0.85, radius: 16, credits: 300 },
  att: { name: "Raider", hull: 140, shield: 70, speed: 250, boost: 500, turn: [1.5, 1.15, 2.2], fireRate: 5, damage: 8, boltSpeed: 1600, boltLife: 0.9, radius: 18, credits: 250 }
};

// The computer-controlled enemy craft
export const ENEMIES = {
  fighter: { name: "Fighter", hp: 70, speed: 280, turn: 1.7, fireRate: 1.5, damage: 6, range: 1000, bounty: 40, radius: 16 },
  bomber: { name: "Bomber", hp: 180, speed: 165, turn: 0.8, bombRate: 0.9, bombDamage: 30, range: 700, bounty: 75, radius: 28 }
};

export const TOWERS = {
  laser: { name: "Laser turret", key: "1", cost: 175, hp: 450, range: 1100, rate: 2.5, damage: 9, radius: 34, desc: "Rapid fire at anything hostile nearby" },
  missile: { name: "Missile battery", key: "2", cost: 325, hp: 500, range: 2400, rate: 0.35, damage: 75, radius: 36, desc: "Long-range homing missiles" },
  repair: { name: "Repair station", key: "3", cost: 275, hp: 600, range: 1000, heal: 14, planetHeal: 20, radius: 38, desc: "Repairs its planet, towers and ships nearby" }
};
export const TOWER_REACH = 2200;    // towers must be built this close to a planet's surface, and orbit with it
export const TOWERS_PER_PLANET = 10;
// Every planet has a small gun of its own, so nobody is ever completely undefended
export const PLANET_GUN = { range: 950, rate: 0.8, damage: 8 };

export const REINFORCEMENTS = {
  fighters: { name: "3 fighters", key: "1", cost: 200, spawn: ["fighter", "fighter", "fighter"], desc: "Hunt defenders and towers" },
  bombers: { name: "2 bombers", key: "2", cost: 320, spawn: ["bomber", "bomber"], desc: "Go straight for the planets" }
};

export const WAVES = 10;
export const BREAK_MS = 15000;
export const FIRST_BREAK_MS = 20000;
export const WAVE_MAX_MS = 150000;
export const RESPAWN_MS = 5000;
export const SPAWN_SAFE_MS = 3000;
export const ENEMY_BOLT_SPEED = 1300;
export const ENEMY_BOLT_LIFE = 1.1;
export const TOWER_BOLT_SPEED = 1500;
export const TORPEDO_SPEED = 520;
export const MISSILE = { speed: 560, turn: 2.2, life: 9, fuse: 30 };

// Credits
export const PVP_BOUNTY = 150;       // shooting down a player on the other side
export const TOWER_REWARD = 0.5;     // share of a tower's cost for destroying it
export const PLANET_REWARD = 0.25;   // credits per point of damage to a planet
export const WAVE_BONUS = 100;       // each defender, when a wave is beaten
export const INCOME = { def: 5, att: 15, everyMs: 5000 };

// Each wave: more fighters and bombers, mixed together, and a little tougher than the last
export function waveRoster(n) {
  const fighters = 3 + n * 2, bombers = Math.floor(n * 1.6), list = [];
  for (let i = 0; i < fighters + bombers; i++) list.push(i % 3 === 2 && bombers > list.filter(k => k === "bomber").length ? "bomber" : "fighter");
  while (list.filter(k => k === "bomber").length < bombers) list.push("bomber");
  return list;
}
export const waveToughness = n => 1 + 0.08 * Math.max(0, n - 1);

// Where each side's ships appear: defenders just outside their home planet, facing the gate;
// attackers just in front of the gate, facing the star
export function launchPoint(team, t) {
  const jitter = () => [Math.random() * 240 - 120, Math.random() * 120 - 60, Math.random() * 240 - 120];
  if (team === "att") {
    const dir = norm(scale(GATE.pos, -1));
    return { p: add(add(GATE.pos, scale(dir, 500)), jitter()), dir };
  }
  const home = planetPos(HOME, t), out = norm(home);
  const p = add(add(home, scale(out, PLANETS[HOME].radius + 450)), jitter());
  return { p, dir: norm(sub(GATE.pos, p)) };
}

/* ---------- Shapes: points and triangles ---------- */

export const MESHES = {
  def: {
    v: [[0, 0, 15], [-12, -1, -7], [12, -1, -7], [0, 4, -8], [0, -3, -8], [0, 0, -10]],
    f: [[0, 1, 3], [0, 3, 2], [0, 2, 4], [0, 4, 1], [1, 5, 3], [3, 5, 2], [2, 5, 4], [4, 5, 1]]
  },
  att: {
    v: [[-5, 0, 15], [5, 0, 15], [-13, 0, -8], [13, 0, -8], [0, 4, -6], [0, -4, -6], [0, 0, 4]],
    f: [[0, 6, 4], [6, 1, 4], [0, 4, 2], [1, 3, 4], [2, 4, 3], [0, 5, 6], [6, 5, 1], [0, 2, 5], [1, 5, 3], [2, 3, 5]]
  },
  fighter: {
    v: [[0, 0, 11], [-10, 0, -6], [10, 0, -6], [0, 3, -5], [0, -2, -5]],
    f: [[0, 1, 3], [0, 3, 2], [0, 4, 1], [0, 2, 4], [1, 3, 2], [1, 2, 4]]
  },
  bomber: {
    v: [[-10, -5, 18], [10, -5, 18], [10, 5, 14], [-10, 5, 14], [-14, -6, -16], [14, -6, -16], [14, 6, -16], [-14, 6, -16]],
    f: [[0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6], [3, 2, 6], [3, 6, 7], [0, 4, 5], [0, 5, 1], [0, 3, 7], [0, 7, 4], [1, 5, 6], [1, 6, 2]]
  },
  laser: {
    v: [[28, 0, 0], [-28, 0, 0], [0, 28, 0], [0, -28, 0], [0, 0, 28], [0, 0, -28]],
    f: [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [0, 4, 3], [4, 1, 3], [1, 5, 3], [5, 0, 3]]
  },
  missile: {
    v: [[-26, -22, -26], [26, -22, -26], [26, -22, 26], [-26, -22, 26], [0, 40, 0]],
    f: [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 2, 1], [0, 3, 2]]
  },
  repair: (() => {
    const v = [[0, 18, 0], [0, -18, 0]];
    for (let i = 0; i < 6; i++) v.push([Math.cos(i * Math.PI / 3) * 38, 0, Math.sin(i * Math.PI / 3) * 38]);
    const f = [];
    for (let i = 0; i < 6; i++) { const a = 2 + i, b = 2 + ((i + 1) % 6); f.push([0, a, b], [1, b, a]); }
    return { v, f };
  })()
};
export const MESH_COLOURS = { def: "#7fd4ff", att: "#ff9a5c", fighter: "#e0524a", bomber: "#a8413a", laser: "#5fd3c0", missile: "#5f8fe0", repair: "#7fe07a" };
