// Home Life: a cosy house with a family to look after: Josh, Hayley, Edwyn and Sally the cat (and
// two mischievous elves, Jingle and Tinsel, who can flood the house).
//
// Everyone in the game looks after the same family. Tap someone to look after them, then tap things
// around the house (the fridge, the sofa, the stairs) or other people to tell them what to do. Their
// needs (hunger, energy, fun, social, hygiene and bladder) slowly fall. Left alone, they do their
// best to look after themselves, and Sally does whatever she likes.
//
// How it runs: one player's device (the host) runs the household for everyone (sim.js) and saves it
// to the room as it goes, so the family is just as you left them next time. A walk is saved as a
// route plus a start time, so every screen shows people moving smoothly between saves.
//
// Database layout, under rooms/<CODE>/games/homelife:
//   clock          { c: game minutes, at: the server time it was c, r: game minutes per real second }
//   speed          0 paused, 1 normal, 2 fast
//   meals, bowl    dinners ready to eat, and helpings left in Sally's bowl
//   mattAt         when Matt's due at the front door (server time), after he's been invited (0: not coming)
//   tap, water     the kitchen tap's running (1), and how flooded the house is (0 to 1)
//   day            which day it is (for the room's game list)
//   sims/<id>      one of the family: where they are, their walk, what they're doing and what's next
//   needs/<id>     their needs, each 0 to 100
//   log            the last few things that happened, for everyone's screen
//   cmd/<key>      orders for the host: { s, k, tg } (do something), { s, cancel } or { speed }
//   players/<id>   who's here and who they're looking after: { n, c, s }
import { child, push, set, update, remove, onValue, onChildAdded, onDisconnect } from "../../firebase.js";
import { safeColour, num, cleanName } from "../../util.js";
import { tone, recording } from "../../sound.js";
import * as S from "./sim.js";
import { encodeSim, encodeNeeds, encodeState, decodeState, clockAt, list, R1 } from "./store.js";
import { WIDTH, HEIGHT, SPOTS, OBJECTS, AWAY_BUBBLE, FLOOR } from "./house.js";

const pixels = s => s.trim().split("\n").map(row => row.trim());
const ICON = pixels(`
  .....##.....
  ...######...
  ..########..
  .##########.
  ############
  .#........#.
  .#.##..##.#.
  .#.##..##.#.
  .#.....##.#.
  .##########.`);

// Pictures live beside this file, and share its version so a new release fetches them afresh
const VERSION = new URL(import.meta.url).search;
const artUrl = name => new URL(`./art/${name}.webp${VERSION}`, import.meta.url).href;

export default {
  id: "homelife",
  name: "Home Life",
  players: "Any number of people",
  blurb: "Look after Josh, Hayley, Edwyn and Sally the cat in their cosy home. Keep them fed, rested and happy, together.",
  icon: ICON,
  accent: "#ffb86b",
  inviteText: "You've been invited to look after the family together.",
  persistent: true, // the family carries on where you left them
  startLabel: "Go home",
  lobbyWatch: ["day"],
  lobbyLine: (info, people, list) => `At home with the family: ${list(people)}${info.day ? `, day ${info.day | 0}` : ""}`,
  newState: () => encodeState(S.newHousehold()),
  start
};

/* ---------- Look and feel ---------- */

const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const UI_FONT = "Nunito, system-ui, sans-serif";
const NEED_ICON = { hunger: "🍔", energy: "🥱", fun: "🎈", social: "👋", hygiene: "🧼", bladder: "🚽", mischief: "😈" };
const CAT_NEED_ICON = { hunger: "🐟", energy: "🥱", fun: "🧶" };
const MOOD_COLOUR = ["#ef6b5b", "#f29b4c", "#f2c94c", "#8fd16a"];
const svg = body => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICONS = {
  pause: svg('<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>'),
  play: svg('<path d="M7 5v14l12-7z"/>'),
  fast: svg('<path d="M3 5v14l9-7zM12 5v14l9-7z"/>'),
  plus: svg('<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>'),
  minus: svg('<path d="M5 12h14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>')
};
// Drawn poses for some of what the family do: the picture, how big it's drawn (house pixels per
// picture pixel), and the point of it (as a fraction across and down) that sits on the spot
const POSES = {
  josh: {
    eat: { file: "josh-eat", scale: 0.34, ax: 0.5, ay: 1 },
    sit: { file: "josh-sit", scale: 0.4, ax: 0.53, ay: 0.6 },
    sleep: { file: "josh-sleep", scale: 0.4, ax: 0.5, ay: 0.72, rot: 0.19, still: true }
  },
  hayley: {
    eat: { file: "hayley-eat", scale: 0.33, ax: 0.5, ay: 1 },
    sit: { file: "hayley-sit", scale: 0.4, ax: 0.33, ay: 0.56 },
    sleep: { file: "hayley-sleep", scale: 0.4, ax: 0.5, ay: 0.72, rot: 0.19, still: true }
  },
  edwina: {
    eat: { file: "edwina-eat", scale: 0.4, ax: 0.5, ay: 1 },
    sit: { file: "edwina-sit", scale: 0.4, ax: 0.5, ay: 0.63 },
    // Drawn head-up on her pillow, so turned on her side to lie along the sofa, head at the left
    sleep: { file: "edwina-sleep", scale: 0.4, ax: 0.5, ay: 0.5, rot: -Math.PI / 2 + 0.19, still: true }
  },
  matt: {
    eat: { file: "matt-eat", scale: 0.4, ax: 0.5, ay: 1 },
    sit: { file: "matt-sit", scale: 0.4, ax: 0.45, ay: 0.6 }
  },
  edwyn: { eat: { file: "edwyn-eat", scale: 0.29, ax: 0.5, ay: 1 }, sit: { file: "edwyn-sit", scale: 0.29, ax: 0.5, ay: 0.97 }, sleep: { file: "edwyn-sleep", scale: 0.29, ax: 0.5, ay: 0.75, rot: 0.19, still: true } },
  sally: { eat: { file: "sally-eat", scale: 0.3, ax: 0.25, ay: 0.97 }, sit: { file: "sally-sit", scale: 0.3, ax: 0.5, ay: 0.97 }, sleep: { file: "sally-sleep", scale: 0.3, ax: 0.5, ay: 0.95 } }
};
// The elves share their pictures: sitting on a shelf (legs dangling), and peeking round a door
const ELF_POSES = { sit: { file: "elf-sit", scale: 0.364, ax: 0.5, ay: 0.62 }, peek: { file: "elf-peek", scale: 0.45, ax: 0.62, ay: 1 } };
POSES.jingle = POSES.tinsel = ELF_POSES;
const TABLE = new Set(["seat1", "seat2", "seat3"]);
// The TV: while anyone's watching, a music video plays on the screen on the wall. The frames are in a
// grid (art/tv.webp), and drawn onto the screen's corners in the house picture (it's a parallelogram,
// as the wall's at an angle): top left, top right and bottom left.
const TV = { file: "tv", frames: 30, cols: 6, fw: 256, fh: 144, ms: 100, tl: [167, 131], tr: [223.5, 68], bl: [167, 188] };
const ALL = [...S.EVERYONE, ...S.GUESTS];
const artOf = id => S.CAST[id]?.art || id; // whose pictures to use (the two elves share theirs)
const canOrder = id => !!id && id !== "sally" && S.own(S.CAST, id); // people take orders; Sally does as she pleases
// Walking: a strip of frames for each person, played as they go (one frame every STRIDE house pixels)
const WALKS = {
  josh: { file: "josh-walk", frames: 4 }, hayley: { file: "hayley-walk", frames: 5 }, edwyn: { file: "edwyn-walk", frames: 5 },
  // Grandma also has side-on pictures (facing right), used when she's walking more across than up or down
  edwina: { file: "edwina-walk", frames: 4, side: { file: "edwina-side", frames: 5 } },
  matt: { file: "matt-walk", frames: 4 },
  // The elves walk away from you (up the screen) with their backs to you, and sneak when they're up to something
  jingle: { file: "elf-walk", frames: 5, back: { file: "elf-back", frames: 4 }, sneak: { file: "elf-sneak", frames: 5 } }
};
WALKS.tinsel = WALKS.jingle;
const SNEAKY = new Set(["flood", "peek"]);
const STRIDE = 12;
// Dancing: a strip of moves, one every `ms`. Matt dances while he sings; the elves when they're dancing.
const DANCE = { matt: { file: "matt-dance", frames: 8, ms: 330, acts: ["sing"] }, jingle: { file: "elf-dance", frames: 4, ms: 260, acts: ["dance"] } };
DANCE.tinsel = DANCE.jingle;
const LIE = -Math.PI / 2 + 0.19; // lying down with no picture for it: tipped over along the sofa, head at the left

const TEMPLATE = `
  <div class="hl">
    <div class="hl-stage">
      <canvas aria-label="The family's house. Tap people and things in it to look after the family."></canvas>
      <div class="hl-bar">
        <div class="hl-clock"><b class="hl-time">8:00 am</b><span class="hl-day">Day 1</span></div>
        <div class="hl-speed" role="group" aria-label="Game speed">
          <button type="button" data-speed="0" aria-label="Pause" aria-pressed="false">${ICONS.pause}</button>
          <button type="button" data-speed="1" aria-label="Normal speed" aria-pressed="true">${ICONS.play}</button>
          <button type="button" data-speed="2" aria-label="Fast" aria-pressed="false">${ICONS.fast}</button>
        </div>
      </div>
      <p class="hl-night" hidden>Everyone's asleep, so the night flies by</p>
      <div class="hl-zoom">
        <button type="button" data-zoom="in" aria-label="Zoom in">${ICONS.plus}</button>
        <button type="button" data-zoom="out" aria-label="Zoom out">${ICONS.minus}</button>
      </div>
      <div class="hl-toasts" aria-live="polite"></div>
      <div class="hl-menu" hidden></div>
      <div class="hl-loading">Opening the front door...</div>
    </div>
    <aside class="hl-side">
      <div class="hl-family" role="group" aria-label="Who you're looking after"></div>
      <section class="hl-card" aria-live="off">
        <div class="hl-head">
          <img class="hl-face" alt="">
          <div><h2 class="hl-name"></h2><p class="hl-mood"></p></div>
        </div>
        <div class="hl-now"><span class="hl-doing"></span><button type="button" class="hl-stop">Stop</button></div>
        <ol class="hl-queue"></ol>
        <div class="hl-needs"></div>
      </section>
      <p class="hl-house"></p>
      <p class="hl-hint">Tap someone to look after them. Then tap things around the house, or other people, to tell them what to do.</p>
    </aside>
  </div>`;

function start({ gameRef, me, serverNow, getMembers, mount, sound }) {
  mount.innerHTML = TEMPLATE;
  const q = sel => mount.querySelector(sel);
  const stage = q(".hl-stage"), canvas = q("canvas");
  let g = canvas.getContext("2d"); // (swapped for a scratch canvas while drawing someone standing in water)
  const menuEl = q(".hl-menu"), toasts = q(".hl-toasts"), loading = q(".hl-loading");
  const myName = cleanName(me.name);
  const unsubs = [];
  let stopped = false;

  /* ---------- Pictures ---------- */

  const sprites = {}, faces = {};
  let houseImg = null;
  const loadImage = src => new Promise(resolve => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  loadImage(artUrl("house")).then(img => {
    houseImg = img;
    if (!img) loading.textContent = "The house picture didn't load. Check your connection and try again.";
  });
  for (const id of ALL) {
    loadImage(artUrl(artOf(id))).then(img => { sprites[id] = img; });
    loadImage(artUrl(artOf(id) + "-face")).then(img => { faces[id] = img; });
  }
  for (const set of Object.values(POSES)) for (const art of Object.values(set)) loadImage(artUrl(art.file)).then(img => { art.img = img; });
  loadImage(artUrl(TV.file)).then(img => { TV.img = img; });
  for (const walk of Object.values(WALKS)) {
    loadImage(artUrl(walk.file)).then(img => { walk.img = img; });
    for (const extra of ["side", "back", "sneak"]) if (walk[extra]) loadImage(artUrl(walk[extra].file)).then(img => { walk[extra].img = img; });
  }
  for (const d of Object.values(DANCE)) {
    loadImage(artUrl(d.file)).then(img => { d.img = img; });
  }

  // A drawn pose for what someone's doing, if there is one (otherwise they're drawn standing, or cut off at the waist)
  function artFor(id, s, pose) {
    const set = POSES[id], act = s.act;
    if (!set || pose === "walk") return null;
    let k = null;
    if (id === "sally") {
      if (act?.phase === "do" && act.k === "catEat") k = "eat";
      else if (act?.phase === "do" && act.k === "catNap") k = "sleep";
      else if (act && ((act.phase === "do" && act.k === "catSit") || act.listen)) k = "sit";
    } else if (S.CAST[id].kind === "elf" && act?.k === "peek" && act.phase === "do") k = "peek";
    else if (pose === "sit") k = TABLE.has(s.spot) ? "eat" : "sit";
    else if (pose === "lie") k = "sleep";
    const art = k && set[k];
    return art?.img ? art : null;
  }
  const artBox = (art, x, y, face) => {
    const w = art.img.width * art.scale, h = art.img.height * art.scale;
    if (art.rot) {
      const c = Math.cos(art.rot), s = Math.sin(art.rot);
      const pts = [[-art.ax * w, -art.ay * h], [(1 - art.ax) * w, -art.ay * h], [-art.ax * w, (1 - art.ay) * h], [(1 - art.ax) * w, (1 - art.ay) * h]]
        .map(([px, py]) => [x + px * c - py * s, y + px * s + py * c]);
      return [Math.min(...pts.map(q => q[0])), Math.min(...pts.map(q => q[1])), Math.max(...pts.map(q => q[0])), Math.max(...pts.map(q => q[1]))];
    }
    const x0 = x - (face < 0 && !art.still ? 1 - art.ax : art.ax) * w, y0 = y - art.ay * h;
    return [x0, y0, x0 + w, y0 + h];
  };

  /* ---------- The household, as this screen knows it ---------- */

  let latest = {};       // the room's latest saved household
  let shown = null;      // that household, read back (what everyone who isn't the host shows)
  let ready = false;
  let players = {};
  let sel = null;        // who I'm looking after
  const cur = () => (hosting ? state : shown);
  const clockNow = now => (hosting ? state.clock : clockAt(latest.clock, now));

  const seenLog = new Set();
  let logPrimed = false;
  function readLog(entries) {
    for (const e of list(entries)) {
      if (!e || typeof e.m !== "string") continue;
      const key = `${e.t}|${e.m}`;
      if (seenLog.has(key)) continue;
      seenLog.add(key);
      if (logPrimed) { toast(e.m); chime(); }
    }
    logPrimed = true;
  }


  /* ---------- Who I'm looking after ---------- */

  const myRef = child(gameRef, "players/" + me.id);
  onDisconnect(myRef).remove().catch(() => {});
  const remembered = (() => { try { return localStorage.getItem("hl-who") || ""; } catch { return ""; } })();
  const takenByOthers = id => Object.entries(players).some(([pid, p]) => pid !== me.id && p && p.s === id);

  function pickFirst() {
    const st = cur();
    const known = S.own(S.CAST, remembered) && (!st || !!st.sims[remembered]); // (Grandma might have gone home)
    const pick = known && !takenByOthers(remembered) ? remembered : S.PEOPLE.find(id => !takenByOthers(id)) || (known ? remembered : "josh");
    select(pick, true);
  }

  function select(id, quiet) {
    if (!S.own(S.CAST, id)) return;
    const st = cur();
    if (st && !st.sims[id]) return; // not in the house
    sel = id;
    try { localStorage.setItem("hl-who", id); } catch { /* fine */ }
    set(myRef, { n: myName, c: safeColour(me.colour), s: id }).catch(() => {});
    closeMenu();
    renderPanel();
    if (!quiet) blip();
  }

  /* ---------- Orders ---------- */

  function send(cmd) {
    Promise.resolve(push(child(gameRef, "cmd"), { ...cmd, by: myName, t: serverNow() })).catch(err => console.error(err));
  }

  function order(k, tg) {
    const st = cur();
    if (!st || !canOrder(sel) || !st.sims[sel]) return;
    const why = S.whyNot(st, sel, k, tg);
    if (why) { toast(why); return; }
    if (S.ACTIONS[k]?.invites) { send({ s: sel, k, tg: null }); blip(); toast(`${S.CAST[sel].name} invited Matt over: he'll be here in a moment`); return; }
    if (st.sims[sel].queue.length >= 4) { toast(`${S.CAST[sel].name} has enough to do already`); return; }
    send({ s: sel, k, tg: tg || null });
    blip();
    const act = st.sims[sel].act;
    if (act && act.phase === "do" && !act.auto && (act.k === "sleep" || act.k === "nap")) toast(`${S.CAST[sel].name} will do that after they wake up`);
  }

  /* ---------- The host: runs the household for everyone ---------- */

  let state = null, hosting = false, hostLast = 0, cmdUnsub = null;
  let saved = null, lastNeedsSave = 0, lastClockSave = 0, savedRate = -1;

  function isHost() {
    const m = getMembers();
    const here = Object.keys(m).filter(id => m[id] && !m[id].away);
    const pool = here.length ? here : Object.keys(m);
    pool.sort((a, b) => num(m[a].joined) - num(m[b].joined) || (a < b ? -1 : 1));
    return pool[0] === me.id;
  }

  function beginHosting(now) {
    state = decodeState(latest, now);
    hosting = true;
    hostLast = now;
    saved = { sims: {}, needs: {}, log: JSON.stringify(state.log) };
    for (const id of S.present(state)) { saved.sims[id] = JSON.stringify(encodeSim(state.sims[id])); saved.needs[id] = JSON.stringify(encodeNeeds(state.sims[id])); }
    for (const k of ["speed", "meals", "bowl"]) saved[k] = state[k];
    saved.mattAt = state.mattAt || 0;
    saved.tap = state.tap ? 1 : 0;
    saved.water = Math.round((state.water || 0) * 100) / 100;
    saved.day = num(latest.day);
    lastNeedsSave = lastClockSave = 0;
    savedRate = -1;
    // Players' orders: act on each one, then clear it away
    cmdUnsub = onChildAdded(child(gameRef, "cmd"), snap => {
      const c = snap.val();
      remove(child(gameRef, "cmd/" + snap.key)).catch(() => {});
      if (!hosting || !c || typeof c !== "object") return;
      const t = serverNow();
      if (Math.abs(t - num(c.t)) > 20000) return; // left over from long ago
      if (c.speed !== undefined && c.speed !== null) S.setSpeed(state, num(c.speed, 1), t);
      else if (canOrder(c.s)) {
        const cancel = c.cancel === "now" ? "now" : Number.isInteger(c.cancel) ? c.cancel : undefined;
        S.command(state, { s: c.s, k: c.k, tg: S.own(S.CAST, c.tg) ? c.tg : null, cancel, by: cleanName(c.by) }, t);
      }
      save(t);
    });
  }

  function stopHosting() {
    if (!hosting) return;
    const now = serverNow();
    save(now, true, true);
    hosting = false;
    cmdUnsub?.();
    cmdUnsub = null;
    state = null;
    shown = decodeState(latest, now);
  }

  // Save what's changed. People change now and then; their needs, and the clock, every so often.
  // The last save as host stops the clock where it is, for whoever runs the house next.
  function save(now, all, last) {
    const changes = {};
    for (const id of S.present(state)) {
      const s = state.sims[id], core = encodeSim(s), key = JSON.stringify(core);
      if (key !== saved.sims[id]) { saved.sims[id] = key; changes["sims/" + id] = core; }
    }
    for (const id of S.GUESTS) {
      if (state.sims[id] || !saved.sims[id]) continue;
      delete saved.sims[id];
      delete saved.needs[id];
      changes["sims/" + id] = null;
      changes["needs/" + id] = null;
    }
    if (all || now - lastNeedsSave >= 1000) {
      lastNeedsSave = now;
      for (const id of S.present(state)) {
        const n = encodeNeeds(state.sims[id]), key = JSON.stringify(n);
        if (key !== saved.needs[id]) { saved.needs[id] = key; changes["needs/" + id] = n; }
      }
    }
    const r = S.rate(state);
    if (all || r !== savedRate || now - lastClockSave >= 2500) {
      savedRate = r;
      lastClockSave = now;
      changes.clock = { c: R1(state.clock), at: Math.round(now), r: last ? 0 : r };
    }
    const house = { speed: state.speed, meals: state.meals, bowl: state.bowl, mattAt: state.mattAt || 0, tap: state.tap ? 1 : 0, water: Math.round((state.water || 0) * 100) / 100, day: S.dayOf(state.clock) };
    for (const [k, v] of Object.entries(house)) if (saved[k] !== v) { saved[k] = v; changes[k] = v; }
    const log = JSON.stringify(state.log);
    if (log !== saved.log) { saved.log = log; changes.log = state.log.length ? state.log : null; }
    if (Object.keys(changes).length) update(gameRef, changes).catch(err => console.error(err));
  }

  function hostTick() {
    if (stopped) return;
    const now = serverNow();
    if (!ready || !isHost()) { stopHosting(); return; }
    if (!hosting) beginHosting(now);
    const dt = Math.min(2, Math.max(0, (now - hostLast) / 1000));
    hostLast = now;
    try {
      S.step(state, now, dt);
      save(now);
    } catch (err) { console.error(err); }
  }
  const hostTimer = setInterval(hostTick, 100);

  /* ---------- Camera: fit the house, zoom and pan ---------- */

  let W = 0, H = 0, dpr = 1;
  const view = { s: 1, x: 0, y: 0, touched: false, goal: null };
  let manualAt = -1e9;
  const fitScale = () => Math.min(W / WIDTH, H / HEIGHT);
  const maxScale = () => Math.max(fitScale() * 3.2, 1.4);
  // On a tall phone screen the whole house is tiny, so start closer in, filling the height
  const startScale = () => (H > W * 1.05 ? Math.min(H / HEIGHT, fitScale() * 2.6) : fitScale());
  const toScreen = (x, y) => [(x - view.x) * view.s, (y - view.y) * view.s];
  const toHouse = (sx, sy) => [sx / view.s + view.x, sy / view.s + view.y];

  function clampView() {
    view.s = Math.max(fitScale(), Math.min(maxScale(), view.s));
    const vw = W / view.s, vh = H / view.s;
    view.x = vw >= WIDTH ? (WIDTH - vw) / 2 : Math.max(0, Math.min(WIDTH - vw, view.x));
    view.y = vh >= HEIGHT ? (HEIGHT - vh) / 2 : Math.max(0, Math.min(HEIGHT - vh, view.y));
  }

  function lookAt(x, y) { view.x = x - W / view.s / 2; view.y = y - H / view.s / 2; clampView(); }

  function resetView() {
    view.s = startScale();
    const st = cur(), s = st && sel && st.sims[sel];
    const p = s && !S.isAway(s) ? S.posAt(s, serverNow()).p : [WIDTH / 2, HEIGHT / 2];
    lookAt(p[0], p[1] - 40);
  }

  function zoomAt(factor, sx, sy) {
    const [hx, hy] = toHouse(sx, sy);
    view.s *= factor;
    clampView();
    view.x = hx - sx / view.s;
    view.y = hy - sy / view.s;
    clampView();
    view.touched = true;
    view.goal = null;
    manualAt = performance.now();
  }

  // Glide over to someone (when you pick them, if they're out of view)
  function centreOn(id) {
    const st = cur(), s = st?.sims[id];
    if (!s || S.isAway(s)) return;
    const [x, y] = S.posAt(s, serverNow()).p;
    view.goal = [x, y - S.CAST[id].height / 2];
    manualAt = -1e9;
  }

  function resize() {
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const first = !W;
    W = rect.width;
    H = rect.height;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    if (first || !view.touched) resetView();
    else clampView();
  }
  const resizer = new ResizeObserver(resize);
  resizer.observe(stage);

  /* ---------- Pointing at things ---------- */

  function poseOf(s, pos) {
    if (pos.moving) return "walk";
    if (s.spot && s.act && (s.act.phase === "do" || s.act.listen)) return SPOTS[s.spot].pose;
    return "stand";
  }

  // The box a person takes up in the house, for tapping them
  function boxOf(id, s, pos, pose) {
    const img = sprites[id], h = S.CAST[id].height, w = img ? (img.width / img.height) * h : h * 0.45;
    const [x, y] = pos.p;
    const art = artFor(id, s, pose);
    if (art) return artBox(art, x, y, pos.face);
    if (pose === "lie") { // lying along the sofa, centred on the spot
      const ex = Math.abs((w / 2) * Math.cos(LIE)) + Math.abs((h / 2) * Math.sin(LIE)), ey = Math.abs((w / 2) * Math.sin(LIE)) + Math.abs((h / 2) * Math.cos(LIE));
      return [x - ex, y - ey, x + ex, y + ey];
    }
    if (pose === "sit" && id !== "sally") return [x - w / 2, y - h * 0.52, x + w / 2, y + 6];
    return [x - w / 2, y - h, x + w / 2, y + 4];
  }

  function peopleNow(st, now) {
    const out = [];
    for (const id of S.present(st)) {
      const s = st.sims[id];
      if (S.isAway(s)) continue;
      const pos = S.posAt(s, now), pose = poseOf(s, pos);
      out.push({ id, s, pos, pose, box: boxOf(id, s, pos, pose) });
    }
    return out.sort((a, b) => a.pos.p[1] - b.pos.p[1]);
  }

  // Bubbles for whoever's out of sight (upstairs, out for a walk, in the loo), in screen pixels
  function awayBubbles(st) {
    const groups = {};
    for (const id of S.present(st)) {
      const s = st.sims[id];
      if (!S.isAway(s) || s.act.k === "arrive") continue;
      (groups[s.act.spot] ||= []).push(id);
    }
    const out = [];
    for (const [spot, ids] of Object.entries(groups)) {
      const base = AWAY_BUBBLE[spot] || [WIDTH / 2, 40];
      ids.forEach((id, i) => {
        let [x, y] = toScreen(base[0], base[1]);
        x += (i - (ids.length - 1) / 2) * 50;
        x = Math.max(30, Math.min(W - 30, x));
        y = Math.max(78, Math.min(H - 30, y));
        out.push({ id, x, y });
      });
    }
    return out;
  }

  function hitTest(sx, sy) {
    const st = cur();
    if (!st) return null;
    for (const b of awayBubbles(st)) if (Math.hypot(sx - b.x, sy - b.y) < 26) return { kind: "sim", id: b.id };
    const [hx, hy] = toHouse(sx, sy), pad = 6 / view.s;
    const people = peopleNow(st, serverNow()).reverse(); // nearest the front first
    for (const p of people) {
      const [x0, y0, x1, y1] = p.box;
      if (hx >= x0 - pad && hx <= x1 + pad && hy >= y0 - pad && hy <= y1 + pad) return { kind: "sim", id: p.id };
    }
    for (const o of OBJECTS) {
      const [x0, y0, x1, y1] = o.box;
      if (hx >= x0 && hx <= x1 && hy >= y0 && hy <= y1) return { kind: "obj", obj: o };
    }
    return null;
  }

  /* ---------- The menu of things to do ---------- */

  let menuFor = null;

  function closeMenu() {
    menuEl.hidden = true;
    menuEl.replaceChildren();
    menuFor = null;
  }

  function tap(sx, sy) {
    const hit = hitTest(sx, sy);
    if (!hit) { closeMenu(); return; }
    const st = cur();
    if (!st || !sel) return;
    if (hit.kind === "sim") {
      if (hit.id === sel) { closeMenu(); return; }
      if (!canOrder(sel)) { select(hit.id); return; } // looking after Sally: just switch
      openMenu(hit, sx, sy);
      return;
    }
    if (!canOrder(sel)) {
      closeMenu();
      toast("Sally's a cat, so she does as she pleases. Tap Josh, Hayley or Edwyn to look after them.");
      return;
    }
    openMenu(hit, sx, sy);
  }

  function menuItems(st, hit) {
    if (hit.kind === "obj") {
      const elf = S.CAST[sel].kind === "elf";
      return (S.MENUS[hit.obj.id] || []).filter(k => (!S.ACTIONS[k].only || S.ACTIONS[k].only === sel) && !(S.ACTIONS[k].invites && S.GUESTS.includes(sel)) && (S.ACTIONS[k].who === "elf") === elf).map(k => {
        const busy = S.busyNow(st, sel, k);
        return { k, label: S.ACTIONS[k].label, icon: S.ACTIONS[k].icon, why: S.whyNot(st, sel, k), note: busy && `${busy}, so ${S.CAST[sel].name} will wait` };
      });
    }
    const tg = hit.id, name = S.CAST[tg].name, kind = S.CAST[tg].kind;
    const items = [];
    for (const [k, a] of Object.entries(S.ACTIONS)) {
      if (!a.social || kind === "elf" || S.CAST[sel].kind === "elf") continue; // (elves don't stop for a chat)
      const fits = tg === "sally" ? a.social === "cat" : a.social === "person" || (a.social === "child" && kind === "child");
      if (fits) items.push({ k, tg, label: `${a.label} ${name}`, icon: a.icon, why: S.whyNot(st, sel, k, tg) });
    }
    if (tg === "sally") items.push({ k: "feed", label: S.ACTIONS.feed.label, icon: S.ACTIONS.feed.icon, why: S.whyNot(st, sel, "feed") });
    items.push({ pick: tg, label: `Look after ${name}`, icon: "👆", why: "" });
    return items;
  }

  function openMenu(hit, sx, sy) {
    const st = cur();
    closeMenu();
    menuFor = hit;
    const title = document.createElement("p");
    title.className = "hl-menu-title";
    const b = document.createElement("b");
    b.textContent = hit.kind === "obj" ? hit.obj.name : S.CAST[hit.id].name;
    const small = document.createElement("span");
    small.textContent = `for ${S.CAST[sel].name}`;
    title.append(b, small);
    const rows = menuItems(st, hit).map(item => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "hl-act";
      btn.disabled = !!item.why;
      const icon = document.createElement("i");
      icon.textContent = item.icon;
      const label = document.createElement("span");
      label.textContent = item.label;
      if (item.why || item.note) {
        const why = document.createElement("small");
        why.textContent = item.why || item.note;
        label.append(why);
      }
      btn.append(icon, label);
      btn.onclick = () => {
        closeMenu();
        if (item.pick) { select(item.pick); return; }
        order(item.k, item.tg);
      };
      return btn;
    });
    if (!rows.length) { toast(`There's nothing for ${S.CAST[sel].name} to do with the ${b.textContent.toLowerCase()}`); menuFor = null; return; }
    menuEl.append(title, ...rows);
    menuEl.hidden = false;
    // Next to where you tapped, but always on screen
    const mw = menuEl.offsetWidth, mh = menuEl.offsetHeight;
    const x = sx + 12 + mw > W - 8 ? sx - 12 - mw : sx + 12;
    const y = Math.min(H - mh - 8, Math.max(8, sy - 20));
    menuEl.style.left = `${Math.max(8, x)}px`;
    menuEl.style.top = `${Math.max(8, y)}px`;
    rows.find(r => !r.disabled)?.focus({ preventScroll: true });
    soft();
  }

  /* ---------- Touch, mouse and wheel ---------- */

  const pointers = new Map();
  let gesture = null, hover = null;
  const local = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  canvas.addEventListener("pointerdown", e => {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* fine */ }
    const [x, y] = local(e);
    pointers.set(e.pointerId, { x, y });
    if (pointers.size === 1) gesture = { kind: "tap", x0: x, y0: y, vx: view.x, vy: view.y };
    else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const mid = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      gesture = { kind: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, s0: view.s, anchor: toHouse(mid[0], mid[1]) };
    }
  });

  canvas.addEventListener("pointermove", e => {
    const [x, y] = local(e);
    if (!pointers.has(e.pointerId)) {
      if (e.pointerType === "mouse") {
        const hit = hitTest(x, y);
        hover = hit ? { hit, x, y } : null;
        canvas.style.cursor = hit ? "pointer" : view.s > fitScale() * 1.02 ? "grab" : "default";
      }
      return;
    }
    pointers.set(e.pointerId, { x, y });
    if (!gesture) return;
    if (gesture.kind === "tap" && Math.hypot(x - gesture.x0, y - gesture.y0) > 8) gesture.kind = "pan";
    if (gesture.kind === "pan") {
      view.x = gesture.vx - (x - gesture.x0) / view.s;
      view.y = gesture.vy - (y - gesture.y0) / view.s;
      clampView();
      view.touched = true;
      view.goal = null;
      manualAt = performance.now();
      closeMenu();
    } else if (gesture.kind === "pinch" && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const mid = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      view.s = gesture.s0 * (Math.hypot(a.x - b.x, a.y - b.y) / gesture.d0);
      clampView();
      view.x = gesture.anchor[0] - mid[0] / view.s;
      view.y = gesture.anchor[1] - mid[1] / view.s;
      clampView();
      view.touched = true;
      view.goal = null;
      manualAt = performance.now();
      closeMenu();
    }
  });

  const endPointer = e => {
    if (!pointers.has(e.pointerId)) return;
    const [x, y] = local(e);
    pointers.delete(e.pointerId);
    if (gesture?.kind === "tap" && e.type === "pointerup") tap(x, y);
    if (!pointers.size) gesture = null;
    else if (gesture?.kind === "pinch") gesture = { kind: "done" };
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") hover = null; });
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    const [x, y] = local(e);
    zoomAt(Math.exp(-e.deltaY * 0.0015), x, y);
  }, { passive: false });

  q(".hl-zoom").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    zoomAt(b.dataset.zoom === "in" ? 1.35 : 1 / 1.35, W / 2, H / 2);
  });

  q(".hl-speed").addEventListener("click", e => {
    const b = e.target.closest("button[data-speed]");
    if (!b) return;
    send({ speed: Number(b.dataset.speed) });
    blip();
  });

  q(".hl-stop").addEventListener("click", () => { if (canOrder(sel)) { send({ s: sel, cancel: "now" }); blip(); } });

  q(".hl-queue").addEventListener("click", e => {
    const b = e.target.closest("button[data-i]");
    if (b && canOrder(sel)) { send({ s: sel, cancel: Number(b.dataset.i) }); blip(); }
  });

  const onKey = e => { if (e.key === "Escape") closeMenu(); };
  addEventListener("keydown", onKey);
  const onOutside = e => { if (!menuEl.hidden && !menuEl.contains(e.target) && e.target !== canvas) closeMenu(); };
  document.addEventListener("pointerdown", onOutside);

  /* ---------- Sounds ---------- */

  const blip = () => tone(520, 780, 0.08, "triangle", 0.045);
  const soft = () => tone(440, 400, 0.05, "triangle", 0.03);
  const chime = () => { tone(660, 990, 0.12, "sine", 0.04); setTimeout(() => tone(880, 1320, 0.16, "sine", 0.03), 110); };

  // The family's own voices. Josh sings in the shower and with his guitar, hums while he potters
  // about the kitchen, and coughs now and then. Hayley chats away, breathes softly as she sleeps,
  // and now and then calls out for Josh when she goes looking for him. Whoever cooks calls everyone
  // for dinner, Edwyn says good morning when he gets up, and Sally meows: now and then, when she's
  // fussed over, and when she wants feeding. Matt says hi as he comes in, and now and again sings
  // (and dances) in the middle of the living room while he's round. Every screen hears them as it sees them start something.
  const SOUNDS = ["josh-sing", "josh-hum", "josh-cough", "josh-dinner", "josh-grandma", "hayley-sleep", "hayley-talk1", "hayley-talk2", "hayley-call", "hayley-dinner",
    "edwyn-morning", "sally-meow", "sally-purr", "sally-hungry", "matt-hi", "matt-sing"];
  const clips = {};
  for (const name of SOUNDS) clips[name] = recording(artUrl(name).replace(".webp", ".mp3"));
  const SINGS = new Set(["shower", "bath", "guitar"]), HUMS = new Set(["cook", "tea", "hands", "fire", "tree", "read"]);
  const voices = {
    josh: { key: null, playing: null, next: performance.now() + 60000 + Math.random() * 60000 },
    hayley: { key: null, playing: null, next: 0, called: -1e9 },
    edwyn: { key: null, playing: null },
    sally: { key: null, playing: null, next: performance.now() + 40000 + Math.random() * 60000 },
    matt: { key: null, playing: null, next: 0 }
  };
  const busyVoice = v => !!v.playing?.h.playing;
  function say(id, name, away, urgent) {
    const v = voices[id], c = clips[name];
    if (!c || !sound?.on) return;
    if (busyVoice(v)) { if (!urgent) return; v.playing.h.stop(); }
    const h = c.play((id === sel ? 0.9 : 0.5) * (away ? 0.6 : 1));
    if (h) v.playing = { name, h };
  }
  const startedDoing = (v, act) => {
    const key = act ? `${act.k}|${act.phase}|${act.st}` : "";
    const was = v.key;
    v.key = key;
    return was === null || was === key ? null : { was: was.split("|"), act };
  };
  function listen(st) {
    const ms = performance.now();
    // Josh
    const js = st.sims.josh, jv = voices.josh, jc = startedDoing(jv, js.act);
    if (jc && js.act?.phase === "do") {
      if (SINGS.has(js.act.k)) say("josh", "josh-sing", S.isAway(js));
      else if (HUMS.has(js.act.k)) say("josh", "josh-hum");
    }
    if (jc && jc.was[0] === "sleep" && js.act?.k !== "sleep") say("josh", "josh-cough"); // first thing in the morning
    if (jc && jc.was[0] === "cook" && jc.was[1] === "do" && st.meals > 0) say("josh", "josh-dinner", false, true);
    if (jc && jc.was[0] === "fetch" && jc.was[1] === "do" && st.sims.edwina) say("josh", "josh-grandma", false, true);
    if (ms > jv.next && st.speed && !S.isAway(js)) { jv.next = ms + 90000 + Math.random() * 90000; say("josh", "josh-cough"); }
    // Hayley
    const hs = st.sims.hayley, hv = voices.hayley, hc = startedDoing(hv, hs.act), act = hs.act;
    const asleep = act && (act.k === "sleep" || act.k === "nap") && act.phase === "do";
    if (hc && act && act.phase === "do" && (S.ACTIONS[act.k]?.social || act.k === "greet")) say("hayley", Math.random() < 0.5 ? "hayley-talk1" : "hayley-talk2");
    // Off to find Josh: sometimes she calls out for him first (not too often)
    if (hc && act && act.phase === "walk" && !act.listen && act.tg === "josh" && S.ACTIONS[act.k]?.social && ms - hv.called > 240000 && Math.random() < 0.5) {
      hv.called = ms;
      say("hayley", "hayley-call");
    }
    if (asleep && st.speed && (hc || ms > hv.next)) { hv.next = ms + 30000 + Math.random() * 40000; say("hayley", "hayley-sleep", act.k === "sleep"); }
    if (hc && hc.was[0] === "cook" && hc.was[1] === "do" && st.meals > 0) say("hayley", "hayley-dinner", false, true);
    // Edwyn
    const es = st.sims.edwyn, ec = startedDoing(voices.edwyn, es.act);
    if (ec && ec.was[0] === "sleep" && es.act?.k !== "sleep") say("edwyn", "edwyn-morning");
    // Sally
    const cs = st.sims.sally, cv = voices.sally, cc = startedDoing(cv, cs.act), cat = cs.act;
    if (cc && cat?.phase === "do" && cat.k === "meow") say("sally", "sally-hungry", false, true);
    else if (cc && cat?.listen && cat.phase === "do") say("sally", "sally-purr", false, true);
    if (ms > cv.next && st.speed && cat?.k !== "catNap") { cv.next = ms + 70000 + Math.random() * 90000; say("sally", "sally-meow"); }
    // Matt (while he's round): hi as he comes in, then a song now and again
    const ms_ = st.sims.matt, mv = voices.matt;
    if (!ms_) { mv.key = null; mv.next = 0; return; }
    const mc = startedDoing(mv, ms_.act);
    if (mc && mc.was[0] === "arrive" && ms_.act?.k === "welcome") say("matt", "matt-hi", false, true);
    if (mc && ms_.act?.k === "sing" && ms_.act.phase === "do") say("matt", "matt-sing", false, true); // (and he dances)
  }
  const joshVoice = () => (busyVoice(voices.josh) && voices.josh.playing.name !== "josh-cough" ? "🎵" : "");
  const mattVoice = () => (busyVoice(voices.matt) && voices.matt.playing.name === "matt-sing" ? "🎵" : "");

  /* ---------- Little messages ---------- */

  function toast(message) {
    const t = document.createElement("div");
    t.className = "hl-toast";
    t.textContent = message;
    toasts.append(t);
    while (toasts.children.length > 3) toasts.firstChild.remove();
    setTimeout(() => t.classList.add("out"), 3800);
    setTimeout(() => t.remove(), 4400);
  }

  /* ---------- The side panel ---------- */

  const familyEl = q(".hl-family"), needsEl = q(".hl-needs"), queueEl = q(".hl-queue");
  const memberBtns = {};
  for (const id of ALL) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "hl-member";
    b.setAttribute("aria-pressed", "false");
    const pic = document.createElement("span");
    pic.className = "hl-pic";
    pic.style.setProperty("--who", S.CAST[id].colour);
    const img = document.createElement("img");
    img.src = artUrl(artOf(id) + "-face");
    img.alt = "";
    const dot = document.createElement("i");
    dot.className = "hl-mooddot";
    pic.append(img, dot);
    const name = document.createElement("span");
    name.className = "hl-mname";
    name.textContent = S.CAST[id].name;
    const pals = document.createElement("span");
    pals.className = "hl-pals";
    b.append(pic, name, pals);
    b.onclick = () => { select(id); centreOn(id); };
    familyEl.append(b);
    memberBtns[id] = { b, dot, pals };
  }

  let needsFor = "", queueKey = "", panelDue = true, lastPanel = 0;
  const needRows = {};
  function buildNeeds(id) {
    needsFor = id;
    const table = S.needsOf(id);
    needsEl.replaceChildren();
    for (const k of Object.keys(needRows)) delete needRows[k];
    for (const [k, def] of Object.entries(table)) {
      const row = document.createElement("div");
      row.className = "hl-need";
      const label = document.createElement("span");
      label.textContent = def.label;
      const bar = document.createElement("span");
      bar.className = "hl-bar-track";
      bar.setAttribute("role", "meter");
      bar.setAttribute("aria-label", def.label);
      bar.setAttribute("aria-valuemin", "0");
      bar.setAttribute("aria-valuemax", "100");
      const fill = document.createElement("i");
      bar.append(fill);
      row.append(label, bar);
      needsEl.append(row);
      needRows[k] = { bar, fill };
    }
  }

  function renderPanel() {
    const st = cur();
    if (!st || !sel) return;
    // Looking after Grandma, and she's gone home: look after someone else
    if (!st.sims[sel]) { sel = null; pickFirst(); return; }
    const s = st.sims[sel], cast = S.CAST[sel];
    if (needsFor !== sel) {
      buildNeeds(sel);
      q(".hl-face").src = artUrl(artOf(sel) + "-face");
      q(".hl-name").textContent = cast.name;
      q(".hl-card").style.setProperty("--who", cast.colour);
      queueKey = "";
    }
    const mood = S.moodOf(s, sel);
    const moodEl = q(".hl-mood");
    moodEl.textContent = mood.text;
    moodEl.style.color = MOOD_COLOUR[mood.level];
    let doing = S.doing(st, sel);
    if (s.act?.by && s.act.by !== myName && !s.act.auto) doing += ` (${s.act.by} asked)`;
    q(".hl-doing").textContent = doing;
    const stopBtn = q(".hl-stop");
    stopBtn.hidden = !canOrder(sel) || !s.act || s.act.k === "potter";
    stopBtn.textContent = s.act && (s.act.k === "sleep" || s.act.k === "nap") && s.act.phase === "do" ? "Wake up" : "Stop";
    for (const [k, row] of Object.entries(needRows)) {
      const v = Math.round(s.needs[k] ?? 0);
      row.fill.style.width = `${v}%`;
      row.bar.dataset.level = v < 30 ? "low" : v < 60 ? "mid" : "good";
      row.bar.setAttribute("aria-valuenow", String(v));
    }
    const key = JSON.stringify(s.queue) + sel;
    if (key !== queueKey) {
      queueKey = key;
      queueEl.replaceChildren(...s.queue.map((job, i) => {
        const li = document.createElement("li");
        const a = S.ACTIONS[job.k];
        const label = document.createElement("span");
        label.textContent = `${a.icon} ${a.label}${a.social && job.tg ? " " + S.CAST[job.tg].name : ""}`;
        if (job.by && job.by !== myName) {
          const by = document.createElement("small");
          by.textContent = ` (${job.by})`;
          label.append(by);
        }
        const x = document.createElement("button");
        x.type = "button";
        x.dataset.i = String(i);
        x.setAttribute("aria-label", `Cancel: ${a.label}`);
        x.textContent = "✕";
        li.append(label, x);
        return li;
      }));
      queueEl.hidden = !s.queue.length;
    }
    // The family: how each of them is, and who's looking after whom
    for (const id of ALL) {
      const m = memberBtns[id];
      m.b.hidden = !st.sims[id];
      if (!st.sims[id]) continue;
      m.b.setAttribute("aria-pressed", String(id === sel));
      m.dot.style.background = MOOD_COLOUR[S.moodOf(st.sims[id], id).level];
      const pals = Object.entries(players).filter(([pid, p]) => pid !== me.id && p && p.s === id);
      const palsKey = pals.map(([pid, p]) => pid + p.c).join();
      if (m.pals.dataset.key !== palsKey) {
        m.pals.dataset.key = palsKey;
        m.pals.replaceChildren(...pals.slice(0, 4).map(([, p]) => {
          const i = document.createElement("i");
          i.style.background = safeColour(p.c);
          i.title = `${cleanName(p.n)} is looking after them too`;
          return i;
        }));
      }
    }
    const meals = st.meals > 0 ? `Dinner's ready: ${st.meals} ${st.meals === 1 ? "plate" : "plates"} on the table.` : "No dinner cooked yet.";
    const bowl = st.bowl > 0 ? "Sally's bowl has food in it." : "Sally's bowl is empty.";
    const fetching = st.sims.josh.act?.k === "fetch" || st.sims.josh.queue.some(j => j.k === "fetch");
    const grandma = st.sims.edwina ? " Grandma's visiting." : fetching ? " Josh is fetching Grandma from the bus." : "";
    const matt = st.sims.matt ? " Matt's round." : st.mattAt ? " Matt's on his way." : "";
    const flood = st.tap ? " The kitchen tap's running and the house is flooding!" : st.water > 0 ? " There's water everywhere: time to mop up." : "";
    q(".hl-house").textContent = `${meals} ${bowl}${grandma}${matt}${flood}`;
    for (const b of q(".hl-speed").querySelectorAll("button")) b.setAttribute("aria-pressed", String(Number(b.dataset.speed) === st.speed));
    const asleep = S.rate(st) > (S.SPEEDS[st.speed] || 0);
    q(".hl-night").hidden = !asleep;
  }

  /* ---------- Drawing ---------- */

  // How dark it is outside: light by day, dusk in the evening, dark at night
  function darkness(clock) {
    const h = S.minuteOfDay(clock) / 60;
    const ramp = (a, b, x) => Math.max(0, Math.min(1, (x - a) / (b - a)));
    return 0.42 * (h >= 12 ? ramp(17.5, 20.5, h) : 1 - ramp(5.5, 7.5, h));
  }

  // Clocks that run at the game's speed (and stop while it's paused), for things that move on the spot
  function pacedClock() {
    let at = 0, ms = 0;
    return (now, pace) => { if (at) ms += Math.min(250, Math.max(0, now - at)) * pace; at = now; return ms; };
  }
  const treadTime = pacedClock(), tvTime = pacedClock();

  function drawPerson(p, now) {
    const { id, pos, pose } = p, img = sprites[id];
    if (!img) return;
    const h = S.CAST[id].height, w = (img.width / img.height) * h;
    const [x, y] = pos.p;
    const art = artFor(id, p.s, pose);
    if (art) {
      const [x0, y0, x1, y1] = artBox(art, x, y, pos.face);
      g.save();
      g.globalAlpha = pos.alpha;
      if (id === "sally") {
        g.fillStyle = "rgba(0, 0, 0, .28)";
        g.beginPath();
        g.ellipse((x0 + x1) / 2, y1 - 2, (x1 - x0) * 0.42, 4, 0, 0, Math.PI * 2);
        g.fill();
      }
      const w = art.img.width * art.scale, h = art.img.height * art.scale;
      g.translate(x, y);
      if (art.rot) g.rotate(art.rot);
      if (pos.face < 0 && !art.still) g.scale(-1, 1);
      g.drawImage(art.img, -art.ax * w, -art.ay * h, w, h);
      g.restore();
      return;
    }
    g.save();
    g.globalAlpha = pos.alpha;
    g.translate(x, y);
    if (pose !== "lie") {
      g.fillStyle = "rgba(0, 0, 0, .3)";
      g.beginPath();
      g.ellipse(0, 0, w * 0.42, Math.max(3, w * 0.13), 0, 0, Math.PI * 2);
      g.fill();
    }
    const strip = WALKS[id];
    if (pose === "walk" && strip?.img) {
      const wk = p.s.walk, gone = wk ? (Math.max(0, (wk.pausedAt || now) - wk.t0) / 1000) * wk.v : 0;
      const across = strip.side?.img && pos.dir && Math.abs(pos.dir[0]) > Math.abs(pos.dir[1]) * 1.1;
      const away = strip.back?.img && pos.dir && pos.dir[1] < -Math.abs(pos.dir[0]) * 0.35;      // up the screen, back to you
      const sneaking = strip.sneak?.img && SNEAKY.has(p.s.act?.k) && p.s.act.phase === "walk";
      const use = across ? strip.side : sneaking ? strip.sneak : away ? strip.back : strip;
      const n = use.frames, cw = use.img.width / n, ch = use.img.height, fw = (cw / ch) * h;
      const frame = Math.floor(gone / STRIDE) % n;
      g.scale((across ? pos.dir[0] : pos.face) < 0 ? -1 : 1, 1);
      g.drawImage(use.img, frame * cw, 0, cw, ch, -fw / 2, -h, fw, h);
      g.restore();
      return;
    }
    // Dancing: Matt while he sings (and to the end of the song if he's still standing there), the elves when they dance
    const dance = DANCE[id];
    if (dance?.img && pose === "stand" && ((dance.acts.includes(p.s.act?.k) && p.s.act.phase === "do") || (id === "matt" && voices[id] && busyVoice(voices[id]) && voices[id].playing.name === "matt-sing"))) {
      const n = dance.frames, cw = dance.img.width / n, ch = dance.img.height, fw = (cw / ch) * h;
      const frame = Math.floor(now / dance.ms) % n;
      g.scale(pos.face < 0 ? -1 : 1, 1);
      g.drawImage(dance.img, frame * cw, 0, cw, ch, -fw / 2, -h, fw, h);
      g.restore();
      return;
    }
    // On the treadmill: walking on the spot, facing the handles (to the left). Side-on walking pictures
    // face that way; anyone with only forward ones walks towards you for now.
    if (p.s.act?.k === "run" && p.s.act.phase === "do" && strip?.img) {
      const st = cur(), pace = (S.SPEEDS[st?.speed] ?? 1) / S.SPEEDS[1];
      const use = strip.side?.img ? strip.side : strip;
      const n = use.frames, cw = use.img.width / n, ch = use.img.height, fw = (cw / ch) * h;
      const frame = Math.floor(((treadTime(now, pace) / 1000) * S.CAST[id].speed) / STRIDE) % n;
      g.scale(-1, 1);
      g.drawImage(use.img, frame * cw, 0, cw, ch, -fw / 2, -h, fw, h);
      g.restore();
      return;
    }
    const doingNow = p.s.act?.phase === "do" ? p.s.act.k : null;
    if (pose === "walk") {
      const steps = (now / 1000) * (S.CAST[id].speed / 34) * Math.PI;
      g.translate(0, -Math.abs(Math.sin(steps)) * h * 0.035);
      g.rotate(Math.sin(steps) * 0.04);
    } else if (doingNow === "splash") {
      g.translate(0, -Math.abs(Math.sin(now / 170)) * h * 0.09); // jumping up and down in it
    } else if (pose === "stand") {
      g.scale(1, 1 + Math.sin(now / 850 + id.length * 2) * 0.008); // breathing
    }
    if (pose === "lie") {
      g.rotate(LIE);
      g.drawImage(img, -w / 2, -h / 2, w, h);
    } else {
      g.scale(pos.face < 0 ? -1 : 1, 1);
      if (pose === "sit" && id !== "sally") {
        const part = id === "edwyn" ? 0.6 : 0.56;
        g.drawImage(img, 0, 0, img.width, img.height * part, -w / 2, -h * part + 4, w, h * part);
      } else if (pose === "sit") {
        g.drawImage(img, -w / 2, -h * 0.9, w, h * 0.9); // a cat sits (or curls up) a little lower
      } else g.drawImage(img, -w / 2, -h, w, h);
    }
    if (doingNow === "mop") drawMop(w, h, now);
    g.restore();
    if (doingNow === "splash") drawSplash(x, y, w, h, now);
  }

  /* ---------- The flood ---------- */

  // Drawing in house pixels
  const houseT = () => [dpr * view.s, 0, 0, dpr * view.s, -view.x * view.s * dpr, -view.y * view.s * dpr];
  // The floor outlines, all turning the same way (so overlapping copies of them add up rather than cancel out)
  const FLOORS = FLOOR.map(poly => (poly.reduce((a, [x, y], i) => { const [nx, ny] = poly[(i + 1) % poly.length]; return a + x * ny - nx * y; }, 0) < 0 ? [...poly].reverse() : poly));
  function floorPath(dy) {
    for (const poly of FLOORS) {
      g.moveTo(poly[0][0], poly[0][1] + dy);
      for (let i = 1; i < poly.length; i++) g.lineTo(poly[i][0], poly[i][1] + dy);
      g.closePath();
    }
  }
  function onFloor(x, y) {
    return FLOORS.some(poly => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    });
  }

  // The water: the floors swept up to its surface (so it laps up the walls and furniture, and you see
  // its depth at the edges of the rooms), with a lighter surface and ripples drifting across it
  function drawWater(d, now) {
    const level = d / S.WATER.deep, t = now / 1000;
    g.save();
    // The body of the water (deeper is murkier)
    g.beginPath();
    for (let o = 0; o < d; o += 1.5) floorPath(-o);
    floorPath(-d);
    g.fillStyle = `rgba(24, 82, 136, ${0.26 + 0.22 * level})`;
    g.fill("nonzero");
    // Its surface: lighter, with a bright edge where it meets the walls
    g.beginPath();
    floorPath(-d);
    g.fillStyle = "rgba(150, 210, 245, 0.14)";
    g.fill("nonzero");
    g.strokeStyle = "rgba(210, 240, 255, 0.55)";
    g.lineWidth = 1.3;
    g.stroke();
    g.clip("nonzero");
    // Ripples drifting across, and the odd glint
    g.beginPath();
    for (let yy = 130; yy < HEIGHT + 30; yy += 16) {
      for (let xx = ((yy / 16) % 2) * 22 - 60; xx < WIDTH; xx += 44) {
        const ox = xx + Math.sin(t * 0.9 + yy * 0.07) * 12, oy = yy - d + Math.sin(t * 1.6 + xx * 0.04) * 2.2;
        g.moveTo(ox, oy);
        g.quadraticCurveTo(ox + 8, oy - 3.2, ox + 16, oy);
      }
    }
    g.strokeStyle = "rgba(225, 245, 255, 0.42)";
    g.lineWidth = 1.1;
    g.stroke();
    g.fillStyle = "rgba(255, 255, 255, 0.55)";
    for (let i = 0; i < 26; i++) {
      const gx = (i * 397 + t * 9) % WIDTH, gy = 140 + ((i * 211) % 540) - d, a = Math.max(0, Math.sin(t * 2.2 + i * 1.7));
      g.globalAlpha = a * 0.8;
      g.fillRect(gx, gy, 5, 1.4);
    }
    g.restore();
  }

  // Standing or walking on the floor (not up on a shelf, sitting down, or fading through a doorway)
  function inWater(p) {
    if (p.pose !== "stand" && p.pose !== "walk") return false;
    if (p.pos.alpha < 1 || (p.s.spot && SPOTS[p.s.spot]?.hop)) return false;
    return onFloor(p.pos.p[0], p.pos.p[1]);
  }

  // Someone wading: drawn on a scratch canvas, tinted below the waterline, then copied in, with ripples round them
  const wet = document.createElement("canvas"), wg = wet.getContext("2d");
  function drawWading(p, now, d) {
    if (wet.width !== canvas.width || wet.height !== canvas.height) { wet.width = canvas.width; wet.height = canvas.height; }
    const [x, y] = p.pos.p, [bx0, by0, bx1, by1] = p.box, pad = 34, t = houseT();
    const cx0 = Math.max(0, Math.floor(t[0] * (bx0 - pad) + t[4])), cy0 = Math.max(0, Math.floor(t[3] * (by0 - pad) + t[5]));
    const cx1 = Math.min(wet.width, Math.ceil(t[0] * (bx1 + pad) + t[4])), cy1 = Math.min(wet.height, Math.ceil(t[3] * (by1 + pad) + t[5]));
    if (cx1 <= cx0 || cy1 <= cy0) return;
    wg.setTransform(1, 0, 0, 1, 0, 0);
    wg.clearRect(cx0, cy0, cx1 - cx0, cy1 - cy0);
    wg.setTransform(...t);
    const main = g;
    g = wg;
    try { drawPerson(p, now); } finally { g = main; }
    wg.save();
    wg.globalCompositeOperation = "source-atop";
    wg.fillStyle = "rgba(38, 104, 160, 0.62)";
    wg.fillRect(bx0 - pad, y - d, bx1 - bx0 + 2 * pad, d + pad);
    wg.restore();
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(wet, cx0, cy0, cx1 - cx0, cy1 - cy0, cx0, cy0, cx1 - cx0, cy1 - cy0);
    g.restore();
    const r = (bx1 - bx0) * 0.5 * (1 + Math.sin(now / 300 + x) * 0.08);
    g.save();
    g.globalAlpha = 0.7;
    g.strokeStyle = "rgba(220, 245, 255, .8)";
    g.lineWidth = 1.2;
    g.beginPath();
    g.ellipse(x, y - d, r * 0.55, r * 0.18, 0, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }

  // A mop, swishing from side to side (in the person's own drawing space: feet at 0, facing right)
  function drawMop(w, h, now) {
    const swing = Math.sin(now / 260) * w * 0.35, hx = w * 0.3, hy = -h * 0.5, fx = w * 0.62 + swing, fy = -2;
    g.strokeStyle = "#8a5a2b";
    g.lineWidth = Math.max(2, w * 0.07);
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(hx, hy);
    g.lineTo(fx, fy - 6);
    g.stroke();
    g.fillStyle = "#d9d4c7";
    g.beginPath();
    g.ellipse(fx, fy - 3, w * 0.22, w * 0.08, 0, 0, Math.PI * 2);
    g.fill();
  }

  // Drops flying up around someone splashing about
  function drawSplash(x, y, w, h, now) {
    g.save();
    for (let i = 0; i < 7; i++) {
      const t = (now / 700 + i / 7) % 1, side = i % 2 ? 1 : -1;
      g.globalAlpha = 0.8 * (1 - t);
      g.fillStyle = "#cfeeff";
      g.beginPath();
      g.arc(x + side * (w * 0.2 + t * w * 0.5) * (0.6 + (i % 3) * 0.2), y - Math.sin(t * Math.PI) * h * 0.4 - 4, 2.2, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  function roundRect(x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  // A bubble over someone's head: what they're thinking (a need) or doing (an activity)
  function bubble(x, y, icon, kind, alpha = 1) {
    const r = kind === "think" ? 15 : 13;
    g.save();
    g.globalAlpha = alpha;
    g.fillStyle = "rgba(255, 249, 238, .96)";
    g.strokeStyle = "rgba(70, 45, 30, .45)";
    g.lineWidth = 1.2;
    if (kind === "think") {
      for (const [dx, dy, rr] of [[-9, 10, 4.5], [-14, 18, 2.6]]) {
        g.beginPath(); g.arc(x + dx, y + dy, rr, 0, Math.PI * 2); g.fill(); g.stroke();
      }
      g.beginPath(); g.arc(x, y - r + 4, r + 2, 0, Math.PI * 2); g.fill(); g.stroke();
    } else if (kind === "say") {
      roundRect(x - r - 3, y - 2 * r, 2 * r + 6, 2 * r - 2, 9);
      g.fill(); g.stroke();
      g.beginPath(); g.moveTo(x - 4, y - 3); g.lineTo(x + 2, y + 5); g.lineTo(x + 5, y - 3); g.closePath(); g.fill();
    } else {
      g.beginPath(); g.arc(x, y - r, r, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    g.font = `${Math.round(r * 1.15)}px ${EMOJI}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#000";
    g.fillText(icon, x, kind === "say" ? y - r - 1 : y - r + (kind === "think" ? 4 : 1));
    g.restore();
  }

  function lowestNeed(s, id) {
    let worst = null;
    for (const [k, v] of Object.entries(s.needs)) if (v < 25 && (!worst || v < worst[1])) worst = [k, v];
    return worst && (id === "sally" ? CAT_NEED_ICON : NEED_ICON)[worst[0]];
  }

  // Name tags, nudged down where two would overlap
  function drawTags(tags) {
    const placed = [];
    for (const t of tags.sort((a, b) => a.y - b.y)) {
      g.font = `${t.strong ? 800 : 700} 12px ${UI_FONT}`;
      t.w = g.measureText(t.name).width + 14;
      for (let tries = 0; tries < 4; tries++) {
        const clash = placed.find(o => Math.abs(o.x - t.x) < (o.w + t.w) / 2 + 2 && Math.abs(o.y - t.y) < 19);
        if (!clash) break;
        t.y = clash.y + 19;
      }
      placed.push(t);
      nameTag(t.x, t.y, t.name, t.colour, t.strong);
    }
  }

  function nameTag(x, y, name, colour, strong) {
    g.save();
    g.font = `${strong ? 800 : 700} 12px ${UI_FONT}`;
    const tw = g.measureText(name).width;
    roundRect(x - tw / 2 - 7, y, tw + 14, 18, 9);
    g.fillStyle = strong ? "rgba(32, 22, 16, .88)" : "rgba(32, 22, 16, .6)";
    g.fill();
    if (strong) { g.strokeStyle = colour; g.lineWidth = 1.5; g.stroke(); }
    g.fillStyle = strong ? "#fff6ea" : "rgba(255, 246, 234, .85)";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(name, x, y + 9.5);
    g.restore();
  }

  function draw(now) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#0b0908";
    g.fillRect(0, 0, W, H);
    const st = cur();
    if (!houseImg || !st) return;
    loading.hidden = true;
    g.setTransform(...houseT());
    g.drawImage(houseImg, 0, 0, WIDTH, HEIGHT);
    const deep = (st.water || 0) * S.WATER.deep;
    if (deep > 0.2) drawWater(deep, now);

    const people = peopleNow(st, now);
    // A glowing ring under whoever I'm looking after
    const mine = people.find(p => p.id === sel);
    if (mine) {
      const img = sprites[mine.id], h = S.CAST[mine.id].height, w = img ? (img.width / img.height) * h : 40;
      const pulse = 1 + Math.sin(now / 300) * 0.05;
      g.save();
      g.globalAlpha = mine.pos.alpha;
      g.strokeStyle = S.CAST[mine.id].colour;
      g.fillStyle = S.CAST[mine.id].colour + "33";
      g.lineWidth = 2.5 / view.s;
      g.beginPath();
      g.ellipse(mine.pos.p[0], mine.pos.p[1] + 1, w * 0.62 * pulse, w * 0.22 * pulse, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.restore();
    }
    for (const p of people) {
      if (deep > 0.2 && inWater(p)) drawWading(p, now, deep);
      else drawPerson(p, now);
    }

    // Night falls over everything in the house
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dark = darkness(clockNow(now));
    if (dark > 0.005) {
      g.fillStyle = `rgba(10, 14, 44, ${dark})`;
      g.fillRect(0, 0, W, H);
    }

    // The TV glows with the video while anyone's watching (drawn after nightfall, as it gives off its own light)
    const watching = S.present(st).some(id => st.sims[id].act?.k === "tv" && st.sims[id].act.phase === "do");
    if (watching && TV.img) {
      const pace = (S.SPEEDS[st.speed] ?? 1) / S.SPEEDS[1];
      const k = Math.floor(tvTime(now, pace) / TV.ms) % TV.frames;
      const [x0, y0] = TV.tl;
      g.setTransform(dpr * view.s, 0, 0, dpr * view.s, -view.x * view.s * dpr, -view.y * view.s * dpr);
      g.transform((TV.tr[0] - x0) / TV.fw, (TV.tr[1] - y0) / TV.fw, (TV.bl[0] - x0) / TV.fh, (TV.bl[1] - y0) / TV.fh, x0, y0);
      g.drawImage(TV.img, (k % TV.cols) * TV.fw, Math.floor(k / TV.cols) * TV.fh, TV.fw, TV.fh, 0, 0, TV.fw, TV.fh);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // Names, and what everyone's thinking about or doing
    const showNames = view.s > 0.42, tags = [];
    for (const p of people) {
      const [x0, y0, x1] = p.box, cx = (x0 + x1) / 2;
      const [sx, sy] = toScreen(cx, p.pos.p[1]);
      const [, top] = toScreen(cx, y0);
      if (showNames || p.id === sel) tags.push({ x: sx, y: sy + 4, name: S.CAST[p.id].name, colour: S.CAST[p.id].colour, strong: p.id === sel });
      // Other players looking after this one: a dot each in their colour
      const pals = Object.entries(players).filter(([pid, pl]) => pid !== me.id && pl && pl.s === p.id);
      pals.slice(0, 4).forEach(([, pl], i) => {
        g.fillStyle = safeColour(pl.c);
        g.beginPath();
        g.arc(sx - (pals.length - 1) * 5 + i * 10, sy + 28, 4, 0, Math.PI * 2);
        g.fill();
      });
      const act = p.s.act, low = lowestNeed(p.s, p.id);
      const bob = Math.sin(now / 400 + p.id.length) * 2;
      if (low && (!act || act.phase !== "do" || Math.floor(now / 2200) % 2 === 0)) bubble(sx + 10, top - 8 + bob, low, "think", p.pos.alpha);
      else if (act && act.k !== "potter" && act.k !== "catSit") {
        const icon = S.iconOf(act);
        if (!icon) continue;
        const social = S.ACTIONS[act.k]?.social || act.k === "greet" || act.k === "welcome";
        if (act.phase === "do" && social) {
          // Conversations: the two of them take turns
          const turn = Math.floor(now / 1300) % 2 === (act.listen || act.k === "welcome" ? 1 : 0);
          if (turn) bubble(sx + 6, top - 6 + bob, icon, "say", p.pos.alpha);
        } else if (act.phase === "do" || act.listen) bubble(sx + 8, top - 6 + bob, act.k === "catNap" || act.k === "nap" ? "💤" : icon, "do", p.pos.alpha);
        else bubble(sx + 8, top - 6 + bob, icon, "do", 0.55 * p.pos.alpha);
      }
    }

    // Whoever's out of sight: a little picture of them, and what they're up to
    for (const [who, voice] of [["josh", joshVoice], ["matt", mattVoice]]) {
      const p = people.find(p => p.id === who), tune = p && voice();
      if (!tune) continue;
      const [x0, y0] = toScreen(p.box[0], p.box[1]);
      bubble(x0 - 4, y0 + 4 + Math.sin(now / 250) * 3, tune, "do", p.pos.alpha);
    }

    for (const b of awayBubbles(st)) {
      const s = st.sims[b.id], face = faces[b.id];
      g.save();
      g.beginPath();
      g.arc(b.x, b.y, 22, 0, Math.PI * 2);
      g.fillStyle = "#fff6ea";
      g.fill();
      if (face) {
        g.save();
        g.beginPath();
        g.arc(b.x, b.y, 19, 0, Math.PI * 2);
        g.clip();
        g.drawImage(face, b.x - 19, b.y - 19, 38, 38);
        g.restore();
      }
      g.lineWidth = b.id === sel ? 3.5 : 2;
      g.strokeStyle = b.id === sel ? S.CAST[b.id].colour : "rgba(70, 45, 30, .6)";
      g.beginPath();
      g.arc(b.x, b.y, 21, 0, Math.PI * 2);
      g.stroke();
      g.restore();
      bubble(b.x + 18, b.y + 22, S.iconOf(s.act), "do");
      if (showNames || b.id === sel) tags.push({ x: b.x, y: b.y + 25, name: S.CAST[b.id].name, colour: S.CAST[b.id].colour, strong: b.id === sel });
    }
    drawTags(tags);

    // What's under the mouse
    if (hover && menuEl.hidden) {
      const label = hover.hit.kind === "obj" ? hover.hit.obj.name : S.CAST[hover.hit.id].name;
      g.save();
      g.font = `700 13px ${UI_FONT}`;
      const tw = g.measureText(label).width;
      const x = Math.min(W - tw - 20, hover.x + 14), y = Math.max(4, hover.y - 30);
      roundRect(x, y, tw + 16, 22, 7);
      g.fillStyle = "rgba(32, 22, 16, .9)";
      g.fill();
      g.fillStyle = "#fff6ea";
      g.textBaseline = "middle";
      g.fillText(label, x + 8, y + 11.5);
      g.restore();
    }
  }

  /* ---------- Every frame ---------- */

  let raf = 0, lastFrame = performance.now(), shownMinute = -1;
  const timeEl = q(".hl-time"), dayEl = q(".hl-day");
  const frame = ms => {
    if (stopped) return;
    const dt = Math.min(0.1, (ms - lastFrame) / 1000);
    lastFrame = ms;
    const now = serverNow();
    try {
      if (!W) resize();
      // Keep an eye on whoever I'm looking after: glide towards them, or keep them in view as they move
      const st = cur();
      if (st && sel && !st.sims[sel]) { sel = null; pickFirst(); } // Grandma went home while I was looking after her
      if (st && sel && W && st.sims[sel]) {
        if (view.goal) {
          const tx = view.goal[0] - W / view.s / 2, ty = view.goal[1] - H / view.s / 2, k = Math.min(1, dt * 6);
          const ox = view.x, oy = view.y;
          view.x += (tx - view.x) * k;
          view.y += (ty - view.y) * k;
          clampView();
          if (Math.hypot(view.x - ox, view.y - oy) < 0.3) view.goal = null;
        } else if (performance.now() - manualAt > 4000 && !S.isAway(st.sims[sel])) {
          const p = S.posAt(st.sims[sel], now).p;
          const [sx, sy] = toScreen(p[0], p[1] - S.CAST[sel].height / 2);
          const mx = W * 0.18, my = H * 0.2;
          const dx = sx < mx ? sx - mx : sx > W - mx ? sx - (W - mx) : 0;
          const dy = sy < my ? sy - my : sy > H - my ? sy - (H - my) : 0;
          if (dx || dy) {
            view.x += (dx / view.s) * Math.min(1, dt * 3);
            view.y += (dy / view.s) * Math.min(1, dt * 3);
            clampView();
          }
        }
      }
      if (st) listen(st);
      draw(now);
      if (st) {
        const clock = clockNow(now), minute = Math.floor(clock);
        if (minute !== shownMinute) {
          shownMinute = minute;
          timeEl.textContent = S.clockText(clock);
          dayEl.textContent = `Day ${S.dayOf(clock)}`;
        }
      }
      if (panelDue || ms - lastPanel > 250) {
        panelDue = false;
        lastPanel = ms;
        renderPanel();
      }
    } catch (err) { console.error(err); }
    raf = requestAnimationFrame(frame);
  };
  // The room's household: read it back whenever it changes (registered last, as it can answer straight away)
  unsubs.push(onValue(gameRef, snap => {
    latest = snap.val() || {};
    players = latest.players && typeof latest.players === "object" ? latest.players : {};
    if (!hosting) shown = decodeState(latest, serverNow());
    readLog(latest.log);
    if (!ready) {
      ready = true;
      pickFirst();
    }
    panelDue = true;
  }));
  raf = requestAnimationFrame(frame);

  /* ---------- For automated tests ---------- */

  const debug = {
    voice: id => (voices[id]?.playing ? { name: voices[id].playing.name, playing: busyVoice(voices[id]) } : null),
    state: () => {
      const st = cur();
      if (!st) return null;
      const now = serverNow();
      return {
        host: hosting, selected: sel, clock: clockNow(now), speed: st.speed, rate: S.rate(st), meals: st.meals, bowl: st.bowl, tap: !!st.tap, water: st.water || 0,
        sims: Object.fromEntries(S.present(st).map(id => {
          const s = st.sims[id];
          return [id, { p: S.posAt(s, now).p.slice(), act: s.act ? { ...s.act } : null, queue: s.queue.map(j => j.k), needs: { ...s.needs }, away: S.isAway(s), doing: S.doing(st, id), spot: s.spot }];
        }))
      };
    },
    select: id => select(id),
    order: (k, tg) => order(k, tg),
    // Where a point in the house is on the page, for clicking it
    screen: (x, y) => { const r = canvas.getBoundingClientRect(); const [sx, sy] = toScreen(x, y); return [r.left + sx, r.top + sy]; },
    menu: () => (menuEl.hidden ? null : { title: q(".hl-menu-title b")?.textContent, items: [...menuEl.querySelectorAll(".hl-act")].map(b => ({ label: b.querySelector("span").firstChild.textContent, off: b.disabled, why: b.querySelector("small")?.textContent || "" })) }),
    view: () => ({ s: view.s, x: view.x, y: view.y, W, H, fit: fitScale() }),
    objects: () => OBJECTS.map(o => ({ id: o.id, box: o.box.slice() })),
    bubbles: () => { const st = cur(), r = canvas.getBoundingClientRect(); return st ? awayBubbles(st).map(b => ({ id: b.id, x: r.left + b.x, y: r.top + b.y })) : []; },
    // Host only: set someone's needs, or the cat food, to try things out
    setNeeds: (id, needs) => { if (!hosting) return false; Object.assign(state.sims[id].needs, needs); save(serverNow(), true); return true; },
    setHouse: changes => { if (!hosting) return false; Object.assign(state, changes); save(serverNow(), true); return true; },
    setClock: minutes => { if (!hosting) return false; state.clock = minutes; save(serverNow(), true); return true; }
  };
  window.__hl = debug;

  return {
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      clearInterval(hostTimer);
      stopHosting();
      unsubs.forEach(unsub => unsub());
      resizer.disconnect();
      removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onOutside);
      onDisconnect(myRef).cancel().catch(() => {});
      remove(myRef).catch(() => {});
      for (const v of Object.values(voices)) v.playing?.h.stop();
      if (window.__hl === debug) delete window.__hl;
      mount.replaceChildren();
    }
  };
}
