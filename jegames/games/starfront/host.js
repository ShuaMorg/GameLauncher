// Starfront: the computer-controlled side of the battle. One player's device (the host) runs
// this for everyone: enemy craft, towers, planet guns, missiles, waves and planet damage.
// Pure game logic with no screen or database, so whole battles can be tested on their own.
import {
  add, sub, scale, dot, cross, len, dist, norm, turnTowards, segmentHits, leadPoint,
  STAR, PLANETS, GATE, SHIPS, ENEMIES, TOWERS, PLANET_GUN, REINFORCEMENTS, WAVES, BREAK_MS, FIRST_BREAK_MS,
  WAVE_MAX_MS, ENEMY_BOLT_SPEED, ENEMY_BOLT_LIFE, TOWER_BOLT_SPEED, TORPEDO_SPEED, MISSILE,
  TOWER_REWARD, PLANET_REWARD, planetPos, planetVel, waveRoster, waveToughness
} from "./world.js";

export const KIND_CODES = ["fighter", "bomber"];

const rnd = (a, b) => a + Math.random() * (b - a);
const R = v => Math.round(v);
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const str = v => (typeof v === "string" ? v.slice(0, 40) : "");
function randomUnit() {
  const z = rnd(-1, 1), a = rnd(0, Math.PI * 2), r = Math.sqrt(1 - z * z);
  return [r * Math.cos(a), z, r * Math.sin(a)];
}
// The database can hand arrays back as objects with "0", "1"... keys
export function list(v) {
  if (Array.isArray(v)) return v;
  if (!v || typeof v !== "object") return [];
  return Object.keys(v).sort((a, b) => a - b).map(k => v[k]);
}
const vec = v => { const a = list(v); return [num(a[0]), num(a[1]), num(a[2])]; };

export const towerPos = (tw, t) => add(planetPos(tw.pl, t), tw.off);

export function newSim(t0, tag) {
  return {
    t0,                                   // when the battle started (server ms): planets move from here
    tag: tag || Math.random().toString(36).slice(2, 6),
    seq: 0,
    wave: 0, phase: "wait", phaseEnds: 0, waveStarted: 0, queue: [], nextSpawn: 0,
    planets: PLANETS.map(p => p.hp),
    gunCool: PLANETS.map(() => rnd(0, 1)),
    towers: new Map(),
    enemies: new Map(),
    bolts: [],
    missiles: [],
    booms: [],
    credit: new Map(),                    // player id -> { cr, k } still to be paid out
    events: [],
    over: null,
    dirtyPlanets: false,
    dirtyTowers: new Set()
  };
}

const nextId = sim => sim.tag + (sim.seq++).toString(36);

export function award(sim, to, cr, k = 0) {
  if (!to) return;
  const a = sim.credit.get(to) || { cr: 0, k: 0 };
  a.cr += cr;
  a.k += k;
  sim.credit.set(to, a);
}

/* ---------- Spawning ---------- */

export function spawnEnemy(sim, kind, now, { w = 0, o = "", p = null } = {}) {
  const dir = norm(scale(GATE.pos, -1));
  const pos = p || add(add(GATE.pos, scale(randomUnit(), GATE.radius * 0.6)), scale(dir, 60));
  const fwd = norm(add(dir, scale(randomUnit(), 0.15)));
  const hp = Math.round(ENEMIES[kind].hp * waveToughness(Math.max(1, sim.wave)));
  const e = {
    id: nextId(sim), kind, p: pos, fwd, v: scale(fwd, ENEMIES[kind].speed), hp, w, o,
    tgt: null, retarget: 0, mode: "attack", modeT: 0, breakDir: null, cool: rnd(0.5, 1.5)
  };
  sim.enemies.set(e.id, e);
  return e;
}

export function summon(sim, kind, owner, now) {
  const r = REINFORCEMENTS[kind];
  if (!r) return [];
  return r.spawn.map(k => spawnEnemy(sim, k, now, { w: 0, o: owner }));
}

function fireBolt(sim, now, p, dir, speed, life, team, d, o, bomb = false) {
  sim.bolts.push({ id: nextId(sim), p0: p, v: scale(dir, speed), t: now, life, team, d, o: o || "", bomb, last: now });
}

function launchMissile(sim, now, p, tgt, d, o) {
  sim.missiles.push({ id: nextId(sim), p, v: scale(norm(sub(tgt.p, p)), 220), tk: tgt.k, ti: tgt.id, t: now, team: "def", d, o: o || "" });
}

/* ---------- Damage ---------- */

function damageEnemy(sim, e, d, by, now) {
  if (!e) return;
  e.hp -= d;
  if (e.hp <= 0) {
    sim.enemies.delete(e.id);
    sim.booms.push([R(e.p[0]), R(e.p[1]), R(e.p[2]), ENEMIES[e.kind].radius, R(now)]);
    award(sim, by, ENEMIES[e.kind].bounty, 1);
  }
}

function damageTower(sim, tw, d, by, now, t) {
  tw.hp -= d;
  sim.dirtyTowers.add(tw.id);
  if (tw.hp > 0) return;
  sim.towers.delete(tw.id);
  const p = towerPos(tw, t);
  sim.booms.push([R(p[0]), R(p[1]), R(p[2]), 60, R(now)]);
  award(sim, by, Math.round(TOWERS[tw.k].cost * TOWER_REWARD), 1);
  sim.events.push({ type: "towerGone", id: tw.id });
  sim.events.push({ type: "feed", text: `${tw.n ? tw.n + "'s " : ""}${TOWERS[tw.k].name.toLowerCase()} was destroyed`, team: "att" });
}

function damagePlanet(sim, i, d, by, now) {
  if (sim.planets[i] <= 0) return;
  const dealt = Math.min(d, sim.planets[i]);
  sim.planets[i] -= dealt;
  sim.dirtyPlanets = true;
  award(sim, by, dealt * PLANET_REWARD, 0);
  if (sim.planets[i] <= 0) {
    sim.planets[i] = 0;
    sim.events.push({ type: "feed", text: `${PLANETS[i].name} has fallen`, team: "att" });
  }
}

// A player's shot landed (players check their own shots and report them)
export function applyHit(sim, h, now) {
  if (!h || typeof h !== "object") return;
  const t = (now - sim.t0) / 1000, d = Math.max(0, Math.min(500, num(h.d))), by = str(h.by);
  if (h.k === "e") damageEnemy(sim, sim.enemies.get(String(h.i)), d, by, now);
  else if (h.k === "t") { const tw = sim.towers.get(String(h.i)); if (tw) damageTower(sim, tw, d, by, now, t); }
  else if (h.k === "p") { const i = h.i | 0; if (i >= 0 && i < PLANETS.length) damagePlanet(sim, i, d, by, now); }
  else if (h.k === "m") sim.missiles = sim.missiles.filter(m => m.id !== String(h.i)); // a missile hit someone
}

/* ---------- Targets ---------- */

function nearestPlanet(sim, p, t) {
  let best = null, bd = Infinity;
  sim.planets.forEach((hp, i) => {
    if (hp <= 0) return;
    const d = dist(planetPos(i, t), p) - PLANETS[i].radius;
    if (d < bd) { bd = d; best = { k: "p", id: i }; }
  });
  return best;
}

function targetInfo(sim, tgt, t, ships) {
  if (!tgt) return null;
  if (tgt.k === "s") {
    const s = ships.find(s => s.id === tgt.id);
    return s && s.alive && s.team === "def" && !s.safe ? { p: s.p, v: s.v, r: SHIPS.def.radius } : null;
  }
  if (tgt.k === "t") {
    const tw = sim.towers.get(tgt.id);
    return tw ? { p: towerPos(tw, t), v: planetVel(tw.pl, t), r: TOWERS[tw.k].radius } : null;
  }
  if (tgt.k === "p") return sim.planets[tgt.id] > 0 ? { p: planetPos(tgt.id, t), v: planetVel(tgt.id, t), r: PLANETS[tgt.id].radius } : null;
  return null;
}

// Fighters go for the nearest defender ship or tower, and strafe a planet if there are none
function pickFighterTarget(sim, e, t, ships) {
  let best = null, bd = Infinity;
  for (const s of ships) {
    if (!s.alive || s.team !== "def" || s.safe) continue;
    const d = dist(s.p, e.p);
    if (d < 4000 && d < bd) { bd = d; best = { k: "s", id: s.id }; }
  }
  for (const tw of sim.towers.values()) {
    const d = dist(towerPos(tw, t), e.p) * 1.15;
    if (d < 3500 && d < bd) { bd = d; best = { k: "t", id: tw.id }; }
  }
  return best || nearestPlanet(sim, e.p, t);
}

// What towers and planet guns shoot at: enemy craft and attacking players
function nearestHostile(sim, pos, range, ships) {
  let best = null, bd = range;
  for (const e of sim.enemies.values()) {
    const d = dist(e.p, pos);
    if (d < bd) { bd = d; best = { k: "e", id: e.id, p: e.p, v: e.v }; }
  }
  for (const s of ships) {
    if (!s.alive || s.team !== "att" || s.safe) continue;
    const d = dist(s.p, pos);
    if (d < bd) { bd = d; best = { k: "s", id: s.id, p: s.p, v: s.v }; }
  }
  return best;
}

// Steer around the star and planets rather than into them
function avoid(p, want, t) {
  let w = norm(want);
  const check = (c, r) => {
    const away = sub(p, c), d = len(away), edge = r + 120;
    if (d < edge + 200) w = norm(add(w, scale(away, (((edge + 200 - d) / 200) * 2.5) / (d || 1))));
  };
  check([0, 0, 0], STAR.radius);
  for (let i = 0; i < PLANETS.length; i++) check(planetPos(i, t), PLANETS[i].radius);
  return w;
}

/* ---------- Enemy craft ---------- */

function stepFighter(sim, e, dt, now, t, ships) {
  const st = ENEMIES.fighter;
  e.retarget -= dt;
  let info = targetInfo(sim, e.tgt, t, ships);
  if (!info || e.retarget <= 0) {
    e.tgt = pickFighterTarget(sim, e, t, ships);
    e.retarget = rnd(1.2, 2.2);
    info = targetInfo(sim, e.tgt, t, ships);
  }
  let want = e.fwd, aim = null, d = Infinity;
  if (info) {
    if (e.tgt.k === "p") { aim = add(info.p, scale(norm(sub(e.p, info.p)), info.r)); d = dist(e.p, aim); }
    else { aim = leadPoint(e.p, info.p, info.v, ENEMY_BOLT_SPEED); d = dist(e.p, info.p); }
    if (e.mode === "break") {
      want = e.breakDir;
      e.modeT -= dt;
      if (e.modeT <= 0) e.mode = "attack";
    } else {
      want = sub(aim, e.p);
      const close = e.tgt.k === "p" ? 260 : e.tgt.k === "t" ? 240 : 180;
      if (d < close) {
        // Too close: peel away, then come round for another pass
        e.mode = "break";
        e.modeT = rnd(1.3, 2.4);
        e.breakDir = norm(add(norm(sub(e.p, info.p)), scale(randomUnit(), 0.9)));
      }
    }
  }
  want = avoid(e.p, want, t);
  e.fwd = turnTowards(e.fwd, want, st.turn * dt);
  e.v = scale(e.fwd, st.speed * (e.mode === "attack" && d < 700 ? 0.85 : 1));
  e.p = add(e.p, scale(e.v, dt));

  e.cool -= dt;
  if (aim && e.mode === "attack" && e.cool <= 0 && d < st.range) {
    const dir = norm(sub(aim, e.p));
    if (dot(dir, e.fwd) > 0.985) {
      fireBolt(sim, now, add(e.p, scale(e.fwd, 14)), norm(add(dir, scale(randomUnit(), 0.015))), ENEMY_BOLT_SPEED, ENEMY_BOLT_LIFE, "att", st.damage, e.o);
      e.cool = (1 / st.fireRate) * rnd(0.7, 1.3);
    }
  }
}

function stepBomber(sim, e, dt, now, t) {
  const st = ENEMIES.bomber;
  e.retarget -= dt;
  if (!e.tgt || sim.planets[e.tgt.id] <= 0 || e.retarget <= 0) { e.tgt = nearestPlanet(sim, e.p, t); e.retarget = rnd(3, 5); }
  let want = e.fwd, d = Infinity, pc = null, Rp = 0;
  if (e.tgt) {
    pc = planetPos(e.tgt.id, t);
    Rp = PLANETS[e.tgt.id].radius;
    const off = sub(e.p, pc);
    d = len(off);
    const radial = scale(off, 1 / (d || 1)), standoff = Rp + 420;
    if (d > standoff + 200) want = sub(pc, e.p);
    else {
      // Circle the planet at a steady distance while bombing it
      let tan = cross(radial, [0, 1, 0]);
      if (len(tan) < 0.1) tan = cross(radial, [1, 0, 0]);
      want = add(norm(tan), scale(radial, (standoff - d) / 150));
    }
  }
  want = avoid(e.p, want, t);
  e.fwd = turnTowards(e.fwd, want, st.turn * dt);
  e.v = scale(e.fwd, st.speed);
  e.p = add(e.p, scale(e.v, dt));

  e.cool -= dt;
  if (pc && d < Rp + st.range + 100 && e.cool <= 0) {
    const dir = norm(sub(add(pc, scale(randomUnit(), Rp * 0.5)), e.p));
    fireBolt(sim, now, add(e.p, scale(dir, 20)), dir, TORPEDO_SPEED, (d - Rp) / TORPEDO_SPEED + 0.8, "att", st.bombDamage, e.o, true);
    e.cool = (1 / st.bombRate) * rnd(0.85, 1.15);
  }
}

/* ---------- Towers, planet guns and missiles ---------- */

function stepTowers(sim, dt, now, t, ships) {
  for (const tw of sim.towers.values()) {
    const st = TOWERS[tw.k];
    tw.cool -= dt;
    if (tw.cool > 0) continue;
    const pos = towerPos(tw, t);
    if (tw.k === "repair") {
      tw.cool = 1;
      const max = PLANETS[tw.pl].hp;
      if (sim.planets[tw.pl] > 0 && sim.planets[tw.pl] < max) {
        sim.planets[tw.pl] = Math.min(max, sim.planets[tw.pl] + st.planetHeal);
        sim.dirtyPlanets = true;
      }
      for (const o of sim.towers.values()) {
        if (o === tw || o.hp >= TOWERS[o.k].hp || dist(towerPos(o, t), pos) > st.range) continue;
        o.hp = Math.min(TOWERS[o.k].hp, o.hp + st.heal);
        sim.dirtyTowers.add(o.id);
      }
      continue;
    }
    const tgt = nearestHostile(sim, pos, st.range, ships);
    if (!tgt) { tw.cool = 0.25; continue; }
    const dir = norm(sub(tgt.p, pos));
    if (tw.k === "laser") {
      const aim = norm(sub(leadPoint(pos, tgt.p, tgt.v, TOWER_BOLT_SPEED), pos));
      fireBolt(sim, now, add(pos, scale(aim, st.radius + 6)), norm(add(aim, scale(randomUnit(), 0.012))), TOWER_BOLT_SPEED, st.range / TOWER_BOLT_SPEED + 0.25, "def", st.damage, tw.own);
    } else {
      launchMissile(sim, now, add(pos, scale(dir, st.radius + 10)), tgt, st.damage, tw.own);
    }
    tw.cool = (1 / st.rate) * rnd(0.9, 1.1);
  }
}

function stepPlanetGuns(sim, dt, now, t, ships) {
  for (let i = 0; i < PLANETS.length; i++) {
    if (sim.planets[i] <= 0) continue;
    sim.gunCool[i] -= dt;
    if (sim.gunCool[i] > 0) continue;
    const pc = planetPos(i, t), Rp = PLANETS[i].radius;
    const tgt = nearestHostile(sim, pc, Rp + PLANET_GUN.range, ships);
    if (!tgt) { sim.gunCool[i] = 0.3; continue; }
    const from = add(pc, scale(norm(sub(tgt.p, pc)), Rp + 12));
    const aim = norm(sub(leadPoint(from, tgt.p, tgt.v, TOWER_BOLT_SPEED), from));
    fireBolt(sim, now, from, norm(add(aim, scale(randomUnit(), 0.02))), TOWER_BOLT_SPEED, (PLANET_GUN.range + 200) / TOWER_BOLT_SPEED, "def", PLANET_GUN.damage, "");
    sim.gunCool[i] = (1 / PLANET_GUN.rate) * rnd(0.85, 1.15);
  }
}

function stepMissiles(sim, dt, now, ships) {
  const keep = [];
  for (const m of sim.missiles) {
    if ((now - m.t) / 1000 > MISSILE.life) continue;
    let tp = null, tr = 20;
    if (m.tk === "e") {
      let e = sim.enemies.get(m.ti);
      if (!e) {
        // Target gone: pick up the nearest other raider
        let bd = 1800;
        for (const o of sim.enemies.values()) { const d = dist(o.p, m.p); if (d < bd) { bd = d; e = o; } }
        if (e) m.ti = e.id;
      }
      if (e) { tp = e.p; tr = ENEMIES[e.kind].radius; }
    } else {
      const s = ships.find(s => s.id === m.ti && s.alive);
      if (s) tp = s.p;
    }
    let dir = norm(m.v);
    if (tp) dir = turnTowards(dir, sub(tp, m.p), MISSILE.turn * dt);
    m.v = scale(dir, Math.min(MISSILE.speed, len(m.v) + 400 * dt));
    m.p = add(m.p, scale(m.v, dt));
    if (m.tk === "e" && tp && dist(m.p, tp) < tr + MISSILE.fuse) {
      damageEnemy(sim, sim.enemies.get(m.ti), m.d, m.o, now);
      sim.booms.push([R(m.p[0]), R(m.p[1]), R(m.p[2]), 14, R(now)]);
      continue;
    }
    keep.push(m);
  }
  sim.missiles = keep;
}

// Fire from the computer's side: AI shots hit towers and planets, tower and planet shots hit
// enemy craft. Shots at players are checked by the players themselves.
const boltAt = (b, time) => add(b.p0, scale(b.v, (time - b.t) / 1000));
function stepBolts(sim, now, t) {
  const keep = [];
  for (const b of sim.bolts) {
    // Check each shot's path since the last step, right up to the end of its range
    const end = b.t + b.life * 1000, to = Math.min(now, end);
    if (to <= b.last) { if (to < end) keep.push(b); continue; } // fired this step: nothing to check yet
    const a = boltAt(b, b.last), c = boltAt(b, to);
    b.last = to;
    let hit = segmentHits(a, c, [0, 0, 0], STAR.radius);
    if (!hit && b.team === "att") {
      if (!b.bomb) {
        for (const tw of sim.towers.values()) {
          if (segmentHits(a, c, towerPos(tw, t), TOWERS[tw.k].radius)) { damageTower(sim, tw, b.d, b.o, now, t); hit = true; break; }
        }
      }
      if (!hit) {
        for (let i = 0; i < PLANETS.length; i++) {
          if (segmentHits(a, c, planetPos(i, t), PLANETS[i].radius)) { damagePlanet(sim, i, b.d, b.o, now); hit = true; break; }
        }
      }
    } else if (!hit) {
      for (const e of sim.enemies.values()) {
        if (segmentHits(a, c, e.p, ENEMIES[e.kind].radius * 1.2)) { damageEnemy(sim, e, b.d, b.o, now); hit = true; break; }
      }
    }
    if (!hit && to < end) keep.push(b);
  }
  sim.bolts = keep;
}

/* ---------- Waves ---------- */

function finish(sim, winner, reason, now) {
  if (sim.over) return;
  sim.over = { w: winner, r: reason, wave: sim.wave, t: R(now) };
  sim.events.push({ type: "over" });
}

function stepWaves(sim, now, hasPlayers) {
  if (sim.phase === "wait") {
    // The clock starts once somebody has picked a side
    if (hasPlayers) { sim.phase = "break"; sim.phaseEnds = now + FIRST_BREAK_MS; }
    return;
  }
  if (sim.phase === "break") {
    if (now < sim.phaseEnds) return;
    sim.wave += 1;
    sim.phase = "wave";
    sim.queue = waveRoster(sim.wave);
    sim.nextSpawn = now;
    sim.waveStarted = now;
    sim.events.push({ type: "feed", text: `Wave ${sim.wave} is coming through the gate`, team: "att" });
    return;
  }
  if (sim.queue.length && now >= sim.nextSpawn) {
    // They come through the gate in pairs
    for (let i = 0; i < 2 && sim.queue.length; i++) spawnEnemy(sim, sim.queue.shift(), now, { w: sim.wave });
    sim.nextSpawn = now + 1500;
  }
  if (sim.queue.length) return;
  let left = 0;
  for (const e of sim.enemies.values()) if (e.w === sim.wave) left++;
  const timedOut = sim.wave < WAVES && now - sim.waveStarted > WAVE_MAX_MS;
  if (left && !timedOut) return;
  if (sim.wave >= WAVES) return finish(sim, "def", "waves", now);
  sim.phase = "break";
  sim.phaseEnds = now + BREAK_MS;
  if (!left) {
    sim.events.push({ type: "waveBeaten", wave: sim.wave });
    sim.events.push({ type: "feed", text: `Wave ${sim.wave} beaten`, team: "def" });
  }
}

export function wavesLeft(sim) {
  let left = sim.queue.length;
  for (const e of sim.enemies.values()) if (e.w === sim.wave) left++;
  return left;
}

/* ---------- One step of the whole battle ---------- */

// ships: every player's ship as the host sees it: [{ id, team, p, v, alive, safe }]
export function step(sim, now, dt, ships = [], hasPlayers = true) {
  if (sim.over) return;
  const t = (now - sim.t0) / 1000;
  stepWaves(sim, now, hasPlayers);
  for (const e of sim.enemies.values()) {
    if (e.kind === "bomber") stepBomber(sim, e, dt, now, t);
    else stepFighter(sim, e, dt, now, t, ships);
  }
  stepTowers(sim, dt, now, t, ships);
  stepPlanetGuns(sim, dt, now, t, ships);
  stepMissiles(sim, dt, now, ships);
  stepBolts(sim, now, t);
  if (sim.booms.length) sim.booms = sim.booms.filter(b => now - b[4] < 1500);
  if (sim.planets.every(hp => hp <= 0)) finish(sim, "att", "planets", now);
}

/* ---------- Snapshots: what the host shares about the battle ---------- */

export function encodeSnap(sim, now) {
  return {
    t: R(now),
    e: [...sim.enemies.values()].map(e => [e.id, KIND_CODES.indexOf(e.kind), R(e.p[0]), R(e.p[1]), R(e.p[2]), R(e.v[0]), R(e.v[1]), R(e.v[2]), Math.ceil(e.hp), e.w, e.o || 0]),
    // Shots only need sharing once: everyone works out where they go from where and when they started
    b: sim.bolts.filter(b => now - b.t < 700).map(b => [b.id, R(b.p0[0]), R(b.p0[1]), R(b.p0[2]), R(b.v[0]), R(b.v[1]), R(b.v[2]), R(b.t), b.team === "def" ? 1 : 0, b.d, b.bomb ? 1 : 0, b.o || 0, R(b.life * 1000)]),
    m: sim.missiles.map(m => [m.id, R(m.p[0]), R(m.p[1]), R(m.p[2]), R(m.v[0]), R(m.v[1]), R(m.v[2]), m.d, m.o || 0, m.tk === "s" ? m.ti : 0, R(m.t)]),
    x: sim.booms.map(b => b.slice())
  };
}

export function decodeSnap(v) {
  if (!v || typeof v !== "object") return null;
  const enemies = [], bolts = [], missiles = [], booms = [];
  for (const raw of list(v.e)) {
    const a = list(raw), kind = KIND_CODES[a[1] | 0];
    if (!kind || typeof a[0] !== "string") continue;
    enemies.push({ id: a[0], kind, p: [num(a[2]), num(a[3]), num(a[4])], v: [num(a[5]), num(a[6]), num(a[7])], hp: Math.max(1, num(a[8], 1)), w: a[9] | 0, o: str(a[10]) });
  }
  for (const raw of list(v.b)) {
    const a = list(raw);
    if (typeof a[0] !== "string") continue;
    bolts.push({ id: a[0], p0: [num(a[1]), num(a[2]), num(a[3])], v: [num(a[4]), num(a[5]), num(a[6])], t: num(a[7]), team: a[8] ? "def" : "att", d: Math.min(100, num(a[9])), bomb: !!a[10], o: str(a[11]), life: Math.min(5, num(a[12], 1000) / 1000) });
  }
  for (const raw of list(v.m)) {
    const a = list(raw);
    if (typeof a[0] !== "string") continue;
    missiles.push({ id: a[0], p: [num(a[1]), num(a[2]), num(a[3])], v: [num(a[4]), num(a[5]), num(a[6])], d: Math.min(200, num(a[7])), o: str(a[8]), ship: str(a[9]), t: num(a[10]), team: "def" });
  }
  for (const raw of list(v.x)) {
    const a = list(raw);
    booms.push([num(a[0]), num(a[1]), num(a[2]), Math.min(200, num(a[3], 20)), num(a[4])]);
  }
  return { t: num(v.t), enemies, bolts, missiles, booms };
}

// A new host picks up exactly where the last one left off
export function loadSnap(sim, v, now) {
  const s = decodeSnap(v);
  if (!s) return;
  const dt = Math.min(2, Math.max(0, (now - s.t) / 1000));
  sim.enemies.clear();
  for (const e of s.enemies) {
    const fwd = len(e.v) > 1 ? norm(e.v) : norm(scale(GATE.pos, -1));
    sim.enemies.set(e.id, { ...e, p: add(e.p, scale(e.v, dt)), fwd, tgt: null, retarget: 0, mode: "attack", modeT: 0, breakDir: null, cool: rnd(0.3, 1.2) });
  }
  sim.bolts = s.bolts.filter(b => (now - b.t) / 1000 < b.life).map(b => ({ ...b, last: now }));
  sim.missiles = s.missiles.map(m => ({ id: m.id, p: add(m.p, scale(m.v, dt)), v: m.v, tk: m.ship ? "s" : "e", ti: m.ship, t: m.t, team: "def", d: m.d, o: m.o }));
}

/* ---------- Towers in the database ---------- */

export function decodeTower(id, raw) {
  if (!raw || typeof raw !== "object" || !TOWERS[raw.k]) return null;
  const pl = raw.pl | 0;
  if (pl < 0 || pl >= PLANETS.length) return null;
  const max = TOWERS[raw.k].hp;
  return { id, k: raw.k, pl, off: vec(raw.o), own: str(raw.own), n: str(raw.n).slice(0, 16), hp: Math.max(0, Math.min(max, num(raw.hp, max))) };
}

// Keep the host's towers in step with the database (players build them; the host owns their health)
export function syncTowers(sim, data) {
  const seen = new Set();
  for (const [id, raw] of Object.entries(data || {})) {
    const tw = decodeTower(id, raw);
    if (!tw) continue;
    seen.add(id);
    if (!sim.towers.has(id)) sim.towers.set(id, { ...tw, cool: rnd(0, 0.5) });
  }
  for (const id of [...sim.towers.keys()]) if (!seen.has(id)) sim.towers.delete(id);
}
