// The computer opponent for practice games (and for testing the balance).
import { BUILDINGS, COLS, ROWS, TILES, canBuild, buildingAt, troopS, LANE_LEN } from "./sim.js";

// Squares next to a road, where towers do the most good
const NEAR_ROAD = [];
for (let r = 0; r < ROWS; r++) {
  NEAR_ROAD.push([]);
  for (let c = 0; c < COLS; c++) {
    let near = false;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const t = TILES[r + dr]?.[c + dc];
      if (t === "road" || t === "bridge") near = true;
    }
    NEAR_ROAD[r].push(near);
  }
}

const STYLES = {
  balanced: { upgrade: 0.34, archer: 0.18, barracks: 0.12, mage: 0.1, cannon: 0.1, stables: 0.16 },
  attack: { upgrade: 0.3, archer: 0.08, barracks: 0.27, mage: 0.04, cannon: 0.04, stables: 0.27 },
  defend: { upgrade: 0.35, archer: 0.3, barracks: 0.04, mage: 0.16, cannon: 0.15, stables: 0 }
};

export function createBot(seat, seed = 1, { thinkEvery = [5, 9], greed = 0, style = "balanced" } = {}) {
  const weights = STYLES[style] || STYLES.balanced;
  let rng = seed >>> 0 || 1;
  const rand = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };
  const opening = ["barracks", "archer", "archer", "barracks", "mage"];
  let step = 0, wait = 6, want = null;

  function freeTiles(st) {
    const out = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (canBuild(seat, c, r) && !buildingAt(st, c, r)) out.push([c, r]);
    }
    return out;
  }

  // How much danger each road is in: enemy troops on our side of the river
  function threat(st) {
    const danger = [0, 0];
    for (const t of st.troops) if (t.seat !== seat && t.d > LANE_LEN * 0.45) danger[t.lane] += t.unit === "knight" ? 2 : 1;
    return danger;
  }

  function pickTile(st, type, lane) {
    const tiles = freeTiles(st);
    if (!tiles.length) return null;
    const tower = BUILDINGS[type].kind === "tower";
    let best = null, bestScore = -Infinity;
    for (const [c, r] of tiles) {
      const side = c < COLS / 2 ? 0 : 1;
      let score = rand() * 2;
      if (tower) {
        if (NEAR_ROAD[r][c]) score += 6;
        if (lane !== undefined && side === lane) score += 3;
        const forward = seat === 0 ? ROWS - r : r; // towers a little forward cover more road
        score += Math.min(forward, 6) * 0.3;
      } else {
        if (!NEAR_ROAD[r][c]) score += 3;  // leave the road-side squares for towers
        if (lane !== undefined && side === lane) score += 4;
      }
      if (score > bestScore) { bestScore = score; best = [c, r]; }
    }
    return best;
  }

  return function think(st) {
    if (--wait > 0) return "-";
    wait = thinkEvery[0] + Math.floor(rand() * (thinkEvery[1] - thinkEvery[0] + 1));
    const gold = st.gold[seat] - greed;
    const mine = st.buildings.filter(b => b.seat === seat);
    const danger = threat(st);

    // Under attack with little defence on that road: build a tower there first
    const worst = danger[0] >= danger[1] ? 0 : 1;
    const towersOnRoad = mine.filter(b => BUILDINGS[b.type].kind === "tower" && (b.c < COLS / 2 ? 0 : 1) === worst).length;
    if (danger[worst] >= 3 && towersOnRoad < 2 + danger[worst] / 3 && gold >= BUILDINGS.archer.cost[0]) {
      const type = rand() < 0.6 ? "archer" : "mage";
      if (gold >= BUILDINGS[type].cost[0]) {
        const tile = pickTile(st, type, worst);
        if (tile) return `b,${type},${tile[0]},${tile[1]}`;
      }
    }

    if (!want) {
      if (step < opening.length) want = opening[step];
      else {
        let roll = rand();
        want = "upgrade";
        for (const [k, w] of Object.entries(weights)) { if (roll < w) { want = k; break; } roll -= w; }
      }
    }

    if (want === "upgrade") {
      const options = mine.filter(b => b.level < 3).sort((a, b) => a.level - b.level || a.id - b.id);
      if (!options.length) { want = null; step++; return "-"; }
      const b = options[Math.floor(rand() * Math.min(3, options.length))];
      if (gold < BUILDINGS[b.type].cost[b.level]) return "-"; // save up
      want = null; step++;
      return `u,${b.id}`;
    }

    if (gold < BUILDINGS[want].cost[0]) return "-"; // save up
    // Spread troop buildings across both roads
    const spawnLanes = [0, 0];
    for (const b of mine) if (BUILDINGS[b.type].kind === "spawner") spawnLanes[b.lane]++;
    const type = want;
    const lane = BUILDINGS[type].kind === "spawner" ? (spawnLanes[0] <= spawnLanes[1] ? 0 : 1) : (rand() < 0.5 ? 0 : 1);
    const tile = pickTile(st, type, lane);
    want = null; step++;
    return tile ? `b,${type},${tile[0]},${tile[1]}` : "-";
  };
}
