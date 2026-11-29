// Starfront: a 3D space battle around a small solar system.
// System Defence fly interceptors, shoot down raiders and build towers that orbit the planets.
// The Marauders fly raiders alongside the computer's waves and call in reinforcements.
//
// How the multiplayer works:
// - Everyone flies their own ship and shares where it is about ten times a second.
// - One player's device (the host) runs the computer's side: enemy craft, towers, planet guns and
//   waves (host.js). It shares a snapshot of the battle five times a second, and if it leaves,
//   the next player carries on from the last snapshot.
// - You check your own shots against what you can see and report the hits: the host applies hits
//   on enemy craft, towers and planets; other players apply hits on their own ships.
// - You check the computer's shots against your own ship.
//
// Database layout, under rooms/<CODE>/games/starfront:
//   status, startedAt, result   "playing" or "over"; when the battle started; who won
//   wave, phase, phaseEnds, wq  the waves ("wait", "break" or "wave"; wq = still to come through the gate)
//   planets                     each planet's health
//   towers/<id>                 { k: kind, pl: planet, o: offset from the planet, own, n: owner's name, hp }
//   snap                        the host's snapshot: enemy craft, shots, missiles, explosions
//   players/<id>                { n, c, team, cr: credits, k: kills, d: losses }
//   ships/<id>                  each ship: where it is, which way it faces, health, recent shots
//   hits, dmg/<id>, summon      reported hits, hits on a player's ship, reinforcements called in
//   feed                        the messages everyone sees
import { child, push, set, update, remove, onValue, onChildAdded, onDisconnect, runTransaction, serverTimestamp } from "../../firebase.js";
import { safeColour, num, cleanName } from "../../util.js";
import { tone, noise } from "../../sound.js";
import {
  add, sub, scale, dot, len, dist, norm, lerp, qIdentity, qMul, qNorm, qAxis, qRotate, qLook, qBlend, forwardOf, cross,
  segmentHits, leadPoint, STAR, PLANETS, GATE, BOUNDS, TEAMS, SHIPS, ENEMIES, TOWERS, TOWER_REACH, TOWERS_PER_PLANET,
  REINFORCEMENTS, WAVES, RESPAWN_MS, SPAWN_SAFE_MS, MISSILE, PVP_BOUNTY, WAVE_BONUS, INCOME,
  planetPos, planetVel, launchPoint
} from "./world.js";
import { createRenderer } from "./render.js";
import * as H from "./host.js";

const art = s => s.trim().split("\n").map(row => row.trim());
const ICON = art(`
  .....#.....
  ....###....
  ....###....
  ...#####...
  #..#####..#
  ##.##.##.##
  ###########
  #..#...#..#`);

const TOWER_KEYS = ["laser", "missile", "repair"];
const CALL_KEYS = ["fighters", "bombers"];

export default {
  id: "starfront",
  name: "Starfront",
  blurb: "A 3D space battle. Defend a solar system with your ship and towers, or join the raiders and bring the planets down.",
  players: "Any number of players, on either side",
  lobbyWatch: ["status", "wave"],
  lobbyLine: (info, people, list) => (info.status === "playing" && info.wave ? `${list(people)}: wave ${info.wave | 0} of ${WAVES}` : `In the battle: ${list(people)}`),
  icon: ICON,
  accent: "#6fe0ff",
  newState: () => ({ ...freshBattle(), players: null, ships: null }),
  start
};

function freshBattle() {
  return {
    status: "playing", startedAt: serverTimestamp(), result: null,
    wave: 0, phase: "wait", phaseEnds: 0, waveStarted: 0, wq: null,
    planets: PLANETS.map(p => p.hp), towers: null, snap: null, hits: null, dmg: null, summon: null, feed: null
  };
}

const vec = v => { const a = H.list(v); return [num(a[0]), num(a[1]), num(a[2])]; };
const quat = v => { const a = H.list(v); const q = [num(a[0]), num(a[1]), num(a[2]), num(a[3], 1)]; return len(q.slice(0, 3)) || q[3] ? qNorm(q) : qIdentity(); };
const R = Math.round;
const clampT = s => Math.max(0, Math.min(0.6, s));
const clamp1 = v => Math.max(-1, Math.min(1, v));
const boltAt = (b, time) => add(b.p0, scale(b.v, (time - b.t) / 1000));
const pct = f => Math.max(0, Math.round(f * 100)) + "%";

const TEMPLATE = `
  <div class="sf">
    <div class="sf-stage">
      <canvas tabindex="0" aria-label="Starfront. Fly your ship and fight for the solar system."></canvas>
      <div class="sf-dock" hidden></div>
      <div class="sf-touch" aria-hidden="true">
        <div class="sf-stick" hidden><i></i></div>
        <button class="sf-tb sf-spd" type="button">SPD</button>
        <button class="sf-tb sf-view" type="button">VIEW</button>
        <button class="sf-tb sf-tgt" type="button">TGT</button>
        <button class="sf-tb sf-boost" type="button">BOOST</button>
        <button class="sf-tb sf-fire" type="button">FIRE</button>
      </div>
      <div class="sf-sheet sf-choose" hidden>
        <h2>Choose your side</h2>
        <p class="sf-sub">Enemy craft are coming through the jump gate at the edge of the system. Whose side are you on?</p>
        <div class="sf-sides">
          <button class="sf-side" data-team="def" type="button">
            <b>Defend the system</b>
            <span>Fly an interceptor, shoot down raiders and build towers that orbit the planets. You win if the planets hold out for ${WAVES} waves.</span>
            <em data-count="def"></em>
          </button>
          <button class="sf-side" data-team="att" type="button">
            <b>Join the raid</b>
            <span>Fly a raider with the enemy fleet. You can't build, but you can call in reinforcements. You win if every planet falls.</span>
            <em data-count="att"></em>
          </button>
        </div>
        <p class="sf-keys keys">Steer with the mouse or the arrow keys. W and S set your speed, A and D roll, Space or click fires, Shift boosts, T and R pick targets, V changes the view, 1 to 3 build or call in.</p>
        <p class="sf-keys touch">Drag on the left of the screen to steer. The buttons on the right fire, boost, pick targets and set your speed.</p>
      </div>
      <div class="sf-sheet sf-over" hidden>
        <h2 class="sf-win">Battle over</h2>
        <p class="sf-sub sf-why"></p>
        <table class="sf-table">
          <thead><tr><th>Pilot</th><th>Side</th><th>Kills</th><th>Losses</th></tr></thead>
          <tbody></tbody>
        </table>
        <div class="row">
          <button class="btn primary sf-again" type="button">Play again</button>
          <button class="btn sf-back" type="button">Back to lobby</button>
        </div>
      </div>
    </div>
    <p class="hint sf-help">
      <span class="keys">Mouse or arrow keys steer · W/S speed · A/D roll · Space or click fire · Shift boost · T next target · R target ahead · V view · 1-3 build or call in</span>
      <span class="touch">Drag on the left to steer. Fire, boost, target and speed are on the right.</span>
    </p>
  </div>`;

function start({ gameRef, me, serverNow, getMembers, mount, sound, exit }) {
  mount.innerHTML = TEMPLATE;
  const q = s => mount.querySelector(s);
  const stage = q(".sf-stage"), canvas = q("canvas"), dock = q(".sf-dock");
  const renderer = createRenderer(canvas);
  const touchUI = matchMedia("(pointer: coarse)").matches;
  document.activeElement?.blur?.();

  // The id that survives a refresh of this tab, so you keep your side, credits and towers
  const myId = me.token || me.id;
  const shipRef = child(gameRef, "ships/" + myId), playerRef = child(gameRef, "players/" + myId);

  /* ---------- Shared state, mirrored from the database ---------- */

  let status = null, startedAt = 0, result = null;
  let wave = 0, phase = "wait", phaseEnds = 0, waveStarted = 0, wq = [];
  let planets = PLANETS.map(p => p.hp);
  let towersRaw = {}, towers = new Map();
  let players = {};
  const ships = new Map();          // other players' ships, smoothed for drawing
  let lastSnap = null;
  const view = { enemies: new Map(), missiles: [] };  // the host's snapshot, as seen here
  const hostBolts = new Map();      // computer shots from snapshots
  const otherBolts = new Map();     // other players' shots
  const seenBooms = new Map();
  const efx = new Map();            // enemy id -> { flash, max }: hit flashes and full health
  const feed = [], feedKeys = new Map();

  /* ---------- My ship ---------- */

  const mine = {
    team: null, alive: false, p: [0, 0, 0], q: qIdentity(), v: [0, 0, 0], speed: 0, throttle: 0.6,
    boost: 1, boosting: false, hull: 0, shield: 0, lastHit: 0, respawnAt: 0, safeUntil: 0,
    nextShot: 0, gun: 0, rates: [0, 0, 0], frozen: false, cause: ""
  };
  let myBolts = [], boltSeq = 0, lastShipWrite = 0, lastIncome = 0;
  const stats = { shots: 0, hits: 0, sent: 0, taken: 0, fps: 0 }; // for tests
  const hist = [];                   // where I've been in the last two seconds, for checking incoming fire
  const consumed = new Set(), checked = new Map();
  let target = null;                 // { k: "e" | "s" | "t" | "p", id }
  let camQ = qIdentity(), chase = true;
  const particles = [], notices = [];
  let hurtAt = 0, creditFx = { amount: 0, until: 0 };

  const secs = now => (now - startedAt) / 1000;
  const say = (text, team = "") => push(child(gameRef, "feed"), { m: text, team, t: R(serverNow()) }).catch?.(() => {});
  function notice(text, colour = "#ffffff", ms = 2400) {
    notices.push({ text, colour, until: performance.now() + ms });
    if (notices.length > 3) notices.shift();
  }

  /* ---------- Listen to the database ---------- */

  const unsubs = [];
  const listen = (path, fn) => unsubs.push(onValue(child(gameRef, path), snap => fn(snap.val())));

  listen("status", v => {
    const was = status;
    status = v;
    if (was === "over" && v === "playing") restartLocal(); // someone pressed Play again
    showSheets();
  });
  listen("startedAt", v => {
    startedAt = num(v, 0);
    if (sim && sim.t0 !== startedAt) stopHosting();
  });
  listen("result", v => { result = v && typeof v === "object" ? v : null; showSheets(); });
  listen("wave", v => {
    const w = Math.max(0, v | 0);
    if (w > wave && status === "playing") { notice(`Wave ${w} of ${WAVES}`, "#ffd166", 3000); sound.wave(); }
    wave = w;
  });
  listen("phase", v => { phase = v === "break" || v === "wave" ? v : "wait"; });
  listen("phaseEnds", v => { phaseEnds = num(v); });
  listen("waveStarted", v => { waveStarted = num(v); });
  listen("wq", v => { wq = H.list(v).map(c => c | 0).filter(c => H.KIND_CODES[c]); });
  listen("planets", v => {
    const a = H.list(v), t = secs(serverNow());
    const next = PLANETS.map((p, i) => Math.max(0, Math.min(p.hp, num(a[i], p.hp))));
    next.forEach((hp, i) => {
      if (planets[i] > 0 && hp <= 0 && status === "playing") {
        // A planet has fallen: a big fiery burst all round it
        const pc = planetPos(i, t);
        for (let k = 0; k < 12; k++) boom(add(pc, scale(norm([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]), PLANETS[i].radius)), 60, false);
        notice(`${PLANETS[i].name} has fallen`, TEAMS.att.colour, 3500);
      }
    });
    planets = next;
  });
  listen("towers", v => {
    towersRaw = v && typeof v === "object" ? v : {};
    const next = new Map();
    for (const [id, raw] of Object.entries(towersRaw)) { const tw = H.decodeTower(id, raw); if (tw) next.set(id, tw); }
    towers = next;
    if (sim) H.syncTowers(sim, towersRaw);
  });
  listen("snap", v => { lastSnap = v; if (!sim) applySnap(v); });
  listen("ships", v => readShips(v && typeof v === "object" ? v : {}));
  listen("players", v => readPlayers(v && typeof v === "object" ? v : {}));

  unsubs.push(onChildAdded(child(gameRef, "feed"), snap => {
    const f = snap.val();
    if (!f || typeof f !== "object") return;
    feedKeys.set(snap.key, num(f.t));
    if (serverNow() - num(f.t) > 8000) return;
    const colour = f.team === "def" ? TEAMS.def.colour : f.team === "att" ? TEAMS.att.colour : "#ffffff";
    feed.push({ text: String(f.m || "").slice(0, 90), colour, at: performance.now() });
    if (feed.length > 5) feed.shift();
  }));

  // Hits on my ship from other players
  unsubs.push(onChildAdded(child(gameRef, "dmg/" + myId), snap => {
    const h = snap.val();
    remove(child(gameRef, `dmg/${myId}/${snap.key}`)).catch(() => {});
    if (!h || typeof h !== "object" || serverNow() - num(h.t) > 4000) return;
    takeDamage(Math.max(0, Math.min(200, num(h.d))), { by: typeof h.by === "string" ? h.by : "", what: cleanName(h.n) });
  }));

  function readShips(all) {
    const now = serverNow(), seen = new Set();
    for (const [id, raw] of Object.entries(all)) {
      if (id === myId || !raw || typeof raw !== "object") continue;
      const team = raw.tm === "att" || raw.tm === "def" ? raw.tm : null;
      if (!team) continue;
      seen.add(id);
      const p = vec(raw.p), v = vec(raw.v), t = num(raw.t, now), alive = raw.a === 1 || raw.a === true;
      let s = ships.get(id);
      if (!s) {
        s = { id, disp: add(p, scale(v, clampT((now - t) / 1000))), err: [0, 0, 0], dq: quat(raw.q), alive };
        ships.set(id, s);
      } else {
        // Keep the drawn ship where it was and ease out the difference, rather than jumping
        const predicted = add(p, scale(v, clampT((now - t) / 1000)));
        s.err = sub(s.disp, predicted);
        if (len(s.err) > 800 || (alive && !s.alive)) { s.err = [0, 0, 0]; s.disp = predicted; s.dq = quat(raw.q); }
        if (s.alive && !alive) boom(s.disp, 34, true);
      }
      Object.assign(s, {
        team, p, v, t, alive, q: quat(raw.q), hull: Math.max(0, num(raw.hu)), shield: Math.max(0, num(raw.sh)),
        name: cleanName(raw.n), colour: safeColour(raw.c), safe: !!raw.sf, boosting: !!raw.bo
      });
      for (const rawBolt of H.list(raw.b)) {
        const a = H.list(rawBolt);
        if (typeof a[0] !== "string") continue;
        const key = id + ":" + a[0];
        if (!otherBolts.has(key)) otherBolts.set(key, { id: key, p0: [num(a[1]), num(a[2]), num(a[3])], v: [num(a[4]), num(a[5]), num(a[6])], t: num(a[7]), life: SHIPS[team].boltLife, team });
      }
    }
    for (const id of [...ships.keys()]) if (!seen.has(id)) ships.delete(id);
    renderCounts();
  }

  function readPlayers(all) {
    const next = {};
    for (const [id, raw] of Object.entries(all)) {
      if (!raw || typeof raw !== "object" || (raw.team !== "def" && raw.team !== "att")) continue;
      next[id] = { team: raw.team, n: cleanName(raw.n), c: safeColour(raw.c), cr: Math.max(0, Math.floor(num(raw.cr))), k: Math.max(0, num(raw.k) | 0), d: Math.max(0, num(raw.d) | 0) };
    }
    const before = players[myId], after = next[myId];
    if (before && after && before.team === after.team && after.cr > before.cr) {
      const now = performance.now();
      creditFx = { amount: (now < creditFx.until ? creditFx.amount : 0) + after.cr - before.cr, until: now + 1800 };
    }
    players = next;
    renderDock();
    renderCounts();
    if (status === "over") renderResults();
  }

  // The host's snapshot: work out where everything is now, and ease out any jumps
  function applySnap(v) {
    const s = H.decodeSnap(v);
    if (!s) { view.enemies.clear(); view.missiles = []; return; }
    const now = serverNow(), next = new Map();
    for (const e of s.enemies) {
      const old = view.enemies.get(e.id);
      const predicted = add(e.p, scale(e.v, clampT((now - s.t) / 1000)));
      const ent = { ...e, at: s.t, disp: predicted, err: [0, 0, 0] };
      if (old) {
        const err = sub(old.disp, predicted);
        if (len(err) < 500) { ent.err = err; ent.disp = old.disp; }
      }
      next.set(e.id, ent);
    }
    view.enemies = next;
    view.missiles = s.missiles.map(m => ({ ...m, at: s.t }));
    for (const b of s.bolts) if (!hostBolts.has(b.id) && (now - b.t) / 1000 < b.life) hostBolts.set(b.id, b);
    showBooms(s.booms, now);
  }

  function showBooms(list, now) {
    for (const b of list) {
      const key = b.join(",");
      if (seenBooms.has(key)) continue;
      seenBooms.set(key, now);
      if (now - b[4] < 1500) boom([b[0], b[1], b[2]], b[3], b[3] >= 20);
    }
  }

  /* ---------- What's around: the same view for the host and everyone else ---------- */

  function enemiesNow() {
    const out = [];
    if (sim) for (const e of sim.enemies.values()) out.push({ id: e.id, kind: e.kind, p: e.p, v: e.v, hp: e.hp, w: e.w });
    else for (const e of view.enemies.values()) out.push({ id: e.id, kind: e.kind, p: e.disp, v: e.v, hp: e.hp, w: e.w });
    for (const e of out) {
      let f = efx.get(e.id);
      if (!f) { f = { flash: 0, max: Math.max(e.hp, ENEMIES[e.kind].hp) }; efx.set(e.id, f); }
      f.max = Math.max(f.max, e.hp);
      e.max = f.max;
      e.flash = f.flash > 0;
    }
    return out;
  }
  const hostBoltList = () => (sim ? sim.bolts : [...hostBolts.values()]);
  function missilesNow(now) {
    if (sim) return sim.missiles.map(m => ({ id: m.id, p: m.p, v: m.v, team: m.team, d: m.d, o: m.o }));
    return view.missiles.map(m => ({ ...m, p: add(m.p, scale(m.v, clampT((now - m.at) / 1000))) }));
  }

  /* ---------- The host: runs the computer's side for everyone ---------- */

  let sim = null, hitUnsub = null, summonUnsub = null, hostLast = 0, hostHold = 0;
  let lastSnapWrite = 0, lastPlanetWrite = 0, lastTowerWrite = 0, lastPay = 0, lastPrune = 0, wroteWaves = "";

  function isHost() {
    const m = getMembers();
    const here = Object.keys(m).filter(id => m[id] && !m[id].away);
    const pool = here.length ? here : Object.keys(m);
    pool.sort((a, b) => num(m[a].joined) - num(m[b].joined) || (a < b ? -1 : 1));
    return pool[0] === me.id;
  }

  function hostShips(now) {
    const out = [];
    if (mine.team) out.push({ id: myId, team: mine.team, p: mine.p, v: mine.v, alive: mine.alive, safe: now < mine.safeUntil });
    for (const s of ships.values()) out.push({ id: s.id, team: s.team, p: s.disp, v: s.v, alive: s.alive, safe: s.safe });
    return out;
  }

  function beginHosting(now) {
    sim = H.newSim(startedAt);
    Object.assign(sim, { wave, phase, phaseEnds, waveStarted: waveStarted || now, nextSpawn: now, planets: planets.slice() });
    sim.queue = wq.map(c => H.KIND_CODES[c]).filter(Boolean);
    H.syncTowers(sim, towersRaw);
    if (lastSnap) H.loadSnap(sim, lastSnap, now);
    hostLast = now;
    wroteWaves = waveKey();
    // Reported hits and reinforcements: act on each one, then clear it away
    hitUnsub = onChildAdded(child(gameRef, "hits"), snap => {
      const h = snap.val();
      remove(child(gameRef, "hits/" + snap.key)).catch(() => {});
      if (sim && h && serverNow() - num(h.t) < 5000) H.applyHit(sim, h, serverNow());
    });
    summonUnsub = onChildAdded(child(gameRef, "summon"), snap => {
      const v = snap.val();
      remove(child(gameRef, "summon/" + snap.key)).catch(() => {});
      if (sim && v && REINFORCEMENTS[v.k] && status === "playing") H.summon(sim, v.k, typeof v.o === "string" ? v.o : "", serverNow());
    });
  }

  function stopHosting() {
    if (!sim) return;
    payOut();
    sim = null;
    hitUnsub?.();
    summonUnsub?.();
    hitUnsub = summonUnsub = null;
    if (lastSnap) applySnap(lastSnap);
  }

  const waveKey = () => (sim ? JSON.stringify([sim.wave, sim.phase, R(sim.phaseEnds), R(sim.waveStarted), sim.queue.length]) : "");

  function payOut() {
    if (!sim) return;
    for (const [to, a] of sim.credit) {
      const cr = Math.floor(a.cr), k = a.k;
      if (cr <= 0 && k <= 0) continue;
      a.cr -= cr;
      a.k = 0;
      addTo(to, { cr, k });
    }
  }

  function hostTick() {
    const now = serverNow();
    if (status !== "playing" || !startedAt || performance.now() < hostHold || !isHost()) { stopHosting(); return; }
    if (!sim) beginHosting(now);
    const dt = Math.min(0.1, Math.max(0, (now - hostLast) / 1000));
    hostLast = now;
    const list = hostShips(now);
    H.step(sim, now, dt, list, list.length > 0);

    for (const ev of sim.events) {
      if (ev.type === "feed") say(ev.text, ev.team);
      else if (ev.type === "towerGone") remove(child(gameRef, "towers/" + ev.id)).catch(() => {});
      else if (ev.type === "waveBeaten") for (const s of list) if (s.team === "def") H.award(sim, s.id, WAVE_BONUS);
    }
    sim.events.length = 0;

    const key = waveKey();
    if (key !== wroteWaves) {
      wroteWaves = key;
      update(gameRef, { wave: sim.wave, phase: sim.phase, phaseEnds: R(sim.phaseEnds), waveStarted: R(sim.waveStarted), wq: sim.queue.length ? sim.queue.map(k => H.KIND_CODES.indexOf(k)) : null });
    }
    if (now - lastSnapWrite >= 200) { lastSnapWrite = now; set(child(gameRef, "snap"), H.encodeSnap(sim, now)); }
    if (sim.dirtyPlanets && now - lastPlanetWrite >= 500) {
      lastPlanetWrite = now;
      sim.dirtyPlanets = false;
      set(child(gameRef, "planets"), sim.planets.map(h => Math.ceil(h)));
    }
    if (sim.dirtyTowers.size && now - lastTowerWrite >= 500) {
      lastTowerWrite = now;
      const changes = {};
      for (const id of sim.dirtyTowers) { const tw = sim.towers.get(id); if (tw) changes[`towers/${id}/hp`] = Math.ceil(tw.hp); }
      sim.dirtyTowers.clear();
      if (Object.keys(changes).length) update(gameRef, changes);
    }
    if (now - lastPay >= 2000) { lastPay = now; payOut(); }
    if (now - lastPrune >= 5000) {
      lastPrune = now;
      for (const [k, t] of feedKeys) if (now - t > 15000) { feedKeys.delete(k); remove(child(gameRef, "feed/" + k)).catch(() => {}); }
    }
    if (sim.over) {
      payOut();
      if (sim.planets.some((h, i) => h !== planets[i])) set(child(gameRef, "planets"), sim.planets.map(h => Math.ceil(h)));
      update(gameRef, { status: "over", result: sim.over, snap: H.encodeSnap(sim, now) });
    }
  }
  const hostTimer = setInterval(hostTick, 50);

  // Add credits, kills or losses to a player (safe when several people do it at once)
  function addTo(id, { cr = 0, k = 0, d = 0 }) {
    if (!id) return;
    runTransaction(child(gameRef, "players/" + id), cur => (cur && typeof cur === "object"
      ? { ...cur, cr: Math.max(0, Math.floor(num(cur.cr)) + cr), k: (num(cur.k) | 0) + k, d: (num(cur.d) | 0) + d }
      : undefined)).catch(() => {});
  }

  /* ---------- Choosing a side, launching and switching ---------- */

  function chooseSide(team) {
    if (!TEAMS[team] || status !== "playing") return;
    q(".sf-choose").hidden = true;
    mine.team = team;
    runTransaction(playerRef, old => (old && typeof old === "object" && old.team === team
      ? { ...old, n: me.name, c: me.colour }
      : { n: me.name, c: me.colour, team, cr: SHIPS[team].credits, k: num(old?.k) | 0, d: num(old?.d) | 0 })).catch(() => {});
    onDisconnect(shipRef).remove();
    launch();
    say(`${me.name} joined ${TEAMS[team].name}`, team);
    renderDock();
    canvas.focus({ preventScroll: true });
  }

  function launch() {
    const now = serverNow(), st = SHIPS[mine.team], lp = launchPoint(mine.team, secs(now));
    Object.assign(mine, {
      alive: true, p: lp.p, q: qLook(lp.dir), speed: st.speed * 0.6, throttle: 0.6, boost: 1, boosting: false,
      hull: st.hull, shield: st.shield, lastHit: 0, safeUntil: now + SPAWN_SAFE_MS, nextShot: 0, rates: [0, 0, 0], cause: ""
    });
    mine.v = scale(forwardOf(mine.q), mine.speed);
    myBolts = [];
    hist.length = 0;
    camQ = mine.q.slice();
    target = null;
    lastIncome = now;
    writeShip(now, true);
  }

  function switchSide() {
    if (!mine.team) return;
    mine.team = null;
    mine.alive = false;
    onDisconnect(shipRef).cancel().catch(() => {});
    remove(shipRef).catch(() => {});
    showSheets();
  }

  function writeShip(now, force = false) {
    if (!mine.team) return;
    if (!force && now - lastShipWrite < (mine.alive ? 100 : 1000)) return;
    lastShipWrite = now;
    const recent = myBolts.filter(b => now - b.t < 450).map(b => [b.id, R(b.p0[0]), R(b.p0[1]), R(b.p0[2]), R(b.v[0]), R(b.v[1]), R(b.v[2]), R(b.t)]);
    set(shipRef, {
      p: mine.p.map(R), q: mine.q.map(x => Math.round(x * 1000) / 1000), v: mine.v.map(R),
      hu: Math.ceil(Math.max(0, mine.hull)), sh: Math.ceil(Math.max(0, mine.shield)), a: mine.alive ? 1 : 0,
      tm: mine.team, n: me.name, c: me.colour, t: R(now), sf: now < mine.safeUntil ? 1 : 0, bo: mine.boosting ? 1 : 0,
      b: recent.length ? recent : null
    }).catch(() => {});
  }

  /* ---------- Flying ---------- */

  const keys = new Set();
  const mouse = { x: 0, y: 0, on: false, down: false };
  const touch = { fire: false, boost: false, stick: null };
  const input = { pitch: 0, yaw: 0, roll: 0, fire: false, boost: false };
  let debugFire = false;

  function readInput(dt) {
    let pitch = 0, yaw = 0, roll = 0;
    if (keys.has("ArrowUp")) pitch += 1;
    if (keys.has("ArrowDown")) pitch -= 1;
    if (keys.has("ArrowLeft")) yaw -= 1;
    if (keys.has("ArrowRight")) yaw += 1;
    if (keys.has("KeyA") || keys.has("KeyQ")) roll -= 1;
    if (keys.has("KeyD") || keys.has("KeyE")) roll += 1;
    if (mouse.on) {
      // The further the pointer is from the middle, the harder you turn
      const curve = v => Math.sign(v) * Math.min(1, Math.max(0, Math.abs(v) - 0.05) / 0.55);
      yaw += curve(mouse.x);
      pitch -= curve(mouse.y);
    }
    if (touch.stick) { yaw += touch.stick.x; pitch -= touch.stick.y; }
    input.pitch = clamp1(pitch);
    input.yaw = clamp1(yaw);
    input.roll = clamp1(roll);
    if (keys.has("KeyW")) mine.throttle = Math.min(1, mine.throttle + dt * 0.7);
    if (keys.has("KeyS")) mine.throttle = Math.max(0, mine.throttle - dt * 0.7);
    input.fire = keys.has("Space") || mouse.down || touch.fire || debugFire;
    input.boost = keys.has("ShiftLeft") || keys.has("ShiftRight") || touch.boost;
  }

  function fly(dt, now) {
    const st = SHIPS[mine.team];
    if (mine.frozen) { mine.speed = 0; mine.v = [0, 0, 0]; return; }
    mine.boosting = input.boost && mine.boost > 0.02;
    mine.boost = mine.boosting ? Math.max(0, mine.boost - dt / 4) : Math.min(1, mine.boost + dt / 9);
    const want = mine.boosting ? st.boost : st.speed * mine.throttle;
    const accel = want > mine.speed ? 220 : 300;
    mine.speed += Math.sign(want - mine.speed) * Math.min(Math.abs(want - mine.speed), accel * dt);
    // Like a real fighter, you turn best at moderate speed
    const turnMul = 1.1 - 0.4 * (mine.speed / st.boost);
    const goal = [input.pitch * st.turn[0] * turnMul, input.yaw * st.turn[1] * turnMul, input.roll * st.turn[2]];
    for (let i = 0; i < 3; i++) mine.rates[i] += (goal[i] - mine.rates[i]) * Math.min(1, dt * 7);
    // Nose up is a turn about the ship's right-hand axis; right yaw about its up axis; right roll about its nose
    const step = qMul(qMul(qAxis([1, 0, 0], -mine.rates[0] * dt), qAxis([0, 1, 0], mine.rates[1] * dt)), qAxis([0, 0, 1], -mine.rates[2] * dt));
    mine.q = qNorm(qMul(mine.q, step));
    // Too far out: the autopilot gently turns you back towards the battle
    if (len(mine.p) > BOUNDS + 1500) {
      const f = forwardOf(mine.q), home = norm(scale(mine.p, -1)), axis = cross(f, home);
      if (len(axis) > 1e-4) mine.q = qNorm(qMul(qAxis(norm(axis), Math.min(0.8 * dt, Math.acos(Math.max(-1, Math.min(1, dot(f, home)))))), mine.q));
    }
    mine.v = scale(forwardOf(mine.q), mine.speed);
    mine.p = add(mine.p, scale(mine.v, dt));
    // Flying into the star or a planet is the end of your ship
    if (len(mine.p) < STAR.radius + 10) return die({ crash: "the star" });
    const t = secs(now);
    for (let i = 0; i < PLANETS.length; i++) {
      if (dist(mine.p, planetPos(i, t)) < PLANETS[i].radius + 8) return die({ crash: PLANETS[i].name });
    }
  }

  function shoot(dt, now) {
    // Fire on the clock rather than per frame, so a slow device fires just as fast
    if (!input.fire || now < mine.nextShot) return;
    const st = SHIPS[mine.team];
    mine.nextShot = Math.max(now - 100, mine.nextShot) + 1000 / st.fireRate;
    mine.gun ^= 1;
    const f = forwardOf(mine.q), right = qRotate(mine.q, [1, 0, 0]);
    const p0 = add(add(mine.p, scale(right, mine.gun ? 6 : -6)), scale(f, 14));
    const dir = norm(sub(add(mine.p, scale(f, 700)), p0)); // both guns meet at the crosshair
    myBolts.push({ id: (boltSeq++).toString(36), p0, v: add(scale(dir, st.boltSpeed), mine.v), t: now, life: st.boltLife, d: st.damage, last: now });
    stats.shots++;
    tone(mine.team === "def" ? 1400 : 900, mine.team === "def" ? 500 : 300, 0.07, "square", 0.016);
  }

  /* ---------- Hits ---------- */

  // My shots: what did they hit, as far as I can see?
  const pendingHits = new Map();
  let lastFlush = 0;
  function checkMyBolts(now) {
    if (!myBolts.length) return;
    const t = secs(now), enemies = mine.team === "def" ? enemiesNow() : [];
    const keep = [];
    for (const b of myBolts) {
      // Check each shot's path since the last frame, right up to the end of its range
      const end = b.t + b.life * 1000, to = Math.min(now, end);
      const a = boltAt(b, b.last), c = boltAt(b, to);
      b.last = to;
      const hit = boltHit(a, c, t, enemies);
      if (!hit) { if (to < end) keep.push(b); continue; }
      if (hit.k) {
        stats.hits++;
        const key = hit.k + ":" + hit.i, h = pendingHits.get(key) || { k: hit.k, i: hit.i, d: 0 };
        h.d += b.d;
        pendingHits.set(key, h);
        if (hit.k === "e") { const f = efx.get(hit.i); if (f) f.flash = 0.1; }
      }
      sparks(hit.at, hit.k ? "#ffe9a8" : "#9ab");
    }
    myBolts = keep;
  }

  function boltHit(a, c, t, enemies) {
    if (segmentHits(a, c, [0, 0, 0], STAR.radius)) return { at: c };
    if (mine.team === "def") {
      for (const e of enemies) if (segmentHits(a, c, e.p, ENEMIES[e.kind].radius * 1.3)) return { k: "e", i: e.id, at: e.p };
      for (const s of ships.values()) if (s.team === "att" && s.alive && !s.safe && segmentHits(a, c, s.disp, SHIPS.att.radius * 1.3)) return { k: "s", i: s.id, at: s.disp };
    } else {
      for (const s of ships.values()) if (s.team === "def" && s.alive && !s.safe && segmentHits(a, c, s.disp, SHIPS.def.radius * 1.3)) return { k: "s", i: s.id, at: s.disp };
      for (const tw of towers.values()) {
        const p = H.towerPos(tw, t);
        if (segmentHits(a, c, p, TOWERS[tw.k].radius * 1.2)) return { k: "t", i: tw.id, at: p };
      }
    }
    for (let i = 0; i < PLANETS.length; i++) {
      if (!segmentHits(a, c, planetPos(i, t), PLANETS[i].radius)) continue;
      return mine.team === "att" && planets[i] > 0 ? { k: "p", i, at: c } : { at: c };
    }
    return null;
  }

  function flushHits(now) {
    if (!pendingHits.size || now - lastFlush < 200) return;
    lastFlush = now;
    for (const h of pendingHits.values()) {
      const d = Math.round(h.d);
      stats.sent++;
      if (h.k === "s") push(child(gameRef, "dmg/" + h.i), { d, by: myId, n: me.name, t: R(now) }).catch?.(() => {});
      else push(child(gameRef, "hits"), { k: h.k, i: h.i, d, by: myId, t: R(now) }).catch?.(() => {});
    }
    pendingHits.clear();
  }

  // Where was I at a given moment? (shots arrive a little late, so check against where I was)
  function meAt(time) {
    const n = hist.length;
    if (!n || time >= hist[n - 1].t) return mine.p;
    if (time <= hist[0].t) return hist[0].p;
    for (let i = n - 1; i > 0; i--) {
      if (hist[i - 1].t <= time) { const a = hist[i - 1], c = hist[i]; return lerp(a.p, c.p, (time - a.t) / ((c.t - a.t) || 1)); }
    }
    return mine.p;
  }

  function boltHitsMe(b, from, to) {
    const r = SHIPS[mine.team].radius * 1.15;
    let t0 = from, me0 = meAt(from);
    const times = [];
    for (const h of hist) if (h.t > from && h.t < to) times.push(h.t);
    times.push(to);
    for (const t1 of times) {
      const me1 = meAt(t1);
      if (segmentHits(sub(boltAt(b, t0), me0), sub(boltAt(b, t1), me1), [0, 0, 0], r)) return true;
      t0 = t1;
      me0 = me1;
    }
    return false;
  }

  // The computer's shots and missiles: did any of them hit me?
  function checkIncoming(now) {
    if (now < mine.safeUntil) return;
    for (const b of hostBoltList()) {
      if (b.team === mine.team || consumed.has(b.id)) continue;
      const from = Math.max(b.t, checked.get(b.id) || 0), to = Math.min(now, b.t + b.life * 1000);
      if (to <= from) continue;
      checked.set(b.id, to);
      if (!boltHitsMe(b, from, to)) continue;
      consumed.add(b.id);
      sparks(mine.p, "#ff8a6a");
      takeDamage(b.d, { by: b.o, what: b.bomb ? "a bomber's torpedo" : b.team === "att" ? "a raider fighter" : "the planet defences" });
      if (!mine.alive) return;
    }
    for (const m of missilesNow(now)) {
      if (m.team === mine.team || consumed.has(m.id) || dist(m.p, mine.p) > MISSILE.fuse + SHIPS[mine.team].radius) continue;
      consumed.add(m.id);
      push(child(gameRef, "hits"), { k: "m", i: m.id, d: 0, by: myId, t: R(now) }).catch?.(() => {});
      boom(m.p, 14, false);
      takeDamage(m.d, { by: m.o, what: "a missile" });
      if (!mine.alive) return;
    }
  }

  function takeDamage(d, src) {
    const now = serverNow();
    if (!mine.alive || d <= 0 || now < mine.safeUntil) return;
    mine.lastHit = now;
    stats.taken += d;
    const absorbed = Math.min(mine.shield, d);
    mine.shield -= absorbed;
    mine.hull -= d - absorbed;
    hurtAt = performance.now();
    tone(170, 70, 0.14, "sawtooth", 0.035);
    if (mine.hull <= 0) die(src);
    else writeShip(now, true);
  }

  function die(src) {
    const now = serverNow();
    mine.alive = false;
    mine.hull = 0;
    mine.shield = 0;
    mine.speed = 0;
    mine.v = [0, 0, 0];
    mine.respawnAt = now + RESPAWN_MS;
    myBolts = [];
    boom(mine.p, 40, true);
    sound.hurt();
    writeShip(now, true);
    addTo(myId, { d: 1 });
    const killer = src.by && src.by !== myId && players[src.by] ? src.by : "";
    if (killer) addTo(killer, { cr: PVP_BOUNTY, k: 1 });
    const other = mine.team === "def" ? "att" : "def";
    if (src.crash) { mine.cause = `You crashed into ${src.crash}`; say(`${me.name} crashed into ${src.crash}`, other); }
    else if (killer) { mine.cause = `Shot down by ${players[killer].n}`; say(`${players[killer].n} shot down ${me.name}`, other); }
    else { mine.cause = `Shot down by ${src.what || "enemy fire"}`; say(`${me.name} was shot down by ${src.what || "enemy fire"}`, other); }
  }

  function recharge(dt, now) {
    const st = SHIPS[mine.team];
    if (now - mine.lastHit > 3000) mine.shield = Math.min(st.shield, mine.shield + 10 * dt);
    // Repair stations patch up defenders' ships nearby
    if (mine.team !== "def" || mine.hull >= st.hull) return;
    const t = secs(now);
    for (const tw of towers.values()) {
      if (tw.k === "repair" && dist(H.towerPos(tw, t), mine.p) < TOWERS.repair.range) { mine.hull = Math.min(st.hull, mine.hull + TOWERS.repair.heal * dt); break; }
    }
  }

  function income(now) {
    if (phase === "wait" || now - lastIncome < INCOME.everyMs) return;
    lastIncome = now;
    addTo(myId, { cr: INCOME[mine.team] });
  }

  /* ---------- Building towers and calling in reinforcements ---------- */

  // Where a tower would go: just ahead of you, near the closest planet that's still standing
  function buildSpot(now) {
    const t = secs(now);
    let pos = add(mine.p, scale(forwardOf(mine.q), 150)), best = -1, gap = Infinity;
    planets.forEach((hp, i) => {
      if (hp <= 0) return;
      const d = dist(pos, planetPos(i, t)) - PLANETS[i].radius;
      if (d < gap) { gap = d; best = i; }
    });
    if (best < 0) return { ok: false, why: "There are no planets left to defend" };
    if (gap > TOWER_REACH) return { ok: false, why: `Fly within ${TOWER_REACH / 1000} km of a planet to build` };
    const pc = planetPos(best, t), Rp = PLANETS[best].radius;
    if (dist(pos, pc) < Rp + 80) pos = add(pc, scale(norm(sub(pos, pc)), Rp + 80));
    let onPlanet = 0;
    for (const tw of towers.values()) {
      if (tw.pl === best) onPlanet++;
      if (dist(H.towerPos(tw, t), pos) < 90) return { ok: false, why: "Too close to another tower" };
    }
    if (onPlanet >= TOWERS_PER_PLANET) return { ok: false, why: `${PLANETS[best].name} already has ${TOWERS_PER_PLANET} towers` };
    return { ok: true, pl: best, off: sub(pos, pc), name: PLANETS[best].name };
  }

  async function build(kind) {
    const st = TOWERS[kind];
    if (!st || mine.team !== "def" || status !== "playing") return false;
    if (!mine.alive) { notice("Wait until you relaunch", "#ffb3a0"); return false; }
    const spot = buildSpot(serverNow());
    if (!spot.ok) { notice(spot.why, "#ffb3a0"); return false; }
    const paid = await runTransaction(playerRef, cur => (cur && typeof cur === "object" && num(cur.cr) >= st.cost ? { ...cur, cr: Math.floor(num(cur.cr)) - st.cost } : undefined)).catch(() => null);
    if (!paid?.committed) { notice(`A ${st.name.toLowerCase()} costs ${st.cost} credits`, "#ffb3a0"); return false; }
    await push(child(gameRef, "towers"), { k: kind, pl: spot.pl, o: spot.off.map(R), own: myId, n: me.name, hp: st.hp });
    say(`${me.name} built a ${st.name.toLowerCase()} at ${spot.name}`, "def");
    notice(`${st.name} built`, TEAMS.def.colour, 1600);
    return true;
  }

  async function callIn(kind) {
    const r = REINFORCEMENTS[kind];
    if (!r || mine.team !== "att" || status !== "playing") return false;
    const paid = await runTransaction(playerRef, cur => (cur && typeof cur === "object" && num(cur.cr) >= r.cost ? { ...cur, cr: Math.floor(num(cur.cr)) - r.cost } : undefined)).catch(() => null);
    if (!paid?.committed) { notice(`${r.name} cost ${r.cost} credits`, "#ffb3a0"); return false; }
    await push(child(gameRef, "summon"), { k: kind, o: myId, n: me.name, t: R(serverNow()) });
    say(`${me.name} called in ${r.name}`, "att");
    notice(`${r.name} are on their way through the gate`, TEAMS.att.colour, 2000);
    return true;
  }

  function useSlot(n) {
    if (mine.team === "def" && TOWER_KEYS[n - 1]) build(TOWER_KEYS[n - 1]);
    else if (mine.team === "att" && CALL_KEYS[n - 1]) callIn(CALL_KEYS[n - 1]);
  }

  /* ---------- Targets ---------- */

  function hostiles(now) {
    const out = [], t = secs(now);
    if (mine.team === "def") {
      for (const e of enemiesNow()) out.push({ k: "e", id: e.id, p: e.p, v: e.v, r: ENEMIES[e.kind].radius, name: ENEMIES[e.kind].name, hp: e.hp / e.max });
      for (const s of ships.values()) if (s.team === "att" && s.alive) out.push({ k: "s", id: s.id, p: s.disp, v: s.v, r: SHIPS.att.radius, name: s.name, hp: (s.hull + s.shield) / (SHIPS.att.hull + SHIPS.att.shield) });
    } else if (mine.team === "att") {
      for (const s of ships.values()) if (s.team === "def" && s.alive) out.push({ k: "s", id: s.id, p: s.disp, v: s.v, r: SHIPS.def.radius, name: s.name, hp: (s.hull + s.shield) / (SHIPS.def.hull + SHIPS.def.shield) });
      for (const tw of towers.values()) out.push({ k: "t", id: tw.id, p: H.towerPos(tw, t), v: planetVel(tw.pl, t), r: TOWERS[tw.k].radius, name: TOWERS[tw.k].name, hp: tw.hp / TOWERS[tw.k].hp });
      planets.forEach((hp, i) => { if (hp > 0) out.push({ k: "p", id: i, p: planetPos(i, t), v: planetVel(i, t), r: PLANETS[i].radius, name: PLANETS[i].name, hp: hp / PLANETS[i].hp }); });
    }
    return out;
  }
  const findTarget = list => (target ? list.find(c => c.k === target.k && c.id === target.id) || null : null);

  function nextTarget() {
    const list = hostiles(serverNow()).sort((a, b) => dist(a.p, mine.p) - dist(b.p, mine.p));
    if (!list.length) { target = null; return; }
    const i = target ? list.findIndex(c => c.k === target.k && c.id === target.id) : -1;
    const c = list[(i + 1) % list.length];
    target = { k: c.k, id: c.id };
  }

  function targetAhead() {
    const f = forwardOf(mine.q);
    let best = null, score = -Infinity;
    for (const c of hostiles(serverNow())) {
      const d = dist(c.p, mine.p), s = dot(norm(sub(c.p, mine.p)), f) - d / 40000;
      if (s > score) { score = s; best = c; }
    }
    target = best ? { k: best.k, id: best.id } : null;
  }

  let lastAuto = 0;
  function autoTarget(now) {
    if (!mine.alive || now - lastAuto < 500) return;
    lastAuto = now;
    const list = hostiles(now);
    if (findTarget(list)) return;
    // Pick the nearest threat, however far away (planets only if nothing else is around)
    let best = null, bd = Infinity;
    for (const c of list) { const d = dist(c.p, mine.p) * (c.k === "p" ? 3 : 1); if (d < bd) { bd = d; best = c; } }
    target = best ? { k: best.k, id: best.id } : null;
  }

  /* ---------- Effects ---------- */

  function boom(p, size, big) {
    const n = big ? 34 : 14;
    for (let i = 0; i < n; i++) {
      const dir = norm([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]);
      const life = 0.5 + Math.random() * (big ? 0.9 : 0.5);
      particles.push({ p: p.slice(), v: scale(dir, (big ? 60 : 30) + Math.random() * size * 4), life, max: life, size: 1.5 + Math.random() * size * 0.12, colour: ["#fff3c4", "#ffb347", "#ff6a3d", "#ffd27a"][i % 4] });
    }
    particles.push({ p: p.slice(), v: [0, 0, 0], life: 0.2, max: 0.2, size: size * 0.6, colour: "#fff6dd" });
    if (mine.team) {
      const d = dist(p, mine.p);
      if (d < 2500) noise(big ? 0.45 : 0.25, (big ? 0.09 : 0.05) * (1 - d / 2500));
    }
  }
  function sparks(p, colour) {
    for (let i = 0; i < 4; i++) {
      const dir = norm([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]);
      particles.push({ p: p.slice(), v: scale(dir, 40 + Math.random() * 60), life: 0.25, max: 0.25, size: 1.6, colour });
    }
  }

  /* ---------- Every frame ---------- */

  let lastTidy = 0;
  function tick(dt, now) {
    readInput(dt);
    // Ease other ships and the snapshot's craft towards where they should be
    const decay = Math.exp(-dt * 6);
    for (const s of ships.values()) {
      s.err = scale(s.err, decay);
      s.disp = add(add(s.p, scale(s.v, clampT((now - s.t) / 1000))), s.err);
      s.dq = qBlend(s.dq, s.q, Math.min(1, dt * 10));
    }
    if (!sim) for (const e of view.enemies.values()) {
      e.err = scale(e.err, decay);
      e.disp = add(add(e.p, scale(e.v, clampT((now - e.at) / 1000))), e.err);
    }
    for (const f of efx.values()) f.flash -= dt;
    if (sim) showBooms(sim.booms, now);

    if (status === "playing" && mine.team) {
      if (mine.alive) {
        fly(dt, now);
        if (mine.alive) {
          hist.push({ t: now, p: mine.p.slice() });
          while (hist.length && now - hist[0].t > 2000) hist.shift();
          shoot(dt, now);
          checkMyBolts(now);
          checkIncoming(now);
          if (mine.alive) recharge(dt, now);
        }
      } else if (now >= mine.respawnAt) launch();
      writeShip(now);
      income(now);
      autoTarget(now);
    }
    flushHits(now);

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.p = add(p.p, scale(p.v, dt));
    }

    if (now - lastTidy > 2000) {
      lastTidy = now;
      for (const [id, b] of hostBolts) if ((now - b.t) / 1000 > b.life + 0.5) hostBolts.delete(id);
      for (const [id, b] of otherBolts) if ((now - b.t) / 1000 > b.life + 0.5) otherBolts.delete(id);
      const live = new Set(hostBoltList().map(b => b.id));
      for (const m of missilesNow(now)) live.add(m.id);
      for (const id of consumed) if (!live.has(id)) consumed.delete(id);
      for (const id of checked.keys()) if (!live.has(id)) checked.delete(id);
      for (const [k, t] of seenBooms) if (now - t > 4000) seenBooms.delete(k);
      const enemyIds = new Set(enemiesNow().map(e => e.id));
      for (const id of efx.keys()) if (!enemyIds.has(id)) efx.delete(id);
    }
  }

  function draw(dt, now) {
    const rect = stage.getBoundingClientRect();
    const w = Math.max(1, rect.width), h = Math.max(1, rect.height), dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== R(w * dpr) || canvas.height !== R(h * dpr)) { canvas.width = R(w * dpr); canvas.height = R(h * dpr); }
    const t = secs(now), flying = mine.team && status === "playing";

    // Camera: behind your ship, in the cockpit, or a slow tour of the system while you choose a side
    let cam;
    if (flying) {
      if (chase) {
        camQ = qBlend(camQ, mine.q, Math.min(1, dt * 6));
        cam = { p: add(mine.p, qRotate(camQ, [0, 20, -85])), q: camQ };
      } else {
        camQ = mine.q;
        cam = { p: add(mine.p, qRotate(mine.q, [0, 3, 6])), q: mine.q };
      }
    } else {
      const a = performance.now() / 30000, p = [Math.cos(a) * 9500, 3800, Math.sin(a) * 9500];
      cam = { p, q: qLook(scale(p, -1)) };
    }

    const planetList = PLANETS.map((pl, i) => ({ p: planetPos(i, t), r: pl.radius, colour: pl.colour, alive: planets[i] > 0, name: pl.name, hp: planets[i] / pl.hp }));
    const meshes = [];
    const enemies = enemiesNow();
    if (flying && mine.alive && chase && !(now < mine.safeUntil && Math.floor(now / 150) % 2)) {
      meshes.push({ kind: mine.team, p: mine.p, q: mine.q, r: SHIPS[mine.team].radius, colour: me.colour, engine: 0.6 + mine.speed / SHIPS[mine.team].boost });
    }
    for (const s of ships.values()) {
      if (s.alive && !(s.safe && Math.floor(now / 150) % 2)) meshes.push({ kind: s.team, p: s.disp, q: s.dq, r: SHIPS[s.team].radius, colour: s.colour, engine: s.boosting ? 1.4 : 0.8 });
    }
    for (const e of enemies) meshes.push({ kind: e.kind, p: e.p, q: qLook(len(e.v) > 1 ? e.v : [0, 0, 1]), r: ENEMIES[e.kind].radius, flash: e.flash, engine: 0.7, engineColour: "rgba(255,150,90,.85)" });
    for (const tw of towers.values()) meshes.push({ kind: tw.k, p: H.towerPos(tw, t), q: qAxis([0, 1, 0], t * 0.5 + (tw.id.charCodeAt(1) || 0)), r: TOWERS[tw.k].radius });

    const bolts = [];
    const addBolt = (b, colour, length) => {
      const age = (now - b.t) / 1000;
      if (age < 0 || age > b.life) return;
      const head = add(b.p0, scale(b.v, age)), speed = len(b.v) || 1;
      bolts.push({ a: add(head, scale(b.v, -Math.min(age, length / speed))), b: head, colour });
    };
    if (mine.team) for (const b of myBolts) addBolt(b, TEAMS[mine.team].bolt, 70);
    for (const b of otherBolts.values()) addBolt(b, TEAMS[b.team].bolt, 70);
    for (const b of hostBoltList()) addBolt(b, b.bomb ? "#ffb347" : TEAMS[b.team].bolt, b.bomb ? 34 : 60);
    const missiles = missilesNow(now);
    for (const m of missiles) bolts.push({ a: sub(m.p, scale(norm(m.v), 28)), b: m.p, colour: "#fff3a0" });

    renderer.draw({
      w, h, dpr, fov: 70, cam,
      planets: planetList,
      gate: { p: GATE.pos, r: GATE.radius },
      meshes, bolts,
      particles: particles.map(p => ({ p: p.p, size: p.size, alpha: p.life / p.max, colour: p.colour })),
      hud: flying ? hud(now, t, planetList, enemies, missiles, w, h) : { planets: planetList, lines: [], feed: feedLines() }
    });
  }

  function feedLines() {
    const now = performance.now();
    return feed.filter(f => now - f.at < 7000).map(f => ({ text: f.text, colour: f.colour, alpha: Math.min(1, (7000 - (now - f.at)) / 1000) }));
  }

  function hud(now, t, planetList, enemies, missiles, w, h) {
    const narrow = w < 620 || touchUI;
    const list = hostiles(now), tgt = findTarget(list);
    // On a phone held upright, the health bars sit above the radar, clear of the buttons
    const out = { planets: planetList, brackets: [], feed: feedLines(), feedY: touchUI && h >= 520 ? 190 : 24, lines: [], narrow, barsLeft: touchUI && w < 600 };
    // Brackets: red for enemies, green for friends
    for (const c of list) {
      if (c.k === "p" || (tgt && c === tgt) || dist(c.p, mine.p) > 9000) continue;
      out.brackets.push({ p: c.p, r: c.r, colour: "#ff6b5a", label: c.k === "s" ? c.name : "" });
    }
    for (const s of ships.values()) if (s.team === mine.team && s.alive && dist(s.disp, mine.p) < 12000) out.brackets.push({ p: s.disp, r: SHIPS[s.team].radius, colour: "#7dffa0", label: s.name });
    if (tgt) {
      out.target = { p: tgt.p, r: tgt.r, name: tgt.name, dist: dist(tgt.p, mine.p), hp: Math.max(0, Math.min(1, tgt.hp)) };
      if (tgt.k !== "p" && mine.alive) {
        // Where to aim: your shots carry your own speed, so lead the target relative to you
        const st = SHIPS[mine.team];
        out.lead = add(mine.p, leadPoint([0, 0, 0], sub(tgt.p, mine.p), sub(tgt.v, mine.v), st.boltSpeed));
      }
    }
    if (mine.alive) {
      out.crosshair = add(mine.p, scale(forwardOf(mine.q), 700));
      out.ship = { hull: mine.hull / SHIPS[mine.team].hull, shield: mine.shield / SHIPS[mine.team].shield, boost: mine.boost, speed: mine.speed, throttle: mine.throttle };
    }
    // Radar
    const items = planetList.map(p => ({ p: p.p, colour: p.alive ? p.colour : "#5a4a44", size: 4.5 }));
    items.push({ p: GATE.pos, colour: "#c88cff", size: 4 });
    for (const tw of towers.values()) items.push({ p: H.towerPos(tw, t), colour: mine.team === "def" ? "#5fd3c0" : "#ff6b5a", size: 1.8 });
    for (const e of enemies) items.push({ p: e.p, colour: mine.team === "def" ? "#ff5a4a" : "#ffb38a", size: e.kind === "bomber" ? 2.8 : 2.2 });
    for (const s of ships.values()) if (s.alive) items.push({ p: s.disp, colour: s.team === mine.team ? "#7dffa0" : "#ff3b30", size: 3 });
    if (tgt) items.push({ p: tgt.p, colour: "#ffe066", size: 3.4 });
    out.radar = { p: mine.p, q: mine.q, range: 6000, items };
    // Top left: who you are, credits, the waves and the planets
    const p = players[myId] || { cr: 0, k: 0, d: 0 };
    const gain = performance.now() < creditFx.until ? `  +${creditFx.amount}` : "";
    out.lines.push({ text: `${narrow ? TEAMS[mine.team].short : TEAMS[mine.team].name} · ${SHIPS[mine.team].name}`, colour: TEAMS[mine.team].colour, weight: 700 });
    out.lines.push({ text: `Credits ${p.cr}${gain}`, colour: "#ffd166", size: 14, weight: 700 });
    let waveText = "Waiting for the battle to begin";
    if (phase === "break") waveText = `Wave ${Math.min(WAVES, wave + 1)} of ${WAVES} in ${Math.max(0, Math.ceil((phaseEnds - now) / 1000))}s`;
    else if (phase === "wave") {
      const left = wq.length + enemies.filter(e => e.w === wave).length;
      waveText = `Wave ${wave} of ${WAVES} · ${left} left`;
    }
    out.lines.push({ text: waveText });
    out.lines.push({ text: PLANETS.map((pl, i) => `${narrow ? pl.name.slice(0, 3) : pl.name} ${planets[i] > 0 ? pct(planets[i] / pl.hp) : "X"}`).join("  "), colour: "#b9d9ea", size: 11 });
    out.lines.push({ text: `Kills ${p.k} · Losses ${p.d}`, colour: "#9fc4d6", size: 11 });
    if (mine.team === "def" && mine.alive) {
      const spot = buildSpot(now);
      out.lines.push({ text: spot.ok ? `Building at ${spot.name}` : spot.why, colour: spot.ok ? "#7dffa0" : "#8fa6b3", size: 11 });
    }
    // Middle of the screen: wave notices, being shot down, leaving the battle
    const pending = notices.filter(n => performance.now() < n.until);
    if (!mine.alive) {
      out.centre = mine.cause || "Shot down";
      out.centreSub = `Relaunching in ${Math.max(0, Math.ceil((mine.respawnAt - now) / 1000))}`;
      out.centreColour = "#ff8a6a";
    } else if (len(mine.p) > BOUNDS) {
      out.centre = "Leaving the battle area";
      out.centreSub = "Turn back towards the star";
      out.centreColour = "#ffd166";
    } else if (pending.length) {
      out.centre = pending[pending.length - 1].text;
      out.centreColour = pending[pending.length - 1].colour;
    }
    if (performance.now() - hurtAt < 220) out.hurt = 1 - (performance.now() - hurtAt) / 220;
    if (now < mine.safeUntil && mine.alive) out.centreSub = out.centreSub || "Launch shields up";
    return out;
  }

  /* ---------- Side panel: build or call in ---------- */

  let dockKey = "";
  function renderDock() {
    const p = players[myId];
    if (!mine.team || status !== "playing") { dock.hidden = true; dockKey = ""; return; }
    const cr = p ? p.cr : 0, opts = mine.team === "def" ? TOWER_KEYS.map(k => [k, TOWERS[k]]) : CALL_KEYS.map(k => [k, REINFORCEMENTS[k]]);
    const key = mine.team + ":" + opts.map(([, o]) => (cr >= o.cost ? 1 : 0)).join("");
    dock.hidden = false;
    if (key === dockKey) return;
    dockKey = key;
    const title = document.createElement("p");
    title.className = "sf-dock-title";
    title.textContent = mine.team === "def" ? "Build a tower" : "Call in reinforcements";
    const buttons = opts.map(([id, o]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "sf-opt";
      b.disabled = cr < o.cost;
      b.title = o.desc;
      const k = document.createElement("kbd"), name = document.createElement("span"), cost = document.createElement("span");
      k.textContent = o.key;
      name.className = "sf-opt-name";
      name.textContent = o.name;
      cost.className = "sf-opt-cost";
      cost.textContent = o.cost;
      b.append(k, name, cost);
      b.onclick = () => { b.blur(); mine.team === "def" ? build(id) : callIn(id); };
      return b;
    });
    const sw = document.createElement("button");
    sw.type = "button";
    sw.className = "sf-switch";
    sw.textContent = "Switch side";
    sw.onclick = () => { sw.blur(); switchSide(); };
    dock.replaceChildren(title, ...buttons, sw);
  }

  function renderCounts() {
    const counts = { def: 0, att: 0 };
    for (const s of ships.values()) counts[s.team]++;
    for (const team of ["def", "att"]) {
      const n = counts[team], mineBefore = players[myId]?.team === team;
      q(`[data-count="${team}"]`).textContent = (n ? `${n} ${n === 1 ? "pilot" : "pilots"} on this side now` : "Nobody on this side yet") + (mineBefore ? ". Your credits are kept." : "");
    }
  }

  function showSheets() {
    const over = status === "over";
    q(".sf-over").hidden = !over;
    q(".sf-choose").hidden = over || !!mine.team || status !== "playing";
    if (over) renderResults();
    renderDock();
  }

  function renderResults() {
    const r = result || {};
    const win = q(".sf-win");
    win.textContent = r.w === "def" ? "System Defence wins" : r.w === "att" ? "The Marauders win" : "Battle over";
    win.style.color = r.w === "att" ? TEAMS.att.colour : TEAMS.def.colour;
    q(".sf-why").textContent = r.r === "waves" ? `The planets held out through all ${WAVES} waves.` : r.r === "planets" ? `Every planet fell, on wave ${r.wave | 0}.` : "";
    const rows = Object.values(players).sort((a, b) => b.k - a.k || a.d - b.d).map(p => {
      const tr = document.createElement("tr");
      for (const [text, cls] of [[p.n, ""], [TEAMS[p.team].short, p.team === "def" ? "sf-def" : "sf-att"], [p.k, ""], [p.d, ""]]) {
        const td = document.createElement("td");
        td.textContent = text;
        if (cls) td.className = cls;
        tr.append(td);
      }
      return tr;
    });
    q(".sf-table tbody").replaceChildren(...rows);
  }

  function playAgain() {
    const reset = freshBattle();
    for (const [id, p] of Object.entries(players)) reset["players/" + id] = { n: p.n, c: p.c, team: p.team, cr: SHIPS[p.team].credits, k: 0, d: 0 };
    update(gameRef, reset);
  }

  function restartLocal() {
    stopHosting();
    hostHold = performance.now() + 500;
    lastSnap = null;
    view.enemies.clear();
    view.missiles = [];
    hostBolts.clear();
    otherBolts.clear();
    consumed.clear();
    checked.clear();
    myBolts = [];
    particles.length = 0;
    feed.length = 0;
    target = null;
    if (mine.team) { mine.alive = false; mine.cause = "New battle"; mine.respawnAt = serverNow() + 600; }
  }

  /* ---------- Controls ---------- */

  const GAME_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyS", "KeyA", "KeyD", "KeyQ", "KeyE", "Space", "ShiftLeft", "ShiftRight", "KeyT", "KeyR", "KeyV", "Digit1", "Digit2", "Digit3"]);
  const onKeyDown = e => {
    if (e.target?.closest?.("input, textarea, select") || !GAME_KEYS.has(e.code)) return;
    e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (!mine.team || status !== "playing") return;
    if (e.code === "KeyT") nextTarget();
    else if (e.code === "KeyR") targetAhead();
    else if (e.code === "KeyV") chase = !chase;
    else if (e.code.startsWith("Digit")) useSlot(+e.code.slice(5));
  };
  const onKeyUp = e => { keys.delete(e.code); };
  const onBlur = () => { keys.clear(); mouse.down = false; mouse.on = false; touch.fire = touch.boost = false; touch.stick = null; };
  addEventListener("keydown", onKeyDown);
  addEventListener("keyup", onKeyUp);
  addEventListener("blur", onBlur);

  const isUi = e => !!e.target?.closest?.("button, .sf-dock, .sf-sheet");
  const stickEl = q(".sf-stick"), stickKnob = stickEl.querySelector("i");
  stage.addEventListener("pointermove", e => {
    const r = stage.getBoundingClientRect();
    if (e.pointerType === "mouse") {
      mouse.on = !isUi(e) && !!mine.team;
      mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      mouse.y = ((e.clientY - r.top) / r.height) * 2 - 1;
    } else if (touch.stick && e.pointerId === touch.stick.id) {
      let dx = (e.clientX - touch.stick.ox) / 60, dy = (e.clientY - touch.stick.oy) / 60;
      const l = Math.hypot(dx, dy);
      if (l > 1) { dx /= l; dy /= l; }
      touch.stick.x = dx;
      touch.stick.y = dy;
      stickKnob.style.transform = `translate(${dx * 38}px, ${dy * 38}px)`;
    }
  });
  stage.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") { mouse.on = false; mouse.down = false; } });
  stage.addEventListener("pointerdown", e => {
    if (isUi(e)) return;
    if (e.pointerType === "mouse") {
      if (e.button === 0) mouse.down = true;
      canvas.focus({ preventScroll: true });
      return;
    }
    const r = stage.getBoundingClientRect();
    if (!touch.stick && e.clientX - r.left < r.width * 0.55) {
      touch.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
      stickEl.hidden = false;
      stickEl.style.left = e.clientX - r.left + "px";
      stickEl.style.top = e.clientY - r.top + "px";
      stickKnob.style.transform = "";
      try { stage.setPointerCapture(e.pointerId); } catch { /* not every pointer can be captured */ }
    }
  });
  const endPointer = e => {
    if (e.pointerType === "mouse") { mouse.down = false; return; }
    if (touch.stick && e.pointerId === touch.stick.id) { touch.stick = null; stickEl.hidden = true; }
  };
  stage.addEventListener("pointerup", endPointer);
  stage.addEventListener("pointercancel", endPointer);
  stage.addEventListener("contextmenu", e => e.preventDefault());
  stage.addEventListener("wheel", e => {
    if (!mine.team) return;
    e.preventDefault();
    mine.throttle = Math.max(0, Math.min(1, mine.throttle - Math.sign(e.deltaY) * 0.08));
  }, { passive: false });

  function hold(button, flag) {
    button.addEventListener("pointerdown", e => {
      e.preventDefault();
      touch[flag] = true;
      try { button.setPointerCapture(e.pointerId); } catch { /* not every pointer can be captured */ }
    });
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) button.addEventListener(t, () => { touch[flag] = false; });
  }
  hold(q(".sf-fire"), "fire");
  hold(q(".sf-boost"), "boost");
  q(".sf-tgt").addEventListener("click", () => nextTarget());
  q(".sf-view").addEventListener("click", () => { chase = !chase; });
  const spd = q(".sf-spd");
  spd.addEventListener("click", () => {
    const steps = [0.25, 0.5, 0.75, 1];
    mine.throttle = steps.find(s => s > mine.throttle + 0.01) ?? steps[0];
  });

  for (const b of mount.querySelectorAll(".sf-side")) b.onclick = () => chooseSide(b.dataset.team);
  q(".sf-again").onclick = playAgain;
  q(".sf-back").onclick = exit;

  /* ---------- Main loop ---------- */

  let last = performance.now(), spdShown = -1, frames = 0, fpsFrom = last;
  let raf = requestAnimationFrame(function frame(ms) {
    const dt = Math.min(0.1, Math.max(0, (ms - last) / 1000));
    last = ms;
    if (++frames && ms - fpsFrom > 1000) { stats.fps = Math.round((frames * 1000) / (ms - fpsFrom)); frames = 0; fpsFrom = ms; }
    const now = serverNow();
    try {
      tick(dt, now);
      draw(dt, now);
      const s = Math.round(mine.throttle * 100);
      if (s !== spdShown) { spdShown = s; spd.textContent = `SPD ${s}`; }
    } catch (err) { console.error(err); }
    raf = requestAnimationFrame(frame);
  });

  // For automated tests: drive the game without a mouse
  const debug = {
    state: () => ({
      team: mine.team, alive: mine.alive, p: mine.p.slice(), hull: mine.hull, shield: mine.shield,
      credits: players[myId]?.cr ?? null, kills: players[myId]?.k ?? 0, deaths: players[myId]?.d ?? 0,
      host: !!sim, enemies: enemiesNow().length, wave, phase, status, towers: towers.size, target,
      safe: serverNow() < mine.safeUntil, stats: { ...stats }, frozen: mine.frozen, ships: [...ships.values()].map(s => ({ id: s.id, team: s.team, alive: s.alive, p: s.disp })), planets: planets.slice()
    }),
    enemies: () => enemiesNow().map(e => ({ id: e.id, kind: e.kind, p: e.p.slice(), hp: e.hp })),
    towers: () => [...towers.values()].map(tw => ({ id: tw.id, k: tw.k, pl: tw.pl, hp: tw.hp, own: tw.own, p: H.towerPos(tw, secs(serverNow())) })),
    place: (p, at) => { mine.p = p.slice(); mine.q = qLook(sub(at, p)); hist.length = 0; mine.frozen = true; writeShip(serverNow(), true); },
    release: () => { mine.frozen = false; },
    fire: on => { debugFire = !!on; },
    unsafe: () => { mine.safeUntil = 0; },
    choose: team => chooseSide(team),
    build: kind => build(kind),
    callIn: kind => callIn(kind),
    planet: (i, t) => planetPos(i, t ?? secs(serverNow())),
    spawn: (kind, p) => (sim ? H.spawnEnemy(sim, kind, serverNow(), { p, w: 0 }).id : null),
    hostShot: (from, to, d = 10) => { if (!sim) return false; sim.bolts.push({ id: sim.tag + "x" + (sim.seq++).toString(36), p0: from, v: scale(norm(sub(to, from)), 1300), t: serverNow(), life: 2, team: "att", d, o: "", bomb: false, last: serverNow() }); return true; },
    hurtPlanets: hp => { if (!sim) return false; sim.planets = sim.planets.map(() => hp); sim.dirtyPlanets = true; return true; },
    skipBreak: () => { if (!sim) return false; sim.phaseEnds = serverNow(); return true; },
    setWave: n => { if (!sim) return false; sim.wave = n; sim.queue = []; return true; },
    sim: () => sim
  };
  window.__sf = debug;

  return {
    stop() {
      cancelAnimationFrame(raf);
      clearInterval(hostTimer);
      stopHosting();
      unsubs.forEach(unsub => unsub());
      removeEventListener("keydown", onKeyDown);
      removeEventListener("keyup", onKeyUp);
      removeEventListener("blur", onBlur);
      onDisconnect(shipRef).cancel().catch(() => {});
      remove(shipRef).catch(() => {});
      if (window.__sf === debug) delete window.__sf;
      mount.replaceChildren();
    }
  };
}
