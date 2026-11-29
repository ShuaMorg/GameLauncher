// Bannerfall battle engine.
//
// Both players run this same simulation on their own device and only send each other
// their orders (build, upgrade, sell). Because the simulation is deterministic, every
// device computes exactly the same battle from the same orders. To keep it that way, this
// file only uses + - * / and Math.floor, round, min, max and abs: no randomness, no
// trigonometry, and no clocks.

export const TILE = 40, COLS = 12, ROWS = 18;
export const W = COLS * TILE, H = ROWS * TILE;
export const TPS = 20;                 // simulation ticks per second
export const TICK_MS = 1000 / TPS;     // 50ms
export const TICKS_PER_TURN = 4;       // orders are bundled into 200ms turns
export const TURN_DELAY = 3;           // orders take effect 3 turns later, which hides network lag

// The battle's tuning numbers, all in one place
export const RULES = {
  keepHp: 1500,
  startGold: 150,
  sellBack: 0.5,
  maxTroops: 90,          // per side
  slowFactor: 0.55,       // speed while slowed by a mage
  keepRange: 95, keepDmg: 7, keepCd: 20,
  levelHp: [1, 1.35, 1.8],
  levelDmg: [1, 1.25, 1.6],
  surgePerMin: 0.2, surgeCap: 5,
  timeLimitMin: 20,       // if no keep falls by then, the healthier keep wins
  incomeBase: 2, incomeStepMin: 3, incomeMax: 5,
  militiaEvery: 600, militiaLateEvery: 400, militiaLateMin: 12, militiaLevelMin: 4
};
export const KEEP_HP = RULES.keepHp;
export const DRAW = 2; // the winner value for a drawn battle

/* ---------- The map ---------- */

// Each road runs from Blue's keep (bottom) to Red's keep (top). Map units are tiles.
const ROAD = [[4.5, 15.5], [1.5, 15.5], [1.5, 12.5], [4.5, 12.5], [4.5, 5.5], [1.5, 5.5], [1.5, 2.5], [4.5, 2.5]];

function makeLane(points) {
  const pts = points.map(([x, y]) => [x * TILE, y * TILE]);
  const segs = [];
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    const len = Math.abs(x2 - x1) + Math.abs(y2 - y1); // every stretch is straight across or straight up
    segs.push({ x1, y1, x2, y2, s0: s, len });
    s += len;
  }
  return { pts, segs, length: s };
}

// Road 0 is the west road, road 1 the east road (a mirror image)
export const LANES = [makeLane(ROAD), makeLane(ROAD.map(([x, y]) => [COLS - x, y]))];
export const LANE_LEN = LANES[0].length;

// Where each keep stands (centre), and the square in front of it where troops gather
export const KEEPS = [{ x: 240, y: 680 }, { x: 240, y: 40 }];

// What each square is: grass (buildable), road, bridge, river, forest or keep
export const TILES = [];
for (let r = 0; r < ROWS; r++) {
  const row = [];
  for (let c = 0; c < COLS; c++) {
    let t = "grass";
    if (c === 0 || c === COLS - 1) t = "forest";
    if (r === 8 || r === 9) t = "river";
    if (c >= 4 && c <= 7 && (r >= 16 || r <= 1)) t = "keep";
    if (c >= 4 && c <= 7 && (r === 15 || r === 2)) t = "road"; // the yard in front of each keep
    row.push(t);
  }
  TILES.push(row);
}
for (const lane of LANES) {
  for (const g of lane.segs) {
    const n = g.len / TILE;
    for (let k = 0; k <= n; k++) {
      const c = Math.floor((g.x1 + (g.x2 - g.x1) * k / n) / TILE);
      const r = Math.floor((g.y1 + (g.y2 - g.y1) * k / n) / TILE);
      TILES[r][c] = TILES[r][c] === "river" || TILES[r][c] === "bridge" ? "bridge" : "road";
    }
  }
}

// Blue (seat 0) builds south of the river, Red (seat 1) north of it
export const zoneOf = r => (r >= 10 ? 0 : r <= 7 ? 1 : -1);
export const canBuild = (seat, c, r) =>
  Number.isInteger(c) && Number.isInteger(r) && r >= 0 && r < ROWS && c >= 0 && c < COLS &&
  TILES[r][c] === "grass" && zoneOf(r) === seat;

export function lanePoint(lane, s) {
  const { segs } = LANES[lane];
  if (s <= 0) return [segs[0].x1, segs[0].y1];
  for (const g of segs) {
    if (s <= g.s0 + g.len) {
      const f = (s - g.s0) / g.len;
      return [g.x1 + (g.x2 - g.x1) * f, g.y1 + (g.y2 - g.y1) * f];
    }
  }
  const last = segs[segs.length - 1];
  return [last.x2, last.y2];
}

// A troop's distance along the road measured from Blue's keep, and its position on the map
export const troopS = t => (t.seat === 0 ? t.d : LANE_LEN - t.d);
export const troopPos = t => lanePoint(t.lane, troopS(t));

/* ---------- Buildings and troops ---------- */

export const BUILDINGS = {
  archer: {
    name: "Archer Tower", short: "Archers", kind: "tower",
    desc: "Quick arrows at one enemy at a time.",
    cost: [60, 60, 100], range: [110, 120, 135], dmg: [9, 14, 20], cd: [16, 14, 12]
  },
  cannon: {
    name: "Cannon Tower", short: "Cannon", kind: "tower",
    desc: "Slow, heavy shots that hurt whole groups.",
    cost: [100, 90, 140], range: [100, 110, 120], dmg: [20, 30, 45], splash: [40, 44, 50], cd: [44, 40, 36]
  },
  mage: {
    name: "Mage Tower", short: "Mage", kind: "tower",
    desc: "Magic bolts that slow enemies down.",
    cost: [90, 80, 130], range: [115, 125, 140], dmg: [12, 20, 30], slow: [30, 36, 44], cd: [28, 26, 24]
  },
  barracks: {
    name: "Barracks", short: "Barracks", kind: "spawner", unit: "sword",
    desc: "Trains swordsmen who march on the enemy keep.",
    cost: [80, 70, 110], every: [180, 140, 110]
  },
  stables: {
    name: "Stables", short: "Stables", kind: "spawner", unit: "knight",
    desc: "Trains fast, tough knights.",
    cost: [150, 100, 160], every: [300, 240, 200]
  }
};
export const BUILD_ORDER = ["archer", "cannon", "mage", "barracks", "stables"];

export const UNITS = {
  sword: { name: "Swordsman", plural: "swordsmen", hp: 117, dmg: 9, cd: 16, speed: 32, range: 16, siege: 10, bounty: 6, bountyUp: 1 },
  knight: { name: "Knight", plural: "knights", hp: 286, dmg: 16, cd: 18, speed: 50, range: 18, siege: 22, bounty: 13, bountyUp: 4 }
};

export const unitHp = (unit, level) => Math.round(UNITS[unit].hp * RULES.levelHp[level - 1]);
export const unitDmg = (unit, level) => UNITS[unit].dmg * RULES.levelDmg[level - 1];

// Income grows every 3 minutes, so long games build to a finish
export const incomeAt = tick => Math.min(RULES.incomeMax, RULES.incomeBase + Math.floor(tick / (TPS * 60 * RULES.incomeStepMin)));
// Troops trained later in the battle are tougher (towers don't scale), so stalemates always break
export const surgeAt = tick => Math.min(RULES.surgeCap, 1 + RULES.surgePerMin * tick / (TPS * 60));
// Each keep sends a free swordsman down each road regularly; they get stronger as the battle goes on
const militiaLevel = tick => Math.min(3, 1 + Math.floor(tick / (TPS * 60 * RULES.militiaLevelMin)));
const militiaEvery = tick => (tick >= TPS * 60 * RULES.militiaLateMin ? RULES.militiaLateEvery : RULES.militiaEvery);

/* ---------- State ---------- */

export function createState() {
  return {
    tick: 0,
    gold: [RULES.startGold, RULES.startGold],
    keep: [RULES.keepHp, RULES.keepHp],
    keepCd: [0, 0],
    buildings: [],
    troops: [],
    nextId: 1,
    militiaNext: 100,
    winner: -1,     // 0 Blue, 1 Red, 2 a draw
    endReason: "",
    stats: [{ sent: 0, kills: 0, earned: 0 }, { sent: 0, kills: 0, earned: 0 }],
    events: [] // for the artwork only: shots, deaths and so on. The battle never reads these.
  };
}

function ev(st, e) {
  if (st.events.length < 400) st.events.push(e);
}

export const buildingAt = (st, c, r) => st.buildings.find(b => b.c === c && b.r === r) || null;

/* ---------- Orders ---------- */

const toInt = v => (/^\d{1,7}$/.test(v || "") ? +v : -1);

// Orders arrive as text, like "b,archer,3,12|u,17". Anything invalid is ignored.
export function applyCommands(st, seat, text) {
  if (typeof text !== "string" || st.winner >= 0) return;
  const body = text.split("#")[0];
  if (!body || body === "-") return;
  for (const cmd of body.split("|").slice(0, 12)) {
    const p = cmd.split(",");
    if (p[0] === "b") build(st, seat, p[1], toInt(p[2]), toInt(p[3]));
    else if (p[0] === "u") upgrade(st, seat, toInt(p[1]));
    else if (p[0] === "s") sell(st, seat, toInt(p[1]));
    else if (p[0] === "l") switchLane(st, seat, toInt(p[1]));
  }
}

function build(st, seat, type, c, r) {
  if (!Object.prototype.hasOwnProperty.call(BUILDINGS, type)) return;
  if (!canBuild(seat, c, r) || buildingAt(st, c, r)) return;
  const def = BUILDINGS[type], cost = def.cost[0];
  if (st.gold[seat] < cost) return;
  st.gold[seat] -= cost;
  const x = c * TILE + TILE / 2, y = r * TILE + TILE / 2;
  st.buildings.push({
    id: st.nextId++, seat, type, level: 1, c, r, x, y, spent: cost,
    cd: def.kind === "spawner" ? 60 : 0,   // the first troop comes out quickly
    lane: x < W / 2 ? 0 : 1                // troops use the nearest road
  });
  ev(st, { k: "build", x, y, seat });
}

function upgrade(st, seat, id) {
  const b = st.buildings.find(x => x.id === id && x.seat === seat);
  if (!b || b.level >= 3) return;
  const cost = BUILDINGS[b.type].cost[b.level];
  if (st.gold[seat] < cost) return;
  st.gold[seat] -= cost;
  b.spent += cost;
  b.level++;
  ev(st, { k: "upgrade", x: b.x, y: b.y, seat });
}

function sell(st, seat, id) {
  const i = st.buildings.findIndex(x => x.id === id && x.seat === seat);
  if (i < 0) return;
  const b = st.buildings[i], refund = Math.floor(b.spent * RULES.sellBack);
  st.gold[seat] += refund;
  st.buildings.splice(i, 1);
  ev(st, { k: "sell", x: b.x, y: b.y, seat, amount: refund });
}

function switchLane(st, seat, id) {
  const b = st.buildings.find(x => x.id === id && x.seat === seat);
  if (b && BUILDINGS[b.type].kind === "spawner") b.lane = 1 - b.lane;
}

/* ---------- One tick of battle ---------- */

function spawn(st, seat, unit, level, lane, militia) {
  let count = 0;
  for (const t of st.troops) if (t.seat === seat) count++;
  if (count >= RULES.maxTroops) return false;
  const surge = surgeAt(st.tick);
  const hp = Math.round(unitHp(unit, level) * surge);
  st.troops.push({ id: st.nextId++, seat, unit, level, lane, d: 0, pd: 0, hp, max: hp, cd: 0, slow: 0, fight: 0, militia, surge });
  if (!militia) st.stats[seat].sent++;
  ev(st, { k: "spawn", seat, lane });
  return true;
}

// The enemy troop in range that has marched furthest towards us
function towerTarget(st, seat, x, y, range) {
  const r2 = range * range;
  let best = null;
  for (const t of st.troops) {
    if (t.seat === seat || t.hp <= 0) continue;
    const [tx, ty] = troopPos(t);
    const dx = tx - x, dy = ty - y;
    if (dx * dx + dy * dy > r2) continue;
    if (!best || t.d > best.d) best = t;
  }
  return best;
}

// The closest enemy just ahead on the same road
function meleeTarget(st, t, range) {
  const s = troopS(t);
  let best = null, bestGap = Infinity;
  for (const o of st.troops) {
    if (o.seat === t.seat || o.lane !== t.lane || o.hp <= 0) continue;
    const gap = t.seat === 0 ? troopS(o) - s : s - troopS(o);
    if (gap >= -6 && gap <= range && gap < bestGap) { best = o; bestGap = gap; }
  }
  return best;
}

export function step(st) {
  if (st.winner >= 0) return;
  const tick = ++st.tick;
  for (const t of st.troops) t.pd = t.d;

  if (tick % TPS === 0) {
    const inc = incomeAt(tick);
    st.gold[0] += inc;
    st.gold[1] += inc;
  }

  if (tick >= st.militiaNext) {
    // Spawned in mirror-image order, so neither side is favoured when towers pick between them
    const level = militiaLevel(tick);
    spawn(st, 0, "sword", level, 0, true);
    spawn(st, 1, "sword", level, 1, true);
    spawn(st, 0, "sword", level, 1, true);
    spawn(st, 1, "sword", level, 0, true);
    st.militiaNext = tick + militiaEvery(tick);
  }

  // Buildings: towers shoot, barracks and stables train troops
  for (const b of st.buildings) {
    const def = BUILDINGS[b.type], L = b.level - 1;
    if (def.kind === "spawner") {
      if (b.cd > 0) b.cd--;
      if (b.cd <= 0) b.cd = spawn(st, b.seat, def.unit, b.level, b.lane, false) ? def.every[L] : 20;
      continue;
    }
    if (b.cd > 0) { b.cd--; continue; }
    const target = towerTarget(st, b.seat, b.x, b.y, def.range[L]);
    if (!target) continue;
    b.cd = def.cd[L];
    const [tx, ty] = troopPos(target);
    if (b.type === "cannon") {
      const r2 = def.splash[L] * def.splash[L];
      for (const t of st.troops) {
        if (t.seat === b.seat || t.hp <= 0) continue;
        const [x, y] = troopPos(t);
        if ((x - tx) * (x - tx) + (y - ty) * (y - ty) <= r2) t.hp -= def.dmg[L];
      }
    } else {
      target.hp -= def.dmg[L];
      if (b.type === "mage") target.slow = Math.max(target.slow, def.slow[L]);
    }
    ev(st, { k: "shot", type: b.type, id: b.id, seat: b.seat, x: b.x, y: b.y, tx, ty, level: b.level });
  }

  // Archers on each keep's walls
  for (let seat = 0; seat < 2; seat++) {
    if (st.keepCd[seat] > 0) { st.keepCd[seat]--; continue; }
    const k = KEEPS[seat];
    const target = towerTarget(st, seat, k.x, k.y, RULES.keepRange);
    if (!target) continue;
    st.keepCd[seat] = RULES.keepCd;
    target.hp -= RULES.keepDmg;
    const [tx, ty] = troopPos(target);
    ev(st, { k: "shot", type: "keep", id: 0, seat, x: k.x, y: k.y - 30, tx, ty, level: 1 });
  }

  // Troops: everyone decides first, then everyone acts, so neither side gets to strike first
  const acts = [];
  for (const t of st.troops) {
    if (t.hp <= 0) { acts.push(null); continue; }
    if (t.slow > 0) t.slow--;
    if (t.cd > 0) t.cd--;
    const u = UNITS[t.unit];
    const foe = meleeTarget(st, t, u.range);
    if (foe) { t.fight = 1; acts.push(t.cd <= 0 ? { foe } : null); }
    else if (t.d >= LANE_LEN) { t.fight = 2; acts.push(t.cd <= 0 ? { siege: true } : null); }
    else { t.fight = 0; acts.push({ move: Math.min(LANE_LEN, t.d + u.speed / TPS * (t.slow > 0 ? RULES.slowFactor : 1)) }); }
  }
  for (let i = 0; i < st.troops.length; i++) {
    const t = st.troops[i], a = acts[i];
    if (!a) continue;
    if (a.foe) { a.foe.hp -= unitDmg(t.unit, t.level); t.cd = UNITS[t.unit].cd; }
    else if (a.siege) {
      st.keep[1 - t.seat] -= UNITS[t.unit].siege * RULES.levelDmg[t.level - 1] * t.surge;
      t.cd = UNITS[t.unit].cd;
      ev(st, { k: "siege", seat: 1 - t.seat, lane: t.lane });
    } else t.d = a.move;
  }

  // The fallen: whoever defeats a troop earns its bounty
  const alive = [];
  for (const t of st.troops) {
    if (t.hp > 0) { alive.push(t); continue; }
    const to = 1 - t.seat;
    const bounty = t.militia ? 5 + t.level : UNITS[t.unit].bounty + (t.level - 1) * UNITS[t.unit].bountyUp;
    st.gold[to] += bounty;
    st.stats[to].kills++;
    st.stats[to].earned += bounty;
    const [x, y] = troopPos(t);
    ev(st, { k: "death", seat: t.seat, unit: t.unit, x, y, to, bounty });
  }
  st.troops = alive;

  if (st.keep[0] <= 0 || st.keep[1] <= 0) {
    st.winner = st.keep[0] <= 0 && st.keep[1] <= 0 ? DRAW : st.keep[0] <= 0 ? 1 : 0;
    st.endReason = "keep";
  } else if (tick >= TPS * 60 * RULES.timeLimitMin) {
    // Time's up: the healthier keep wins, then whoever defeated more enemies, otherwise it's a draw
    const [k0, k1] = st.keep, [s0, s1] = st.stats;
    st.winner = k0 !== k1 ? (k0 > k1 ? 0 : 1) : s0.kills !== s1.kills ? (s0.kills > s1.kills ? 0 : 1) : DRAW;
    st.endReason = "time";
  }
  if (st.winner >= 0) {
    st.keep[0] = Math.max(0, st.keep[0]);
    st.keep[1] = Math.max(0, st.keep[1]);
    ev(st, { k: "win", winner: st.winner });
  }
}

// A fingerprint of the battle, used to check both players' devices agree
export function hashState(st) {
  let h = 2166136261;
  const mix = v => { h = Math.imul(h ^ (v | 0), 16777619); };
  mix(st.tick); mix(st.gold[0]); mix(st.gold[1]); mix(st.nextId);
  mix(Math.round(st.keep[0] * 100)); mix(Math.round(st.keep[1] * 100));
  for (const b of st.buildings) { mix(b.id); mix(b.level); mix(b.cd); mix(b.lane); }
  for (const t of st.troops) { mix(t.id); mix(Math.round(t.d * 1000)); mix(Math.round(t.hp * 1000)); mix(t.cd); mix(t.slow); }
  return (h >>> 0).toString(16);
}
