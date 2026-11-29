// Bannerfall: head-to-head tower defence for two players.
//
// How the multiplayer works:
// - Both players run the same battle simulation (sim.js) on their own device.
// - Every 200ms ("a turn") each player sends their orders, or "-" for none, a few turns ahead.
//   A device only moves the battle forward once it has both players' orders for a turn, so the
//   two devices always compute exactly the same battle without sending the battle itself.
// - Every order is kept in the database, so someone who refreshes the page, or a spectator who
//   arrives late, replays the orders to catch up.
// - Every few seconds each player also sends a fingerprint of their battle, so if the two ever
//   disagree the game says so rather than carrying on quietly.
//
// Database layout, under rooms/<CODE>/game:
//   status   "seating", "playing" or "over"
//   seats    { 0: Blue player, 1: Red player }, each { id, token, name }
//   match    an id for the current match (a rematch gets a new one)
//   start    when the match starts, in server time
//   turns    { <match>: { 0: { <turn>: orders }, 1: { ... } } }
//   result   { winner, reason, match }
import { child, update, get, onValue, onChildAdded, runTransaction } from "../../firebase.js";
import { randomId, cleanName } from "../../util.js";
import { tone, noise } from "../../sound.js";
import * as S from "./sim.js";
import { createRenderer, buildingIcon, TEAMS } from "./draw.js";
import { createBot } from "./bot.js";

const HASH_EVERY = 25; // compare fingerprints every 25 turns (5 seconds)
const ICON = [
  ".....##....",
  ".....#.....",
  "#.#.###.#.#",
  "###.###.###",
  "###########",
  "###########",
  "####...####",
  "####...####"
];

const seatFor = me => ({ id: me.id, token: me.token || "", name: cleanName(me.name) });

export default {
  id: "bannerfall",
  name: "Bannerfall",
  players: "2 players",
  lobbyWatch: ["status", "seats"],
  lobbyLine(info, people, list) {
    const s0 = info.seats?.[0]?.name, s1 = info.seats?.[1]?.name;
    if (info.status === "playing" && s0 && s1) return `${cleanName(s0)} and ${cleanName(s1)} are battling`;
    if (info.status === "seating" && s0 && !s1) return `${cleanName(s0)} is waiting for a challenger`;
    if (info.status === "over") return "A battle has just ended";
    return `Here now: ${list(people)}`;
  },
  blurb: "Head-to-head tower defence. Build towers, train troops and bring down your rival's keep.",
  icon: ICON,
  accent: "#e8c65a",
  newState: me => ({ status: "seating", seats: { 0: seatFor(me) }, match: null, start: null, result: null, turns: null }),
  start
};

const TEMPLATE = `
  <div class="bf">
    <div class="bf-hud">
      <div class="bf-side bf-l"><b class="bf-who"></b><span class="bf-bar"><i></i></span><small class="bf-hp"></small></div>
      <div class="bf-mid"><span class="bf-gold"><i class="bf-coin"></i><b></b></span><small class="bf-clock"></small></div>
      <div class="bf-side bf-r"><b class="bf-who"></b><span class="bf-bar"><i></i></span><small class="bf-hp"></small></div>
    </div>
    <div class="bf-body">
      <div class="bf-stage">
        <canvas aria-label="The battlefield. Your keep is at the bottom."></canvas>
        <div class="bf-note" hidden></div>
        <div class="bf-sheet bf-seating" hidden></div>
        <div class="bf-sheet bf-result" hidden></div>
      </div>
      <aside class="bf-panel" aria-live="polite"></aside>
    </div>
  </div>`;

function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== "") node.textContent = text;
  return node;
}
function button(text, className, onClick) {
  const b = el("button", "bf-btn " + className, text);
  b.type = "button";
  b.onclick = onClick;
  return b;
}
const clock = ticks => {
  const s = Math.floor(ticks / S.TPS);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const secs = ticks => (ticks / S.TPS).toFixed(1).replace(/\.0$/, "");

function start({ gameRef, me, serverNow, getMembers, mount, exit }) {
  mount.innerHTML = TEMPLATE;
  const q = s => mount.querySelector(s);
  const canvas = q("canvas");

  // What the room's database says
  let status = null, seats = [null, null], matchId = null, startAt = 0, result = null;
  // The battle on this device
  let M = null;
  let viewSeat = 0;
  let renderer = createRenderer(canvas, 0);
  const preview = S.createState();
  let selection = null, hover = null, rangePreview = null;
  let panelKey = "", seatingKey = "", resultKey = "", noteKey = "", surrenderArmedAt = 0;
  const hudCache = {};

  const debug = { timeScale: 1, match: () => M, hash: () => (M ? S.hashState(M.sim) : null) };
  window.__bf = debug;

  /* ---------- Sounds ---------- */

  const lastSound = {};
  const ready = (k, ms) => { const t = performance.now(); if (t - (lastSound[k] || 0) < ms) return false; lastSound[k] = t; return true; };
  const sfx = {
    shot(type) {
      if (type === "cannon") { if (ready("cannon", 120)) { noise(0.25, 0.07); tone(140, 40, 0.3, "sine", 0.08); } }
      else if (type === "mage") { if (ready("mage", 90)) tone(500, 1300, 0.16, "sine", 0.03); }
      else if (ready("arrow", 70)) tone(1500, 500, 0.06, "triangle", 0.018);
    },
    coin() { if (ready("coin", 80)) { tone(1300, 1300, 0.05, "square", 0.02); setTimeout(() => tone(1800, 1800, 0.08, "square", 0.02), 50); } },
    fall() { if (ready("fall", 90)) noise(0.08, 0.03); },
    build(kind) { noise(0.12, 0.05); tone(kind === "upgrade" ? 400 : 220, kind === "upgrade" ? 900 : 110, 0.18, "triangle", 0.06); },
    tap() { tone(700, 600, 0.04, "sine", 0.025); },
    horn() { tone(220, 220, 0.5, "sawtooth", 0.035); setTimeout(() => tone(330, 330, 0.6, "sawtooth", 0.035), 180); },
    end(win) { (win ? [523, 659, 784, 1046] : [392, 330, 262]).forEach((f, i) => setTimeout(() => tone(f, f, 0.25, "triangle", 0.06), i * 160)); }
  };

  /* ---------- Seats ---------- */

  const present = id => !!(id && getMembers()[id]);
  const seatIndex = () => (seats[0]?.id === me.id ? 0 : seats[1]?.id === me.id ? 1 : -1);
  const playSeat = () => (M?.local ? 0 : M ? seatIndex() : -1);
  const nameOf = s => (M?.local ? (s === 0 ? cleanName(me.name) : "Computer") : seats[s]?.name ? cleanName(seats[s].name) : TEAMS[s].name);

  // If I refreshed the page, take my seat back
  function reclaimSeat() {
    for (const s of [0, 1]) {
      const seat = seats[s];
      if (seat && me.token && seat.token === me.token && seat.id !== me.id) {
        update(child(gameRef, `seats/${s}`), { id: me.id, name: cleanName(me.name) });
      }
    }
  }

  function takeSeat(s) {
    runTransaction(child(gameRef, `seats/${s}`), cur => (cur && present(cur.id) && cur.id !== me.id ? undefined : seatFor(me)))
      .then(res => {
        if (!res.committed) return;
        const other = seats[1 - s];
        if (other && present(other.id) && other.id !== me.id) beginNewMatch();
      })
      .catch(err => console.error(err));
  }

  function beginNewMatch() {
    return update(gameRef, { status: "playing", match: randomId(8), start: serverNow() + 4000, result: null, turns: null });
  }

  /* ---------- Listen to the room ---------- */

  const unsubs = [];
  const watch = (path, fn) => unsubs.push(onValue(child(gameRef, path), snap => fn(snap.val())));
  watch("status", v => { status = v; sync(); });
  watch("seats", v => { seats = [v?.[0] || null, v?.[1] || null]; reclaimSeat(); sync(); });
  watch("match", v => { matchId = v || null; sync(); });
  watch("start", v => { startAt = Number(v) || 0; sync(); });
  watch("result", v => { result = v || null; sync(); });

  function sync() {
    if ((status === "playing" || status === "over") && matchId && startAt) {
      if (!M || M.local || M.id !== matchId) beginMatch(matchId);
      else setView(Math.max(0, seatIndex())); // e.g. I just took my seat back after a refresh
    } else if (status === "seating" && M && !M.local) {
      dropMatch();
    }
    panelKey = seatingKey = resultKey = "";
  }

  /* ---------- Matches ---------- */

  function newMatch(extra) {
    return {
      sim: S.createState(), turns: [new Map(), new Map()], ready: [-1, -1], sent: -1, applied: -1,
      queue: [], pending: [], acc: 0, unsubs: [], loaded: false, started: false, hashes: new Map(),
      waitingSince: 0, goneSince: 0, desync: false, catchingUp: false, over: null, ...extra
    };
  }

  function setView(seat) {
    if (viewSeat !== seat) { viewSeat = seat; renderer = createRenderer(canvas, seat); }
  }

  function dropMatch() {
    if (M) M.unsubs.forEach(unsub => unsub());
    M = null;
    selection = null;
    panelKey = "";
  }

  function beginMatch(id) {
    dropMatch();
    setView(Math.max(0, seatIndex()));
    const match = M = newMatch({ id, local: false });
    const base = child(gameRef, "turns/" + id);
    get(base).then(snap => {
      if (M !== match) return;
      const all = snap.val() || {};
      for (const s of [0, 1]) {
        const list = all[s] || {};
        for (const k of Object.keys(list)) addTurn(s, Number(k), list[k]);
      }
      match.loaded = true;
      for (const s of [0, 1]) match.unsubs.push(onChildAdded(child(base, String(s)), c => addTurn(s, Number(c.key), c.val())));
    }).catch(err => console.error(err));
  }

  function startPractice() {
    dropMatch();
    setView(0);
    M = newMatch({ id: "practice", local: true, start: serverNow() + 3000, loaded: true, bot: createBot(1, (Math.random() * 1e9) | 0, { thinkEvery: [8, 14] }) });
    seatingKey = resultKey = panelKey = "";
  }

  function stopPractice() {
    if (M?.local) dropMatch();
    seatingKey = resultKey = panelKey = "";
  }

  function addTurn(s, n, text) {
    if (!M || !Number.isInteger(n) || n < 0 || typeof text !== "string" || M.turns[s].has(n)) return;
    M.turns[s].set(n, text);
    while (M.turns[s].has(M.ready[s] + 1)) M.ready[s]++;
  }

  function takeQueue() {
    return M.queue.length ? M.queue.splice(0, 12).join("|") : "-";
  }

  // Send my orders for every turn up to `upTo`
  function sendTurns(upTo) {
    const s = seatIndex();
    if (!M || M.local || !M.loaded || s < 0 || status !== "playing") return;
    if (M.sent < M.ready[s]) M.sent = M.ready[s]; // orders already saved before a refresh
    if (M.sent >= upTo) return;
    const batch = {};
    let first = true;
    while (M.sent < upTo) {
      M.sent++;
      let text = first ? takeQueue() : "-";
      first = false;
      const hashTurn = M.sent - S.TURN_DELAY;
      if (hashTurn >= 0 && hashTurn % HASH_EVERY === 0 && M.hashes.has(hashTurn)) text += `#${hashTurn}:${M.hashes.get(hashTurn)}`;
      batch[M.sent] = text;
      addTurn(s, M.sent, text);
    }
    update(child(gameRef, `turns/${M.id}/${s}`), batch).catch(err => console.error(err));
  }

  function checkHashes(n) {
    for (const s of [0, 1]) {
      const text = M.turns[s].get(n) || "";
      const i = text.indexOf("#");
      if (i < 0) continue;
      const [k, h] = text.slice(i + 1).split(":");
      const mine = M.hashes.get(Number(k));
      if (mine && h && mine !== h && !M.desync) {
        M.desync = true;
        console.error("Bannerfall: the two devices disagree about the battle at turn", k, mine, h);
      }
    }
  }

  // Move the battle forward by `dt` milliseconds of real time
  function advance(dt) {
    if (!M) return;
    const startTime = M.local ? M.start : startAt;
    if (serverNow() < startTime) { sendTurns(S.TURN_DELAY); return; }
    if (!M.started) { M.started = true; M.startedAt = performance.now(); if (!M.catchingUp) sfx.horn(); }
    if (!M.loaded || M.sim.winner >= 0) return;

    const sim = M.sim;
    sendTurns(Math.floor(sim.tick / S.TICKS_PER_TURN) + S.TURN_DELAY);
    const avail = M.local ? Infinity : Math.min(M.ready[0], M.ready[1]);
    const behind = avail - Math.floor(sim.tick / S.TICKS_PER_TURN);
    M.catchingUp = !M.local && behind > 15;
    const speed = M.local ? debug.timeScale : M.catchingUp ? 40 : behind > S.TURN_DELAY + 1 ? 1.5 : 1;
    M.acc += dt * speed;

    let steps = 0;
    const maxSteps = M.catchingUp ? 600 : M.local ? 200 : 40;
    while (M.acc >= S.TICK_MS && steps < maxSteps) {
      if (sim.tick % S.TICKS_PER_TURN === 0) {
        const n = sim.tick / S.TICKS_PER_TURN;
        if (n > M.applied) {
          if (M.local) {
            M.turns[0].set(n, takeQueue());
            M.turns[1].set(n, M.bot(sim));
          } else if (n > avail) {
            if (!M.waitingSince) M.waitingSince = performance.now();
            M.acc = Math.min(M.acc, S.TICK_MS);
            break;
          }
          if (n % HASH_EVERY === 0) {
            M.hashes.set(n, S.hashState(sim));
            M.hashes.delete(n - HASH_EVERY * 40);
          }
          S.applyCommands(sim, 0, M.turns[0].get(n));
          S.applyCommands(sim, 1, M.turns[1].get(n));
          if (!M.local) checkHashes(n);
          M.applied = n;
        }
      }
      S.step(sim);
      M.acc -= S.TICK_MS;
      M.waitingSince = 0;
      steps++;
      if (sim.winner >= 0) { finishMatch(); break; }
    }
    const cap = document.hidden ? 1500 : 300;
    if (!M.catchingUp && M.acc > cap) M.acc = cap;
    sendTurns(Math.floor(sim.tick / S.TICKS_PER_TURN) + S.TURN_DELAY);

    renderer.feed(sim.events, !M.catchingUp && !document.hidden, sfx);
    sim.events.length = 0;
    watchOpponent();
  }

  function finishMatch() {
    const sim = M.sim;
    selection = null;
    if (M.local) {
      M.over = { winner: sim.winner, reason: sim.endReason };
      sfx.end(sim.winner === 0);
      return;
    }
    const seat = seatIndex();
    if (seat >= 0) sfx.end(sim.winner === seat);
    if (seat >= 0 && status === "playing") {
      update(gameRef, { status: "over", result: { winner: sim.winner, reason: sim.endReason, match: M.id } });
    }
  }

  function declare(winner, reason) {
    if (!M || M.local || status !== "playing") return;
    update(gameRef, { status: "over", result: { winner, reason, match: M.id } });
  }

  // If my opponent leaves the room for 30 seconds, I win
  function watchOpponent() {
    const seat = seatIndex();
    if (M.local || seat < 0 || status !== "playing" || !M.started) { M.goneSince = 0; return; }
    if (present(seats[1 - seat]?.id)) { M.goneSince = 0; return; }
    if (!M.goneSince) M.goneSince = performance.now();
    if (performance.now() - M.goneSince > 30000) declare(seat, "left");
  }

  function rematch() {
    if (M?.local) { startPractice(); return; }
    if (seats[0] && seats[1] && present(seats[0].id) && present(seats[1].id)) beginNewMatch();
    else update(gameRef, { status: "seating", seats: { 0: seatFor(me) }, match: null, start: null, result: null, turns: null });
  }

  /* ---------- Orders ---------- */

  const pendingCost = () => (M ? M.pending.reduce((sum, p) => sum + (p.cost || 0), 0) : 0);
  const spendable = () => (M && playSeat() >= 0 ? Math.max(0, M.sim.gold[playSeat()] - pendingCost()) : 0);
  const canOrder = () => !!M && playSeat() >= 0 && M.started && M.sim.winner < 0 && !M.catchingUp && (M.local || status === "playing");

  function order(text, pending) {
    if (!canOrder()) return;
    M.queue.push(text);
    M.pending.push({ ...pending, seat: playSeat(), until: performance.now() + (M.local ? 600 : 2000) });
    sfx.tap();
    panelKey = "";
  }

  function buildAt(type, c, r) {
    const cost = S.BUILDINGS[type].cost[0];
    if (spendable() < cost) return;
    order(`b,${type},${c},${r}`, { kind: "build", type, c, r, cost });
    selection = null;
    rangePreview = null;
  }

  /* ---------- Input ---------- */

  function tileAt(e) {
    const rect = canvas.getBoundingClientRect();
    const [x, y] = renderer.toWorld((e.clientX - rect.left) / rect.width * S.W, (e.clientY - rect.top) / rect.height * S.H);
    return { c: Math.floor(x / S.TILE), r: Math.floor(y / S.TILE) };
  }

  canvas.addEventListener("pointerdown", e => {
    if (!canOrder()) return;
    const { c, r } = tileAt(e);
    const seat = playSeat();
    const b = S.buildingAt(M.sim, c, r);
    if (b && b.seat === seat) selection = { building: b.id };
    else if (!b && S.canBuild(seat, c, r)) selection = { tile: { c, r } };
    else selection = null;
    rangePreview = null;
    panelKey = "";
    sfx.tap();
  });
  canvas.addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse" || !canOrder()) { hover = null; return; }
    const { c, r } = tileAt(e);
    const b = S.buildingAt(M.sim, c, r);
    const mine = b && b.seat === playSeat();
    hover = (!b && S.canBuild(playSeat(), c, r)) || mine ? { c, r } : null;
    canvas.style.cursor = hover ? "pointer" : "default";
  });
  canvas.addEventListener("pointerleave", () => { hover = null; });

  const onKey = e => {
    if (e.target?.closest?.("input, textarea")) return;
    if (e.key === "Escape") { selection = null; rangePreview = null; panelKey = ""; }
    const n = Number(e.key);
    if (selection?.tile && n >= 1 && n <= 5) buildAt(S.BUILD_ORDER[n - 1], selection.tile.c, selection.tile.r);
  };
  addEventListener("keydown", onKey);

  /* ---------- Panels and overlays ---------- */

  function renderPanel() {
    const panel = q(".bf-panel");
    const seat = playSeat();
    const gold = spendable();
    let key;
    let b = null;
    if (selection?.building) {
      b = M?.sim.buildings.find(x => x.id === selection.building) || null;
      if (!b) selection = null;
    }
    if (!M || seat < 0) key = `watch|${status}|${nameOf(0)}|${nameOf(1)}|${!!M}`;
    else if (M.sim.winner >= 0 || (status === "over" && !M.local)) key = "over";
    else if (selection?.tile) key = `tile|${selection.tile.c},${selection.tile.r}|${gold}`;
    else if (b) key = `b|${b.id}|${b.level}|${b.lane}|${gold}|${M.pending.some(p => p.kind === "upgrade" && p.id === b.id)}`;
    else key = `idle|${M.local}|${Date.now() - surrenderArmedAt < 3000}`;
    if (key === panelKey) return;
    panelKey = key;
    panel.replaceChildren();

    if (!M || seat < 0) {
      panel.append(el("h3", "", M ? "Watching" : "Bannerfall"));
      panel.append(el("p", "", M
        ? `${nameOf(0)} (Blue) against ${nameOf(1)} (Red). You can watch the battle from here.`
        : "Two kingdoms face each other across a river. Each player builds on their own side."));
      return;
    }
    if (key === "over") {
      panel.append(el("h3", "", "The battle is over"));
      return;
    }

    if (selection?.tile) {
      const { c, r } = selection.tile;
      panel.append(el("h3", "", "Build here"));
      const list = el("div", "bf-opts");
      S.BUILD_ORDER.forEach((type, i) => {
        const def = S.BUILDINGS[type];
        const opt = el("button", "bf-opt");
        opt.type = "button";
        opt.disabled = gold < def.cost[0];
        const img = el("img");
        img.src = buildingIcon(type, 1, seat);
        img.alt = "";
        const cost = el("span", "bf-cost");
        cost.append(el("i", "bf-coin"), String(def.cost[0]));
        opt.append(img, el("span", "bf-opt-name", def.name), cost, el("span", "bf-opt-desc", def.desc));
        opt.title = `${def.name} (key ${i + 1})`;
        opt.onclick = () => buildAt(type, c, r);
        if (def.kind === "tower") {
          opt.onpointerenter = () => { rangePreview = { x: c * S.TILE + S.TILE / 2, y: r * S.TILE + S.TILE / 2, r: def.range[0] }; };
          opt.onpointerleave = () => { rangePreview = null; };
        }
        list.append(opt);
      });
      panel.append(list, button("Cancel", "bf-ghost", () => { selection = null; rangePreview = null; panelKey = ""; }));
      return;
    }

    if (b) {
      const def = S.BUILDINGS[b.type], L = b.level - 1;
      const head = el("div", "bf-head");
      const img = el("img");
      img.src = buildingIcon(b.type, b.level, seat);
      img.alt = "";
      const words = el("div");
      words.append(el("h3", "", def.name), el("p", "", `Level ${b.level} of 3`));
      head.append(img, words);
      panel.append(head);
      const stats = el("ul", "bf-stats");
      if (def.kind === "tower") {
        stats.append(el("li", "", `Damage ${def.dmg[L]}${b.type === "cannon" ? " to everything nearby" : ""}`));
        stats.append(el("li", "", `Range ${def.range[L]}, fires every ${secs(def.cd[L])}s`));
        if (b.type === "mage") stats.append(el("li", "", `Slows enemies for ${secs(def.slow[L])}s`));
      } else {
        const unit = S.UNITS[def.unit];
        stats.append(el("li", "", `Trains a ${unit.name.toLowerCase()} every ${secs(def.every[L])}s`));
        stats.append(el("li", "", `Its ${unit.plural} start with ${S.unitHp(def.unit, b.level)} health and ${S.unitDmg(def.unit, b.level).toFixed(0)} damage, and get tougher as the battle goes on`));
        const left = (b.lane === 0) !== (viewSeat === 1);
        stats.append(el("li", "", `Troops take the ${left ? "left" : "right"} road`));
      }
      panel.append(stats);
      const actions = el("div", "bf-actions");
      const upgrading = M.pending.some(p => p.kind === "upgrade" && p.id === b.id);
      if (b.level < 3) {
        const cost = def.cost[b.level];
        const up = button(upgrading ? "Upgrading..." : "", "bf-primary", () => order(`u,${b.id}`, { kind: "upgrade", id: b.id, level: b.level, cost }));
        if (!upgrading) up.append(`Upgrade to level ${b.level + 1}`, el("i", "bf-coin"), String(cost));
        up.disabled = upgrading || gold < cost;
        actions.append(up);
        const next = def.kind === "tower"
          ? `Next level: damage ${def.dmg[L + 1]}, range ${def.range[L + 1]}`
          : `Next level: a troop every ${secs(def.every[L + 1])}s, and stronger troops`;
        actions.append(el("p", "bf-small", next));
      } else actions.append(el("p", "bf-small", "Fully upgraded."));
      if (def.kind === "spawner") {
        actions.append(button("Send troops by the other road", "", () => order(`l,${b.id}`, { kind: "lane", id: b.id, cost: 0 })));
      }
      const refund = Math.floor(b.spent * S.RULES.sellBack);
      const sell = button("", "", () => { order(`s,${b.id}`, { kind: "sell", id: b.id, cost: 0 }); selection = null; });
      sell.append(`Sell for`, el("i", "bf-coin"), String(refund));
      actions.append(sell, button("Close", "bf-ghost", () => { selection = null; panelKey = ""; }));
      panel.append(actions);
      return;
    }

    panel.append(el("h3", "", M.local ? "Practice battle" : "Your orders"));
    panel.append(el("p", "", "Tap an empty square on your side of the river to build. Tap one of your buildings to upgrade or sell it."));
    const legend = el("ul", "bf-legend");
    for (const type of S.BUILD_ORDER) {
      const def = S.BUILDINGS[type];
      const li = el("li");
      const img = el("img");
      img.src = buildingIcon(type, 1, seat);
      img.alt = "";
      const words = el("span");
      words.append(el("b", "", def.name), ` ${def.desc}`);
      const cost = el("span", "bf-cost");
      cost.append(el("i", "bf-coin"), String(def.cost[0]));
      li.append(img, words, cost);
      legend.append(li);
    }
    panel.append(legend);
    panel.append(el("p", "bf-small", "Defeat enemy troops to earn gold. Destroy the enemy keep to win."));
    if (M.local) panel.append(button("Stop practising", "bf-ghost", () => stopPractice()));
    else {
      const armed = Date.now() - surrenderArmedAt < 3000;
      panel.append(button(armed ? "Tap again to surrender" : "Surrender", "bf-ghost bf-danger", () => {
        if (Date.now() - surrenderArmedAt < 3000) { surrenderArmedAt = 0; declare(1 - seatIndex(), "surrender"); }
        else { surrenderArmedAt = Date.now(); setTimeout(() => { panelKey = ""; }, 3100); }
        panelKey = "";
      }));
    }
  }

  function renderSeating() {
    const sheet = q(".bf-seating");
    const show = status === "seating" && !M?.local;
    const mine = seatIndex();
    const key = show ? JSON.stringify([seats.map(s => s && [s.id, s.name, present(s.id)]), mine]) : "hidden";
    if (key === seatingKey) return;
    seatingKey = key;
    sheet.hidden = !show;
    if (!show) return;
    sheet.replaceChildren();
    sheet.append(el("h2", "", "Bannerfall"));
    sheet.append(el("p", "", "Build towers to hold your side of the river. Barracks and stables send troops to attack. Every enemy you defeat earns gold. Bring down the enemy keep to win."));
    const row = el("div", "bf-seats");
    [0, 1].forEach(s => {
      const seat = seats[s];
      const card = el("div", `bf-seatcard bf-team${s}`);
      card.append(el("span", "bf-flag"));
      card.append(el("b", "", seat ? cleanName(seat.name) + (seat.id === me.id ? " (you)" : "") : "Open"));
      card.append(el("small", "", seat && !present(seat.id) ? "Has left the game" : TEAMS[s].name));
      row.append(card);
      if (s === 0) row.append(el("span", "bf-vs", "vs"));
    });
    sheet.append(row);
    const actions = el("div", "bf-row");
    if (mine < 0) {
      for (const s of [0, 1]) {
        if (!seats[s] || !present(seats[s].id)) actions.append(button(`Take the ${TEAMS[s].name.toLowerCase()} side`, "bf-primary", () => takeSeat(s)));
      }
    } else {
      sheet.append(el("p", "bf-small", "Waiting for a challenger. Anyone in this room can take the other side."));
      actions.append(button("Practise against the computer", "bf-primary", () => startPractice()));
    }
    actions.append(button("Back to lobby", "bf-ghost", exit));
    sheet.append(actions);
  }

  function renderResult() {
    const sheet = q(".bf-result");
    const res = M?.local ? M.over : status === "over" && result && (!M || result.match === M.id) ? result : null;
    const key = res ? JSON.stringify([res, playSeat(), seats.map(s => s && present(s.id))]) : "hidden";
    if (key === resultKey) return;
    resultKey = key;
    sheet.hidden = !res;
    if (!res) return;
    sheet.replaceChildren();
    const seat = playSeat(), w = res.winner;
    const draw = w === S.DRAW;
    const title = draw ? "A draw" : seat < 0 ? `${TEAMS[w].name} wins` : w === seat ? "Victory" : "Defeat";
    const h = el("h2", draw ? "" : seat < 0 || w === seat ? "bf-win" : "bf-lose", title);
    sheet.append(h);
    const loser = nameOf(1 - w), winner = nameOf(w);
    const why = {
      keep: draw ? "Both keeps fell at the same moment." : `${loser}'s keep has fallen.`,
      time: draw ? "Time ran out with both sides level." : `Time ran out, and ${winner} came out ahead.`,
      surrender: `${loser} surrendered.`,
      left: `${loser} left the battle.`,
      away: `${loser} stopped responding.`
    }[res.reason] || "";
    sheet.append(el("p", "", why));
    if (M) {
      const table = el("table", "bf-table");
      const head = el("tr");
      head.append(el("th"), el("th", "bf-t0", nameOf(0)), el("th", "bf-t1", nameOf(1)));
      table.append(head);
      for (const [label, k] of [["Troops trained", "sent"], ["Enemies defeated", "kills"], ["Gold from bounties", "earned"]]) {
        const tr = el("tr");
        tr.append(el("td", "", label), el("td", "", String(M.sim.stats[0][k])), el("td", "", String(M.sim.stats[1][k])));
        table.append(tr);
      }
      sheet.append(table);
    }
    const actions = el("div", "bf-row");
    if (M?.local) {
      actions.append(button("Play again", "bf-primary", () => startPractice()), button("Stop practising", "bf-ghost", () => stopPractice()));
    } else {
      if (seat >= 0) {
        const both = seats[0] && seats[1] && present(seats[0].id) && present(seats[1].id);
        actions.append(button(both ? "Rematch" : "Find a new opponent", "bf-primary", rematch));
      }
      actions.append(button("Back to lobby", "bf-ghost", exit));
    }
    sheet.append(actions);
  }

  function noteText() {
    if (!M) return "";
    const now = serverNow();
    const startTime = M.local ? M.start : startAt;
    if (now < startTime) return String(Math.ceil((startTime - now) / 1000));
    if (!M.loaded) return "Loading the battle...";
    if (M.catchingUp) return "Catching up...";
    if (M.started && performance.now() - M.startedAt < 1200 && M.sim.tick < S.TPS * 2) return "To battle!";
    if (M.desync) return "Your game is out of step with your opponent's. Start a rematch to fix it.";
    if (status !== "playing" || M.local) return "";
    if (M.goneSince) return `${nameOf(1 - seatIndex())} has left. You win in ${Math.max(0, 30 - Math.floor((performance.now() - M.goneSince) / 1000))}s unless they come back.`;
    if (M.waitingSince && performance.now() - M.waitingSince > 1200) {
      const waiting = [0, 1].filter(s => M.ready[s] < M.applied + 1).map(nameOf).join(" and ") || "your opponent";
      return `Waiting for ${waiting}...`;
    }
    return "";
  }

  function renderNote() {
    const note = q(".bf-note");
    const text = noteText();
    const seat = seatIndex();
    const canClaim = !!(M && !M.local && seat >= 0 && status === "playing" && M.waitingSince && performance.now() - M.waitingSince > 45000);
    const key = text + canClaim;
    if (key === noteKey) return;
    noteKey = key;
    note.hidden = !text;
    note.className = "bf-note" + (/^\d$/.test(text) || text === "To battle!" ? " bf-big" : "");
    note.replaceChildren(el("span", "", text));
    if (canClaim) note.append(button("Claim victory", "bf-primary", () => declare(seat, "away")));
  }

  function setHud(slot, value, apply) {
    if (hudCache[slot] === value) return;
    hudCache[slot] = value;
    apply(value);
  }

  function renderHud(sim) {
    const seat = playSeat();
    const left = seat === 1 ? 1 : 0;
    [[".bf-l", left], [".bf-r", 1 - left]].forEach(([sel, s]) => {
      const box = q(sel);
      const hp = Math.max(0, Math.round(sim.keep[s]));
      setHud(sel + "team", s, v => { box.dataset.team = v; });
      setHud(sel + "who", nameOf(s) + (s === seat ? " (you)" : ""), v => { box.querySelector(".bf-who").textContent = v; });
      setHud(sel + "hp", hp, v => {
        box.querySelector(".bf-bar i").style.width = `${(v / S.RULES.keepHp) * 100}%`;
        box.querySelector(".bf-hp").textContent = `Keep ${v}`;
      });
    });
    const gold = seat >= 0 && M ? String(spendable()) : "";
    setHud("gold", gold, v => { q(".bf-gold").hidden = !v; q(".bf-gold b").textContent = v; });
    const left60 = S.TPS * 60 * S.RULES.timeLimitMin - sim.tick;
    const info = !M || !M.started ? "" : (left60 < S.TPS * 180 ? `${clock(Math.max(0, left60))} left` : clock(sim.tick)) + (seat >= 0 ? `  ·  +${S.incomeAt(sim.tick)} gold/s` : "");
    setHud("clock", info, v => { q(".bf-clock").textContent = v; });
  }

  /* ---------- Main loop ---------- */

  function render() {
    const sim = M ? M.sim : preview;
    const seat = playSeat();
    const now = performance.now();
    // Forget orders once they've happened (or after a couple of seconds)
    if (M) {
      M.pending = M.pending.filter(p => {
        if (p.until <= now) return false;
        if (p.kind === "build") return !S.buildingAt(sim, p.c, p.r);
        const b = sim.buildings.find(x => x.id === p.id);
        if (p.kind === "upgrade") return !!b && b.level === p.level;
        return !!b;
      });
    }
    const occupied = new Set(sim.buildings.map(b => b.c + "," + b.r));
    let range = rangePreview;
    if (selection?.building) {
      const b = sim.buildings.find(x => x.id === selection.building);
      if (b && S.BUILDINGS[b.type].kind === "tower") range = { x: b.x, y: b.y, r: S.BUILDINGS[b.type].range[b.level - 1] };
    }
    renderer.draw(sim, M && M.started ? Math.min(1, M.acc / S.TICK_MS) : 1, {
      mySeat: seat,
      showZone: !!M && seat >= 0 && M.started && sim.winner < 0,
      occupied,
      hover,
      selectedTile: selection?.tile || null,
      selectedBuilding: selection?.building || null,
      ghosts: M ? M.pending.filter(p => p.kind === "build") : [],
      range,
      keepHp: S.RULES.keepHp
    });
    renderHud(sim);
    renderNote();
    renderPanel();
    renderSeating();
    renderResult();
  }

  let last = performance.now();
  let raf = requestAnimationFrame(function loop(t) {
    const dt = Math.min(1000, t - last);
    last = t;
    advance(dt);
    render();
    raf = requestAnimationFrame(loop);
  });
  // Keep the battle going (more slowly) while this tab is in the background
  const backgroundTimer = setInterval(() => {
    if (!document.hidden) return;
    const t = performance.now();
    advance(Math.min(1500, t - last));
    last = t;
  }, 250);

  return {
    stop() {
      cancelAnimationFrame(raf);
      clearInterval(backgroundTimer);
      unsubs.forEach(unsub => unsub());
      dropMatch();
      removeEventListener("keydown", onKey);
      mount.replaceChildren();
      if (window.__bf === debug) delete window.__bf;
    }
  };
}
