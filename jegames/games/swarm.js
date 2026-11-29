// Sky Swarm: a co-op arcade shooter. Everyone in the room defends against the same alien swarm.
//
// How the multiplayer works:
// - One player is the "host": the person who has been in the room longest and has the tab open.
//   The host moves the swarm, drops the bombs, starts each new wave and calls game over.
//   Everything lives in the database, so if the host leaves, the next player carries on seamlessly.
// - Each player moves their own ship and fires their own shots. When a shot hits an alien,
//   the database decides who hit it first, so two players can never both score the same alien.
// - Each player checks for bombs hitting their own ship.
//
// Database layout, under rooms/<CODE>/game:
//   status     "playing" or "over"
//   wave       wave number, from 1
//   formation  { x, y, dir, step }   where the swarm is
//   dead       { alienIndex: playerId } aliens that have been shot
//   bombs      { id: { x, y, t } }    each bomb's start point and start time
//   ships      { playerId: { x, lives, score, inv, shot, name, colour } }
//   over       { score, wave, reason } the final result
import { child, set, update, remove, onValue, onDisconnect, runTransaction } from "../firebase.js";
import { safeColour, num, cleanName } from "../util.js";

const W = 480, H = 640;                  // the game area, in game pixels
const COLS = 8, ROWS = 5, COUNT = COLS * ROWS;
const PX = 3;                            // each art pixel is 3 game pixels
const CW = 46, CH = 38;                  // spacing between aliens
const IW = 9 * PX, IH = 8 * PX;          // alien size
const START_X = Math.round((W - ((COLS - 1) * CW + IW)) / 2), START_Y = 90;
const STEP_X = 8, STEP_Y = 18, EDGE = 10;
const SHIP_Y = 596, SHIP_W = 9 * PX, SHIP_H = 6 * PX, SHIP_SPEED = 270;
const SHOT_SPEED = 580, INVADE_Y = 570;
const START_LIVES = 3, RECOVER_MS = 2000;
const ROW_POINTS = [30, 20, 20, 10, 10];
const ROW_COLOURS = ["#ff6bd6", "#a48bff", "#a48bff", "#5ee6ff", "#5ee6ff"];
const ROW_ART = [0, 1, 1, 2, 2];

// Original pixel-art aliens, two animation frames each ("#" is a pixel)
const art = s => s.trim().split("\n").map(row => row.trim());
export const SPRITES = [
  [art(`
    ...###...
    .#######.
    ##.###.##
    #########
    #########
    .#.#.#.#.
    #..#.#..#
    .#.....#.`), art(`
    ...###...
    .#######.
    ##.###.##
    #########
    #########
    .#.#.#.#.
    .#.#.#.#.
    #.#...#.#`)],
  [art(`
    ...###...
    ..#####..
    .#.#.#.#.
    #########
    .##...##.
    ..#...#..
    .#.....#.
    .........`), art(`
    ...###...
    ..#####..
    .#.#.#.#.
    #########
    .##...##.
    .#.....#.
    #.......#
    .........`)],
  [art(`
    #.......#
    ##.....##
    ###.#.###
    #########
    .##.#.##.
    ..#####..
    ...#.#...
    .........`), art(`
    .........
    #.......#
    ##.#.#.##
    #########
    #########
    .#.###.#.
    ..#...#..
    .........`)]
];
const SHIP_ART = art(`
  ....#....
  ...###...
  ...###...
  .#######.
  #########
  ##.###.##`);

const freshFormation = wave => ({ x: START_X, y: START_Y + Math.min(wave - 1, 4) * 12, dir: 1, step: 0 });

export default {
  id: "swarm",
  name: "Sky Swarm",
  blurb: "Co-op arcade shooter. Hold the line together against waves of alien raiders.",
  players: "Any number of players",
  lobbyWatch: ["status", "wave"],
  lobbyLine: (info, people, list) => (info.status === "playing" && info.wave ? `${list(people)} on wave ${info.wave | 0}` : `Playing now: ${list(people)}`),
  icon: SPRITES[0][0],
  accent: ROW_COLOURS[0],
  newState: () => ({ status: "playing", wave: 1, formation: freshFormation(1), dead: null, bombs: null, ships: null, over: null }),
  start
};

// Pixel art is drawn once per colour, then reused every frame
const spriteCache = new Map();
function sprite(rows, colour) {
  const key = rows.join("|") + colour;
  let c = spriteCache.get(key);
  if (!c) {
    c = document.createElement("canvas");
    c.width = rows[0].length * PX;
    c.height = rows.length * PX;
    const x = c.getContext("2d");
    x.fillStyle = colour;
    rows.forEach((row, y) => [...row].forEach((ch, i) => { if (ch === "#") x.fillRect(i * PX, y * PX, PX, PX); }));
    spriteCache.set(key, c);
  }
  return c;
}

const ARROW = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="currentColor"/></svg>`;
const TEMPLATE = `
  <div class="stage">
    <canvas aria-label="Sky Swarm. Move your ship and shoot the aliens before they reach the ground."></canvas>
    <div class="overlay" hidden>
      <h2>Game over</h2>
      <p class="reason"></p>
      <dl class="final">
        <div><dt>Team score</dt><dd class="fs">0</dd></div>
        <div><dt>Wave reached</dt><dd class="fw">1</dd></div>
        <div><dt>Room best</dt><dd class="fb">0</dd></div>
      </dl>
      <div class="row">
        <button class="btn primary again">Play again</button>
        <button class="btn back">Back to lobby</button>
      </div>
    </div>
  </div>
  <ul class="chips" aria-label="Players"></ul>
  <div class="pad">
    <button class="ctl left" aria-label="Move left">${ARROW("M16 5v14L6 12z")}</button>
    <button class="ctl fire">FIRE</button>
    <button class="ctl right" aria-label="Move right">${ARROW("M8 5v14l10-7z")}</button>
  </div>
  <p class="hint">
    <span class="keys">Move with the arrow keys or A and D. Fire with space.</span>
    <span class="touch">Touch and drag on the game to move. You fire while your finger is down.</span>
  </p>`;

function start({ gameRef, bestRef, me, serverNow, getMembers, mount, sound, exit }) {
  mount.innerHTML = TEMPLATE;
  const q = s => mount.querySelector(s);
  const canvas = q("canvas"), g = canvas.getContext("2d");
  canvas.width = W * 2;   // drawn at double resolution so it stays sharp on phones
  canvas.height = H * 2;
  g.setTransform(2, 0, 0, 2, 0, 0);
  g.imageSmoothingEnabled = false;
  document.fonts?.load("12px 'Press Start 2P'").catch(() => {});

  const shipRef = child(gameRef, "ships/" + me.id);

  // Shared state, mirrored from the database
  let status = null, wave = 1, formation = freshFormation(1);
  let dead = {}, bombs = {}, ships = {}, over = null, best = null;

  // My own ship and shot
  let mine = null, myShot = null, sentX = -1, sentAt = 0;
  const claimed = new Set(); // aliens I've hit, hidden straight away while the database confirms
  const spent = new Set();   // bombs that have already hit someone

  // Visual-only state
  const smoothX = {}, prevLives = {}, particles = [], boomed = new Set(), stars = makeStars();
  let banner = { text: "Wave 1", until: performance.now() + 1600 };
  let firstDead = true, lastStep = -1;

  // Host timers
  let nextStep = 0, nextBomb = 0;

  /* ---------- Listen to the database ---------- */

  const unsubs = [];
  const listen = (path, fn) => unsubs.push(onValue(child(gameRef, path), snap => fn(snap.val())));

  listen("status", v => {
    if (status === "over" && v === "playing") { newRound(); showBanner("Wave 1"); } // someone pressed Play again
    status = v;
    syncMine();
    showOverlay();
  });
  listen("wave", v => {
    v = (v | 0) || 1;
    if (v !== wave) {
      wave = v;
      newRound();
      if (status === "playing") { showBanner("Wave " + v); sound.wave(); }
    }
  });
  listen("formation", v => {
    if (!v) return;
    formation = { x: num(v.x, START_X), y: num(v.y, START_Y), dir: v.dir < 0 ? -1 : 1, step: v.step | 0 };
    if (formation.step !== lastStep) {
      if (lastStep >= 0 && formation.step > 0 && status === "playing") sound.step(formation.step);
      lastStep = formation.step;
    }
  });
  listen("dead", v => {
    const next = v || {};
    if (!firstDead) for (const i in next) if (!dead[i]) explode(+i);
    firstDead = false;
    dead = next;
  });
  listen("bombs", v => { bombs = v || {}; });
  listen("ships", v => {
    ships = v || {};
    for (const id in ships) {
      const lives = ships[id].lives | 0;
      if (id !== me.id && prevLives[id] > lives) {
        burst(num(smoothX[id], num(ships[id].x, W / 2)), SHIP_Y, safeColour(ships[id].colour), 22);
        sound.hurt();
      }
      prevLives[id] = lives;
    }
    syncMine();
    renderChips();
  });
  listen("over", v => { over = v; showOverlay(); });
  unsubs.push(onValue(bestRef, snap => { best = snap.val(); showOverlay(); }));

  // Keep my local ship in step with the database, and add my ship if I'm not in the game yet
  function syncMine() {
    const s = ships[me.id];
    if (s) {
      if (!mine) mine = { x: num(s.x, W / 2), lives: s.lives | 0, score: s.score | 0, inv: num(s.inv) };
      else { mine.lives = s.lives | 0; mine.score = s.score | 0; mine.inv = num(s.inv); }
    } else if (status === "playing") {
      mine = mine || { x: W / 2, lives: START_LIVES, score: 0, inv: 0 };
      onDisconnect(shipRef).remove(); // the server removes my ship if I close the tab
      set(shipRef, { x: Math.round(mine.x), lives: mine.lives, score: mine.score, inv: 0, name: me.name, colour: me.colour });
    }
  }

  function newRound() {
    claimed.clear(); spent.clear(); boomed.clear();
    myShot = null;
    nextStep = 0; nextBomb = 0;
  }

  /* ---------- Host: runs the swarm for everyone ---------- */

  function isHost() {
    const m = getMembers();
    const here = Object.keys(m).filter(id => m[id] && !m[id].away);
    const pool = here.length ? here : Object.keys(m);
    pool.sort((a, b) => num(m[a].joined) - num(m[b].joined) || (a < b ? -1 : 1));
    return pool[0] === me.id;
  }

  const alive = () => { const out = []; for (let i = 0; i < COUNT; i++) if (!dead[i] && !claimed.has(i)) out.push(i); return out; };
  const stepGap = n => Math.max(45, (70 + 560 * n / COUNT) * Math.pow(0.88, wave - 1));
  const bombSpeed = () => 170 + 15 * (wave - 1);
  const bombY = (b, now) => num(b.y) + bombSpeed() * (now - num(b.t)) / 1000;
  const shotY = (s, now) => num(s.y) - SHOT_SPEED * (now - num(s.t)) / 1000;
  const teamScore = () => Object.keys(ships).reduce((sum, id) => sum + (id === me.id && mine ? mine.score : ships[id].score | 0), 0);

  function hostTick() {
    if (status !== "playing" || !isHost()) { nextStep = 0; nextBomb = 0; return; }
    const now = serverNow();
    const living = alive();

    // Whole swarm destroyed: next wave, and anyone who was knocked out comes back with one life
    if (!living.length) {
      const changes = { wave: wave + 1, formation: freshFormation(wave + 1), dead: null, bombs: null };
      for (const id in ships) if ((ships[id].lives | 0) <= 0) changes[`ships/${id}/lives`] = 1;
      dead = {};
      update(gameRef, changes);
      nextStep = now + 1500;
      nextBomb = now + 2000;
      return;
    }

    // Everyone is out of lives
    const ids = Object.keys(ships);
    if (ids.length && ids.every(id => (ships[id].lives | 0) <= 0)) return finish("shot");

    // Move the swarm one step: sideways, or down and turn round at the edges
    if (!nextStep) nextStep = now + stepGap(living.length);
    if (now >= nextStep) {
      let { x, y, dir, step } = formation;
      let minC = COLS, maxC = -1, maxR = -1;
      for (const i of living) {
        const c = i % COLS, r = (i / COLS) | 0;
        minC = Math.min(minC, c); maxC = Math.max(maxC, c); maxR = Math.max(maxR, r);
      }
      const left = x + minC * CW + dir * STEP_X, right = x + maxC * CW + IW + dir * STEP_X;
      if (left < EDGE || right > W - EDGE) { y += STEP_Y; dir = -dir; } else x += dir * STEP_X;
      formation = { x, y, dir, step: step + 1 };
      update(gameRef, { formation });
      if (y + maxR * CH + IH >= INVADE_Y) return finish("invaded");
      nextStep = now + stepGap(living.length);
    }

    // Tidy away bombs that have fallen off the bottom
    const gone = {};
    for (const id in bombs) if (bombY(bombs[id], now) > H + 20) gone["bombs/" + id] = null;
    if (Object.keys(gone).length) update(gameRef, gone);

    // Drop a bomb from the lowest alien in a random column. More players means more bombs.
    const players = Math.max(1, ids.length);
    if (!nextBomb) nextBomb = now + 900;
    if (now >= nextBomb && Object.keys(bombs).length < Math.min(10, 2 + wave + players)) {
      const lowest = {};
      for (const i of living) { const c = i % COLS; if (!(c in lowest) || i > lowest[c]) lowest[c] = i; }
      const picks = Object.values(lowest);
      const i = picks[Math.floor(Math.random() * picks.length)];
      const c = i % COLS, r = (i / COLS) | 0;
      update(gameRef, {
        ["bombs/" + Math.random().toString(36).slice(2, 10)]: {
          x: Math.round(formation.x + c * CW + IW / 2), y: Math.round(formation.y + r * CH + IH), t: now
        }
      });
      const gap = Math.max(280, 1000 - 90 * (wave - 1)) / (1 + 0.3 * (players - 1));
      nextBomb = now + gap * (0.6 + Math.random() * 0.8);
    }
  }

  function finish(reason) {
    status = "over";
    const score = teamScore();
    update(gameRef, { status: "over", over: { score, wave, reason }, bombs: null });
    runTransaction(bestRef, cur => (!cur || score > (cur.score | 0) ? { score, wave } : undefined)).catch(() => {});
  }

  function restart() {
    const reset = {};
    for (const id in ships) {
      const s = ships[id];
      reset[id] = { x: Math.round(num(s.x, W / 2)), lives: START_LIVES, score: 0, inv: 0, name: cleanName(s.name), colour: safeColour(s.colour) };
    }
    update(gameRef, { status: "playing", wave: 1, formation: freshFormation(1), dead: null, bombs: null, over: null, ships: reset });
  }

  const hostTimer = setInterval(hostTick, 50);

  /* ---------- Controls ---------- */

  const keys = { left: false, right: false, fire: false };
  let dragX = null;
  const KEYMAP = { ArrowLeft: "left", a: "left", A: "left", ArrowRight: "right", d: "right", D: "right", " ": "fire", ArrowUp: "fire", w: "fire", W: "fire" };
  const keyHandler = down => e => {
    const k = KEYMAP[e.key];
    if (!k || e.target?.closest?.("input, textarea")) return;
    keys[k] = down;
    e.preventDefault();
  };
  const onKeyDown = keyHandler(true), onKeyUp = keyHandler(false);
  addEventListener("keydown", onKeyDown);
  addEventListener("keyup", onKeyUp);
  const onBlur = () => { keys.left = keys.right = keys.fire = false; dragX = null; };
  addEventListener("blur", onBlur);

  function holdButton(button, k) {
    button.addEventListener("pointerdown", e => { e.preventDefault(); keys[k] = true; button.setPointerCapture?.(e.pointerId); });
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) button.addEventListener(t, () => { keys[k] = false; });
    button.addEventListener("contextmenu", e => e.preventDefault());
  }
  holdButton(q(".left"), "left");
  holdButton(q(".right"), "right");
  holdButton(q(".fire"), "fire");

  // Touch or click and drag on the game: the ship follows your finger and keeps firing
  const toGameX = e => { const r = canvas.getBoundingClientRect(); return (e.clientX - r.left) / r.width * W; };
  canvas.addEventListener("pointerdown", e => { dragX = toGameX(e); canvas.setPointerCapture?.(e.pointerId); });
  canvas.addEventListener("pointermove", e => { if (dragX !== null) dragX = toGameX(e); });
  for (const t of ["pointerup", "pointercancel"]) canvas.addEventListener(t, () => { dragX = null; });
  canvas.addEventListener("contextmenu", e => e.preventDefault());

  q(".again").onclick = restart;
  q(".back").onclick = exit;

  /* ---------- My ship, every frame ---------- */

  function play(dt, now) {
    if (!mine || mine.lives <= 0) { if (myShot) clearShot(); return; }

    // Move
    let dir = (keys.left ? -1 : 0) + (keys.right ? 1 : 0);
    let x = mine.x + dir * SHIP_SPEED * dt;
    if (!dir && dragX !== null) {
      const step = SHIP_SPEED * dt;
      x = mine.x + Math.max(-step, Math.min(step, dragX - mine.x));
    }
    mine.x = Math.max(SHIP_W / 2 + 4, Math.min(W - SHIP_W / 2 - 4, x));
    if (Math.abs(mine.x - sentX) >= 1 && now - sentAt > 66) {
      sentX = mine.x; sentAt = now;
      update(shipRef, { x: Math.round(mine.x) });
    }

    // Fire: one shot on screen at a time
    if ((keys.fire || dragX !== null) && !myShot) {
      myShot = { x: Math.round(mine.x), y: SHIP_Y - SHIP_H / 2 - 10, t: now };
      update(shipRef, { shot: myShot });
      sound.shoot();
    }

    // My shot: did it hit an alien, or leave the screen?
    if (myShot) {
      const y = shotY(myShot, now);
      const hit = y < 34 ? -1 : alienAt(myShot.x, y);
      if (y < 34) clearShot();
      else if (hit >= 0) { claim(hit); clearShot(); }
    }

    // Bombs: did one hit my ship?
    if (now > mine.inv) {
      for (const id in bombs) {
        if (spent.has(id)) continue;
        const b = bombs[id], y = bombY(b, now);
        if (Math.abs(num(b.x) - mine.x) < SHIP_W / 2 && y + 10 > SHIP_Y - SHIP_H / 2 && y < SHIP_Y + SHIP_H / 2) {
          spent.add(id);
          remove(child(gameRef, "bombs/" + id));
          mine.lives -= 1;
          mine.inv = now + RECOVER_MS;
          update(shipRef, { lives: mine.lives, inv: mine.inv });
          burst(mine.x, SHIP_Y, me.colour, 26);
          sound.hurt();
          break;
        }
      }
    }
  }

  function clearShot() {
    myShot = null;
    update(shipRef, { shot: null });
  }

  function alienAt(x, y) {
    for (let i = 0; i < COUNT; i++) {
      if (dead[i] || claimed.has(i)) continue;
      const ax = formation.x + (i % COLS) * CW, ay = formation.y + ((i / COLS) | 0) * CH;
      if (x >= ax - 1 && x <= ax + IW + 1 && y <= ay + IH && y + 10 >= ay) return i;
    }
    return -1;
  }

  // Ask the database for this alien. Only the first player to claim it gets the points.
  function claim(i) {
    claimed.add(i);
    explode(i);
    runTransaction(child(gameRef, "dead/" + i), cur => (cur ? undefined : me.id))
      .then(result => {
        if (result.committed && mine && status === "playing") {
          mine.score += ROW_POINTS[(i / COLS) | 0];
          update(shipRef, { score: mine.score });
        }
      })
      .catch(() => {});
  }

  /* ---------- Drawing ---------- */

  function explode(i) {
    if (boomed.has(i)) return;
    boomed.add(i);
    const r = (i / COLS) | 0, c = i % COLS;
    burst(formation.x + c * CW + IW / 2, formation.y + r * CH + IH / 2, ROW_COLOURS[r], 16);
    sound.pop();
  }

  function burst(x, y, colour, n) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, speed = 40 + Math.random() * 160;
      particles.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: 0.35 + Math.random() * 0.35, colour });
    }
  }

  function showBanner(text) { banner = { text, until: performance.now() + 1600 }; }

  function smooth(id, target, dt) {
    const cur = smoothX[id] ?? target;
    const next = cur + (target - cur) * Math.min(1, dt * 14);
    smoothX[id] = next;
    return next;
  }

  function draw(now, dt) {
    g.fillStyle = "#070814";
    g.fillRect(0, 0, W, H);

    for (const s of stars) {
      s.y += s.v * dt;
      if (s.y > H) { s.y = 0; s.x = Math.random() * W; }
      g.fillStyle = s.colour;
      g.fillRect(s.x, s.y, s.size, s.size);
    }

    g.fillStyle = "#1c2547";
    g.fillRect(0, SHIP_Y + 16, W, 2);

    // The swarm
    const frame = formation.step % 2;
    for (let i = 0; i < COUNT; i++) {
      if (dead[i] || claimed.has(i)) continue;
      const r = (i / COLS) | 0, c = i % COLS;
      g.drawImage(sprite(SPRITES[ROW_ART[r]][frame], ROW_COLOURS[r]), formation.x + c * CW, formation.y + r * CH);
    }

    // Bombs: little zigzags
    g.fillStyle = "#ffd166";
    for (const id in bombs) {
      if (spent.has(id)) continue;
      const b = bombs[id], y = bombY(b, now), x = num(b.x);
      if (y > H || y < 0) continue;
      const wobble = ((y / 8) | 0) % 2 ? 1.5 : -1.5;
      g.fillRect(x - 1.5 + wobble, y, 3, 5);
      g.fillRect(x - 1.5 - wobble, y + 5, 3, 5);
    }

    // Ships, their shots and their names
    g.textAlign = "center";
    for (const id in ships) {
      const s = ships[id], isMe = id === me.id, colour = safeColour(s.colour);
      const x = isMe && mine ? mine.x : smooth(id, num(s.x, W / 2), dt);
      const lives = isMe && mine ? mine.lives : s.lives | 0;
      const inv = isMe && mine ? mine.inv : num(s.inv);
      const shot = isMe ? myShot : s.shot;
      if (shot && typeof shot === "object") {
        const y = shotY(shot, now);
        if (y > 30 && y < H) { g.fillStyle = colour; g.fillRect(num(shot.x) - 1.5, y, 3, 10); }
      }
      if (lives > 0 && now < inv && Math.floor(now / 110) % 2) continue; // blink while recovering
      g.globalAlpha = lives > 0 ? 1 : 0.25;
      g.drawImage(sprite(SHIP_ART, colour), x - SHIP_W / 2, SHIP_Y - SHIP_H / 2);
      g.font = "600 12px 'Chakra Petch', sans-serif";
      g.fillStyle = isMe ? "#ffffff" : "#8d93b8";
      g.fillText(cleanName(s.name), x, SHIP_Y + 34);
      g.globalAlpha = 1;
    }

    // Explosions
    for (let k = particles.length - 1; k >= 0; k--) {
      const p = particles[k];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(k, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      g.globalAlpha = Math.min(1, p.life * 3);
      g.fillStyle = p.colour;
      g.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
    }
    g.globalAlpha = 1;

    // Scoreboard along the top
    g.font = "12px 'Press Start 2P', monospace";
    g.fillStyle = "#eef1ff";
    g.textAlign = "left";
    g.fillText("WAVE " + wave, 14, 28);
    g.textAlign = "center";
    g.fillText("SCORE " + teamScore(), W / 2, 28);
    g.textAlign = "right";
    g.fillStyle = "#8d93b8";
    g.fillText("BEST " + (best?.score | 0), W - 14, 28);

    if (status === "playing") {
      g.textAlign = "center";
      if (performance.now() < banner.until) {
        g.font = "20px 'Press Start 2P', monospace";
        g.fillStyle = "#ffd166";
        g.fillText(banner.text, W / 2, H / 2 + 40);
      }
      if (mine && mine.lives <= 0) {
        g.font = "600 15px 'Chakra Petch', sans-serif";
        g.fillStyle = "#ff8aa0";
        g.fillText("You're out. You'll be back next wave.", W / 2, H / 2 + 80);
      }
    }
  }

  function showOverlay() {
    const overlay = q(".overlay");
    overlay.hidden = status !== "over";
    if (overlay.hidden) return;
    q(".reason").textContent = over?.reason === "invaded" ? "The swarm reached the ground." : "Every ship was shot down.";
    q(".fs").textContent = over?.score | 0;
    q(".fw").textContent = (over?.wave | 0) || wave;
    q(".fb").textContent = best?.score | 0;
  }

  let chipsKey = "";
  function renderChips() {
    const ids = Object.keys(ships).sort((a, b) => (ships[b].score | 0) - (ships[a].score | 0));
    const key = ids.map(id => [id, ships[id].name, ships[id].colour, ships[id].score | 0, ships[id].lives | 0].join(":")).join("|");
    if (key === chipsKey) return;
    chipsKey = key;
    q(".chips").replaceChildren(...ids.map(id => {
      const s = ships[id], lives = Math.max(0, s.lives | 0);
      const li = document.createElement("li");
      const dot = document.createElement("i");
      dot.style.background = safeColour(s.colour);
      const name = document.createElement("span");
      name.textContent = cleanName(s.name) + (id === me.id ? " (you)" : "");
      const score = document.createElement("b");
      score.textContent = s.score | 0;
      const pips = document.createElement("span");
      pips.className = "lives";
      pips.setAttribute("aria-label", lives === 1 ? "1 life" : `${lives} lives`);
      if (lives) for (let k = 0; k < Math.min(lives, 5); k++) pips.append(document.createElement("em"));
      else pips.textContent = "out";
      li.append(dot, name, score, pips);
      return li;
    }));
  }

  /* ---------- Main loop ---------- */

  let last = performance.now();
  let raf = requestAnimationFrame(function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    const now = serverNow();
    if (status === "playing") play(dt, now);
    draw(now, dt);
    raf = requestAnimationFrame(frame);
  });

  return {
    stop() {
      cancelAnimationFrame(raf);
      clearInterval(hostTimer);
      unsubs.forEach(unsub => unsub());
      removeEventListener("keydown", onKeyDown);
      removeEventListener("keyup", onKeyUp);
      removeEventListener("blur", onBlur);
      onDisconnect(shipRef).cancel().catch(() => {});
      remove(shipRef).catch(() => {});
      mount.replaceChildren();
    }
  };
}

function makeStars() {
  return Array.from({ length: 70 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    v: 8 + Math.random() * 30,
    size: Math.random() < 0.15 ? 2 : 1,
    colour: Math.random() < 0.5 ? "#3a4170" : "#6a71a8"
  }));
}
