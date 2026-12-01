// Notefall: notes fall down four lanes, and you hit each one as it reaches the line to play the
// tune. Miss a note and it doesn't sound. Two players each take one part of the same song (a melody
// and a bass line, or the two voices of a round) and play it together; the computer plays any part
// nobody takes, and anyone else in the game can listen in.
//
// How two devices play together: the song starts at the same moment everywhere (a shared server
// clock). You judge your own taps and share each result. Everyone hears the other part on time
// while that player is hitting their notes, and it drops out when they start missing.
//
// Database layout, under rooms/<CODE>/games/notefall:
//   status        "pick" (choosing a song) or "play"
//   song, slow    the chosen song, and whether to play it at a relaxed tempo
//   seats/<0|1>   who's taking each part: { mid: member id, tok: tab id, n: name, c: colour }
//   run           the current play-through: { id, at: when the first beat lands (server ms), song, slow, players: { 0, 1 } }
//   res/<run>/<part>/<note>   each note's result: 2 perfect, 1 good, 0 missed
// Room records live at rooms/<CODE>/best/notefall/<song>: { acc, names, t }
import { child, get, update, set, onValue, onChildAdded, runTransaction } from "../../firebase.js";
import { safeColour, num, cleanName } from "../../util.js";
import { audioContext } from "../../sound.js";
import { SONGS, LANES, compile, difficulty, songById } from "./songs.js";
import { createSynth } from "./audio.js";

const art = s => s.trim().split("\n").map(row => row.trim());
const ICON = art(`
  .....#######
  .....#######
  .....#.....#
  .....#.....#
  .....#.....#
  .....#.....#
  ..####..####
  .#####.#####
  .#####.#####
  ..###...###.`);

const KEYS = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3, ArrowLeft: 0, ArrowDown: 1, ArrowUp: 2, ArrowRight: 3 };
const KEY_LABELS = ["D", "F", "J", "K"];
const LANE_COLOURS = ["#ff6bd6", "#5ee6ff", "#ffd166", "#7cf29a"];
const LEAD = 2.2;          // seconds a note takes to fall to the line
const START_DELAY = 3800;  // ms from pressing Start to the first beat
const PIXEL = '"Press Start 2P", monospace';
const TEXT = 'Nunito, system-ui, -apple-system, "Segoe UI", sans-serif';

const seatFor = me => ({ mid: me.id, tok: me.token || me.id, n: cleanName(me.name), c: safeColour(me.colour) });
const seatOf = v => (v && typeof v === "object" && typeof v.tok === "string" ? { mid: String(v.mid || ""), tok: v.tok, n: cleanName(v.n), c: safeColour(v.c) } : null);
const both = v => [seatOf(v?.[0]), seatOf(v?.[1])];
const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const grade = acc => (acc >= 95 ? "S" : acc >= 85 ? "A" : acc >= 70 ? "B" : acc >= 50 ? "C" : "D");

// Score: 100 for a perfect hit, 60 for a good one, multiplied up as your run of hits grows
export function tally(results) {
  let score = 0, combo = 0, best = 0, perfect = 0, good = 0, miss = 0;
  for (const j of results) {
    if (j > 0) {
      combo++;
      best = Math.max(best, combo);
      score += (j === 2 ? 100 : 60) * Math.min(4, 1 + Math.floor((combo - 1) / 10));
      j === 2 ? perfect++ : good++;
    } else { combo = 0; miss++; }
  }
  const total = perfect + good + miss;
  return { score, combo, best, perfect, good, miss, acc: total ? Math.round(((perfect + good * 0.6) / total) * 100) : 0 };
}

export default {
  id: "notefall",
  name: "Notefall",
  blurb: "Notes fall down four lanes: hit each one on the line to play the tune. Two players each play one part of the song together.",
  players: "1 or 2 players, and others can listen",
  lobbyWatch: ["status", "song", "seats"],
  lobbyLine: (info, people, list) => {
    const names = both(info.seats).filter(Boolean).map(s => s.n);
    const title = songById(info.song).title;
    if (info.status === "play") return `${list(names.length ? names : people)} ${(names.length || people.length) > 1 ? "are" : "is"} playing ${title}`;
    return `${list(people)} ${people.length > 1 ? "are" : "is"} choosing a song`;
  },
  bestLine: best => {
    const latest = Object.entries(best || {}).filter(([, b]) => b && typeof b === "object").sort((a, b) => num(b[1].t) - num(a[1].t))[0];
    return latest ? `Latest record: ${songById(latest[0]).title}, ${num(latest[1].acc) | 0}% by ${cleanName(latest[1].names)}` : "";
  },
  icon: ICON,
  accent: "#b48cff",
  newState: me => ({ status: "pick", song: SONGS[0].id, slow: false, seats: { 0: seatFor(me) }, run: null, res: null }),
  start
};

const TEMPLATE = `
  <div class="nf">
    <div class="nf-stage">
      <canvas aria-label="Notefall: notes fall down four lanes. Tap or press D, F, J or K as each one reaches the line."></canvas>
      <button class="btn small nf-stop" type="button" hidden>Stop</button>
      <button class="btn primary nf-wake" type="button" hidden>Tap to hear the music</button>
      <div class="nf-sheet nf-pick" hidden>
        <h2>Choose a song</h2>
        <div class="nf-parts"></div>
        <div class="nf-songs" role="listbox" aria-label="Songs"></div>
        <div class="nf-go">
          <label class="nf-slow"><input type="checkbox"> Relaxed tempo</label>
          <button class="btn primary nf-start" type="button">Start</button>
        </div>
        <p class="nf-hint" role="status"></p>
      </div>
      <div class="nf-sheet nf-results" hidden>
        <h2 class="nf-res-title"></h2>
        <p class="nf-res-sub"></p>
        <div class="nf-res-parts"></div>
        <div class="row">
          <button class="btn primary nf-again" type="button">Play again</button>
          <button class="btn nf-choose" type="button">Choose another song</button>
        </div>
      </div>
    </div>
    <p class="hint nf-help">
      <span class="keys">Press D, F, J and K (or the arrow keys) as notes reach the line.</span>
      <span class="touch">Tap the lane as each note reaches the line.</span>
    </p>
  </div>`;

function start({ gameRef, bestRef, me, serverNow, getMembers, mount, sound }) {
  mount.innerHTML = TEMPLATE;
  const q = s => mount.querySelector(s);
  const stage = q(".nf-stage"), canvas = q("canvas"), g = canvas.getContext("2d");
  const myTok = me.token || me.id;
  const touchUI = matchMedia("(pointer: coarse)").matches;
  let autoplay = null; // tests only
  document.activeElement?.blur?.();

  /* ---------- Shared state ---------- */

  let status = "pick", songId = SONGS[0].id, slow = false, seats = [null, null], runData = null, best = {};
  let play = null; // the song being played here: see beginRun
  const unsubs = [];
  const listen = (path, fn) => unsubs.push(onValue(child(gameRef, path), snap => fn(snap.val())));
  const present = mid => !!mid && !!getMembers()[mid];
  const seatHere = i => (seats[i] && present(seats[i].mid) ? seats[i] : null);
  const mySeat = () => seats.findIndex(s => s && s.tok === myTok);


  /* ---------- Sound ---------- */

  let ctx = null, synth = null;
  function audio() {
    if (!ctx) { ctx = audioContext(); if (ctx) synth = createSynth(ctx); }
    if (ctx && ctx.state !== "running") ctx.resume?.().catch(() => {});
    return ctx;
  }
  const heard = () => !!ctx && ctx.state === "running";

  /* ---------- Playing a song ---------- */

  // Song time in seconds (0 = the first beat), from a performance.now() reading
  let clockBase = 0;
  const syncClock = () => { clockBase = serverNow() - performance.now(); };
  const songTime = perf => (perf + clockBase - num(play.at)) / 1000;

  function beginRun(r) {
    endRun();
    syncClock();
    const c = compile(songById(r.song), !!r.slow);
    const players = both(r.players);
    play = {
      id: r.id, at: num(r.at), c, players,
      mine: players.findIndex(p => p && p.tok === myTok),
      res: c.parts.map(p => new Int8Array(p.notes.length).fill(-1)),
      cursor: 0, sched: [0, 0], ticks: 0, combo: 0, fx: [], pressed: new Set(), sounded: [0, 0], saved: false, unsubs: []
    };
    // Everyone's results for this song (your own too, so a refresh carries on where you were)
    for (const part of [0, 1]) {
      play.unsubs.push(onChildAdded(child(gameRef, `res/${r.id}/${part}`), snap => {
        const i = Number(snap.key), j = snap.val() | 0, p = play;
        if (!p || p.id !== r.id || !(i >= 0 && i < p.res[part].length) || p.res[part][i] !== -1) return;
        p.res[part][i] = Math.max(0, Math.min(2, j));
        if (part !== p.mine) flash(part, p.c.parts[part].notes[i].lane, j);
        if (ended()) render();
      }));
    }
    if (play.mine >= 0) {
      if (players[play.mine].mid !== me.id) update(gameRef, { [`run/players/${play.mine}/mid`]: me.id });
      // Back in the middle of a song (after a refresh): pick up your results before going on
      if (songTime(performance.now()) > -1) {
        const p = play;
        p.loading = true;
        get(child(gameRef, `res/${r.id}/${p.mine}`)).then(snap => {
          const v = snap.val() || {};
          for (const [k, j] of Object.entries(v)) { const i = Number(k); if (i >= 0 && i < p.res[p.mine].length && j !== null) p.res[p.mine][i] = Math.max(0, Math.min(2, j | 0)); }
          while (p.cursor < p.res[p.mine].length && p.res[p.mine][p.cursor] !== -1) p.cursor++;
        }).catch(() => {}).finally(() => { p.loading = false; });
      }
    }
  }

  function endRun() {
    if (!play) return;
    play.unsubs.forEach(u => u());
    play = null;
  }

  // A part is played by the computer if nobody took it, or its player has left
  const autoPart = p => !play.players[p] || !present(play.players[p].mid);

  function windows() {
    const k = play && play.c.slow ? 1.2 : 1;
    return { perfect: 0.06 * k, good: 0.13 * k, late: 0.16 * k };
  }

  // A tap on a lane: did it hit a note?
  function press(lane, perf) {
    audio();
    if (!play || play.mine < 0 || ended()) return;
    play.pressed.add(lane);
    setTimeout(() => play?.pressed.delete(lane), 110);
    const t = songTime(perf), part = play.c.parts[play.mine], res = play.res[play.mine], W = windows();
    let hit = -1;
    for (let i = play.cursor; i < part.notes.length; i++) {
      const n = part.notes[i];
      if (n.t - t > W.good) break;
      if (res[i] === -1 && n.lane === lane && Math.abs(n.t - t) <= W.good) { hit = i; break; }
    }
    if (hit < 0) { if (heard() && sound.on) synth.thud(); return; }
    const n = part.notes[hit];
    judge(hit, Math.abs(n.t - t) <= W.perfect ? 2 : 1);
    if (heard()) { synth.note(part.inst, n.freq, ctx.currentTime, n.len, 1); play.sounded[play.mine]++; }
  }

  function judge(i, j) {
    const p = play;
    p.res[p.mine][i] = j;
    p.combo = j ? p.combo + 1 : 0;
    while (p.cursor < p.res[p.mine].length && p.res[p.mine][p.cursor] !== -1) p.cursor++;
    flash(p.mine, p.c.parts[p.mine].notes[i].lane, j);
    update(gameRef, { [`res/${p.id}/${p.mine}/${i}`]: j }).catch(() => {});
  }

  function flash(part, lane, j) {
    play.fx.push({ part, lane, j, at: performance.now() });
    if (play.fx.length > 40) play.fx.shift();
  }

  // Notes that went past the line without a tap
  function sweep(t) {
    const p = play, W = windows();
    if (p.mine >= 0 && !p.loading) {
      const notes = p.c.parts[p.mine].notes, res = p.res[p.mine];
      for (let i = p.cursor; i < notes.length && notes[i].t < t - W.late; i++) if (res[i] === -1) judge(i, 0);
    }
    // The computer's part (or a part whose player left) always hits
    for (const part of [0, 1]) {
      if (part === p.mine || p.players[part]) continue;
      const notes = p.c.parts[part].notes, res = p.res[part];
      for (const n of notes) {
        if (n.t > t) break;
        if (res[n.i] === -1) { res[n.i] = 2; if (t - n.t < 0.5) flash(part, n.lane, 2); }
      }
    }
  }

  // Will the other part's next note sound? Yes if its player hit it, or (if we haven't heard yet)
  // if they've been hitting their recent notes
  function partSounds(part, i) {
    if (autoPart(part)) return true;
    const res = play.res[part];
    if (res[i] !== -1) return res[i] > 0;
    let known = 0, hits = 0;
    for (let k = i - 1; k >= 0 && known < 4 && i - k < 12; k--) if (res[k] !== -1) { known++; if (res[k] > 0) hits++; }
    return known === 0 || hits * 2 >= known;
  }

  // Schedule the other part's notes (and the count-in) a moment ahead, on the audio clock
  function schedule() {
    if (!play || !heard() || !sound.on) return;
    const t = songTime(performance.now()), now = ctx.currentTime, ahead = 0.15, c = play.c;
    while (play.ticks < c.count) {
      const at = -(c.count - play.ticks) * c.beat;
      if (at > t + ahead) break;
      play.ticks++;
      if (at > t - 0.05) synth.tick(now + (at - t), play.ticks === 1);
    }
    for (const part of [0, 1]) {
      if (part === play.mine) continue;
      const notes = c.parts[part].notes;
      while (play.sched[part] < notes.length && notes[play.sched[part]].t <= t + ahead) {
        const n = notes[play.sched[part]++];
        if (n.t < t - 0.05 || !partSounds(part, n.i)) continue;
        synth.note(c.parts[part].inst, n.freq, now + (n.t - t), n.len, play.mine >= 0 ? 0.8 : 1);
        play.sounded[part]++;
      }
    }
  }
  const scheduler = setInterval(() => { try { schedule(); } catch (err) { console.error(err); } }, 25);

  const ended = () => !!play && songTime(performance.now()) > play.c.end + 1.2;

  /* ---------- Starting, stopping and seats ---------- */

  function takePart(i) {
    audio();
    runTransaction(child(gameRef, "seats"), cur => {
      const s = both(cur);
      if (s[i] && s[i].tok !== myTok && present(s[i].mid)) return; // someone's already playing it
      const next = { 0: s[0], 1: s[1] };
      for (const k of [0, 1]) if (next[k]?.tok === myTok) next[k] = null;
      next[i] = seatFor(me);
      return next;
    }).catch(() => {});
  }
  const leavePart = i => { if (seats[i]?.tok === myTok) set(child(gameRef, `seats/${i}`), null); };

  function startSong() {
    audio();
    const players = [seatHere(0), seatHere(1)];
    if (!players[0] && !players[1]) return hint("Take a part first, then press Start.");
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    update(gameRef, { status: "play", res: null, run: { id, at: Math.round(serverNow() + START_DELAY), song: songId, slow, players: { 0: players[0], 1: players[1] } } });
  }
  const backToSongs = () => update(gameRef, { status: "pick", run: null, res: null });

  /* ---------- The song list (DOM) ---------- */

  let hintText = "", hintTimer = null;
  function hint(text) {
    hintText = text;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hintText = ""; render(); }, 4000);
    render();
  }

  let pickKey = "";
  function renderPick() {
    const song = songById(songId), mine = mySeat();
    const key = JSON.stringify([songId, slow, seats.map(s => s && [s.tok, s.n, s.c, present(s.mid)]), mine, best[songId]?.acc, hintText]);
    if (key === pickKey) return;
    pickKey = key;
    const parts = q(".nf-parts");
    parts.replaceChildren(...[0, 1].map(i => {
      const box = document.createElement("div"), who = seatHere(i);
      box.className = "nf-part" + (seats[i]?.tok === myTok ? " mine" : "");
      const label = document.createElement("p");
      label.className = "nf-part-label";
      label.textContent = `Part ${i + 1}: ${song.parts[i].label} (${difficulty(song, i)})`;
      const name = document.createElement("p");
      name.className = "nf-part-who";
      if (who) {
        const dot = document.createElement("i");
        dot.style.background = who.c;
        name.append(dot, who.tok === myTok ? `${who.n} (you)` : who.n);
      } else name.textContent = seats[i] ? `${seats[i].n} has left: the computer will play it` : "The computer will play this part";
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn small";
      if (who && who.tok === myTok) { b.textContent = "Just listen"; b.onclick = () => leavePart(i); }
      else if (who) { b.textContent = "Taken"; b.disabled = true; }
      else { b.textContent = "Play this part"; b.classList.add("primary"); b.onclick = () => takePart(i); }
      box.append(label, name, b);
      return box;
    }));
    q(".nf-songs").replaceChildren(...SONGS.map(s => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "nf-song" + (s.id === songId ? " on" : "");
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", String(s.id === songId));
      const c = compile(s), title = document.createElement("b"), by = document.createElement("span"), info = document.createElement("span");
      title.textContent = s.title;
      by.textContent = s.by;
      info.textContent = `${s.parts.map((p, i) => `${p.label} ${difficulty(s, i).toLowerCase()}`).join(" · ")} · ${fmtTime(c.end)}`;
      b.append(title, by, info);
      if (best[s.id]) {
        const rec = document.createElement("em");
        rec.textContent = `Room record ${num(best[s.id].acc) | 0}%`;
        b.append(rec);
      }
      b.onclick = () => { audio(); update(gameRef, { song: s.id }); };
      return b;
    }));
    const box = q(".nf-slow input");
    box.checked = slow;
    q(".nf-hint").textContent = hintText || (seatHere(0) || seatHere(1)
      ? `${[seatHere(0), seatHere(1)].filter(Boolean).length === 2 ? "Both parts are taken." : "Nobody on the other part? The computer plays it."} Anyone can press Start.`
      : "Take a part to play it, or just listen while others play.");
  }

  function renderResults() {
    const p = play, song = p.c.song;
    const rows = [], humans = [];
    q(".nf-res-title").textContent = song.title;
    for (const part of [0, 1]) {
      const who = p.players[part];
      if (!who) continue;
      const r = tally([...p.res[part]].map(j => (j < 0 ? 0 : j)));
      humans.push({ who, r });
      const row = document.createElement("div");
      row.className = "nf-res-part";
      const head = document.createElement("p"), big = document.createElement("p"), detail = document.createElement("p");
      head.className = "nf-res-who";
      const dot = document.createElement("i");
      dot.style.background = who.c;
      head.append(dot, `${who.n}: ${song.parts[part].label}`);
      big.className = "nf-res-grade";
      big.textContent = `${grade(r.acc)}  ${r.acc}%`;
      detail.className = "nf-res-detail";
      detail.textContent = `${r.perfect} perfect · ${r.good} good · ${r.miss} missed · best run ${r.best} · score ${r.score.toLocaleString("en-GB")}`;
      row.append(head, big, detail);
      rows.push(row);
    }
    q(".nf-res-parts").replaceChildren(...rows);
    const together = humans.length ? Math.round(humans.reduce((a, h) => a + h.r.acc, 0) / humans.length) : 0;
    const record = best[song.id] ? num(best[song.id].acc) | 0 : -1;
    q(".nf-res-sub").textContent = humans.length > 1
      ? `Together: ${together}%${together > record ? ". A new room record!" : record >= 0 ? `. Room record: ${record}%` : ""}`
      : humans.length ? `${together > record ? "A new room record!" : record >= 0 ? `Room record: ${record}%` : ""}` : "Nobody played this time.";
    // Save a new room record (once, by the first player on the list who's still here)
    const writer = [0, 1].map(i => p.players[i]).find(w => w && present(w.mid));
    if (!p.saved && humans.length && writer && writer.tok === myTok) {
      p.saved = true;
      const names = humans.map(h => h.who.n).join(" and ");
      runTransaction(child(bestRef, song.id), cur => (cur && num(cur.acc) >= together ? undefined : { acc: together, names, t: Date.now() })).catch(() => {});
    }
  }

  function render() {
    const picking = status === "pick" || !play;
    q(".nf-pick").hidden = !picking;
    q(".nf-stop").hidden = picking || ended() || play?.mine < 0;
    if (picking) renderPick();
    const done = !picking && ended();
    q(".nf-results").hidden = !done;
    if (done) renderResults();
  }

  q(".nf-start").onclick = startSong;
  q(".nf-slow input").onchange = e => { audio(); update(gameRef, { slow: e.target.checked }); };
  q(".nf-stop").onclick = e => { e.currentTarget.blur(); backToSongs(); };
  q(".nf-again").onclick = startSong;
  q(".nf-choose").onclick = backToSongs;
  q(".nf-wake").onclick = () => { audio(); q(".nf-wake").hidden = true; };

  /* ---------- Controls ---------- */

  const onKey = e => {
    if (e.target?.closest?.("input, textarea, select") || !(e.code in KEYS)) return;
    if (play && !ended()) e.preventDefault();
    if (e.repeat) return;
    press(KEYS[e.code], e.timeStamp || performance.now());
  };
  addEventListener("keydown", onKey);

  // Taps: work out which lane of your part was touched
  let layout = null;
  canvas.addEventListener("pointerdown", e => {
    audio();
    if (!layout || !play || play.mine < 0) return;
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, h = layout.ways[play.mine];
    if (x < h.x || x > h.x + h.w) return;
    e.preventDefault();
    press(Math.min(LANES - 1, Math.floor(((x - h.x) / h.w) * LANES)), e.timeStamp || performance.now());
  });
  canvas.addEventListener("contextmenu", e => e.preventDefault());

  /* ---------- Drawing ---------- */

  function rounded(x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  function text(str, x, y, size, colour, align = "center", font = TEXT, weight = 700) {
    g.font = `${weight} ${size}px ${font}`;
    g.textAlign = align;
    g.textBaseline = "middle";
    g.fillStyle = colour;
    g.fillText(str, x, y);
  }

  function draw() {
    const rect = stage.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, rect.width), H = Math.max(1, rect.height);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#0b0e22");
    bg.addColorStop(1, "#160b2a");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    if (!play) { layout = null; return; }

    const p = play, t = songTime(performance.now()), narrow = W < 560;
    // Two lanes side by side: yours bigger, or both the same if you're listening
    const gap = narrow ? 8 : 16, wide = p.mine >= 0;
    const widths = [0, 1].map(i => (wide ? (i === p.mine ? Math.min(W * 0.62, 460) : Math.min(W * 0.34, 250)) : Math.min((W - gap * 3) / 2, 360)));
    const left = (W - widths[0] - widths[1] - gap) / 2;
    const top = narrow ? 64 : 70, hitY = H - (narrow ? 70 : 84);
    layout = { ways: [{ x: left, w: widths[0] }, { x: left + widths[0] + gap, w: widths[1] }] };

    // Progress through the song
    const progress = Math.max(0, Math.min(1, t / p.c.end));
    g.fillStyle = "rgba(255,255,255,.08)";
    g.fillRect(0, 0, W, 4);
    g.fillStyle = "#b48cff";
    g.fillRect(0, 0, W * progress, 4);

    for (const part of [0, 1]) {
      const way = layout.ways[part], lw = way.w / LANES, mineHere = part === p.mine, notes = p.c.parts[part].notes, res = p.res[part];
      const who = p.players[part], auto = autoPart(part);
      // Header: who's playing and how it's going (on two lines when space is tight)
      const r = tally([...res].filter(j => j !== -1));
      const name = who ? (present(who.mid) ? who.n : `${who.n} (left)`) : "Computer";
      const score = who ? `${r.score.toLocaleString("en-GB")}  ${res.some(j => j !== -1) ? r.acc + "%" : ""}` : "";
      g.font = `700 ${narrow ? 11 : 13}px ${TEXT}`;
      let head = `${p.c.song.parts[part].label}: ${name}`;
      if (g.measureText(head).width > way.w - (narrow ? 0 : g.measureText(score).width + 12)) head = name;
      while (head.length > 3 && g.measureText(head).width > way.w) head = head.slice(0, -2) + "…";
      if (narrow) {
        text(head, way.x, top - 46, 11, who?.c || "#8d93b8", "left");
        if (score) text(score, way.x, top - 30, 11, "#ffd166", "left");
      } else {
        text(head, way.x, top - 40, 13, who?.c || "#8d93b8", "left");
        if (score) text(score, way.x + way.w, top - 40, 13, "#ffd166", "right");
      }
      // The lanes
      g.fillStyle = mineHere ? "rgba(20,24,56,.9)" : "rgba(16,19,42,.75)";
      rounded(way.x, top - 22, way.w, hitY - top + 52, 12);
      g.fill();
      for (let l = 0; l < LANES; l++) {
        if (mineHere && p.pressed.has(l)) {
          const glow = g.createLinearGradient(0, top, 0, hitY);
          glow.addColorStop(0, "rgba(255,255,255,0)");
          glow.addColorStop(1, LANE_COLOURS[l] + "40");
          g.fillStyle = glow;
          g.fillRect(way.x + l * lw, top - 22, lw, hitY - top + 22);
        }
        if (l) { g.fillStyle = "rgba(255,255,255,.06)"; g.fillRect(way.x + l * lw, top - 22, 1, hitY - top + 52); }
      }
      // The line, with a pad for each lane
      g.fillStyle = "rgba(255,255,255,.35)";
      g.fillRect(way.x + 4, hitY - 1, way.w - 8, 2);
      for (let l = 0; l < LANES; l++) {
        const cx = way.x + (l + 0.5) * lw, rad = Math.min(lw * 0.32, 22);
        g.beginPath();
        g.arc(cx, hitY, rad, 0, Math.PI * 2);
        g.strokeStyle = LANE_COLOURS[l] + (mineHere && p.pressed.has(l) ? "" : "88");
        g.lineWidth = mineHere ? 2.5 : 1.5;
        g.stroke();
        if (mineHere && p.pressed.has(l)) { g.fillStyle = LANE_COLOURS[l] + "55"; g.fill(); }
        if (mineHere && !touchUI && lw > 36) text(KEY_LABELS[l], cx, hitY + rad + 14, 10, "#8d93b8", "center", PIXEL, 400);
      }
      // Falling notes, kept inside the lanes
      g.save();
      rounded(way.x, top - 22, way.w, hitY - top + 52, 12);
      g.clip();
      const gemH = Math.max(9, Math.min(20, lw * 0.3)), speed = (hitY - top) / LEAD;
      for (const n of notes) {
        const dt = n.t - t;
        if (dt > LEAD + 0.1) break;
        if (dt < -0.6) continue;
        const j = res[n.i];
        if (j > 0) continue; // hit: it's gone
        const y = hitY - dt * speed, x = way.x + n.lane * lw + lw * 0.1, w = lw * 0.8;
        if (y < top - 30) continue;
        g.globalAlpha = j === 0 ? 0.25 : dt < -0.15 ? Math.max(0, 1 + (dt + 0.15) * 2.2) : 1;
        g.fillStyle = j === 0 ? "#5a5f80" : LANE_COLOURS[n.lane];
        rounded(x, y - gemH / 2, w, gemH, gemH / 2);
        g.fill();
        g.fillStyle = "rgba(255,255,255,.45)";
        g.fillRect(x + gemH / 2, y - gemH / 2 + 2, Math.max(0, w - gemH), 2);
        if (mineHere && lw >= 48 && j !== 0) text(n.name, x + w / 2, y + 1, Math.min(12, gemH - 4), "#14102a", "center", TEXT, 800);
        g.globalAlpha = 1;
      }
      g.restore();
      // Hit bursts and words
      const nowMs = performance.now();
      for (const f of p.fx) {
        if (f.part !== part) continue;
        const age = (nowMs - f.at) / 1000;
        if (age > 0.6) continue;
        const cx = way.x + (f.lane + 0.5) * lw;
        if (f.j > 0 && age < 0.35) {
          g.beginPath();
          g.arc(cx, hitY, Math.min(lw * 0.32, 22) + age * 90, 0, Math.PI * 2);
          g.strokeStyle = LANE_COLOURS[f.lane];
          g.globalAlpha = 1 - age / 0.35;
          g.lineWidth = 3;
          g.stroke();
          g.globalAlpha = 1;
        }
        if (mineHere || !narrow) {
          g.globalAlpha = Math.max(0, 1 - age / 0.6);
          text(f.j === 2 ? "PERFECT" : f.j === 1 ? "GOOD" : "MISS", cx, hitY - 46 - age * 30, mineHere ? (narrow ? 9 : 11) : 8, f.j === 2 ? "#ffd166" : f.j === 1 ? "#7cf29a" : "#ff7a8a", "center", PIXEL, 400);
          g.globalAlpha = 1;
        }
      }
      if (mineHere && p.combo >= 5 && !ended()) text(`${p.combo} in a row`, way.x + way.w / 2, top + (hitY - top) * 0.35, narrow ? 14 : 18, "rgba(255,255,255,.75)", "center", PIXEL, 400);
    }

    // Before the first beat: get ready, then count in
    if (t < 0) {
      const beatsLeft = Math.ceil(-t / p.c.beat);
      const big = beatsLeft <= p.c.count ? String(beatsLeft) : p.mine >= 0 ? "Get ready" : "Listen in";
      text(big, W / 2, H * 0.42, big.length > 2 ? (narrow ? 16 : 22) : 54, "#ffffff", "center", PIXEL, 400);
      if (p.mine >= 0 && beatsLeft > p.c.count) text(touchUI ? "Tap your lanes as the notes reach the line" : "Press D F J K as the notes reach the line", W / 2, H * 0.42 + 40, narrow ? 13 : 15, "#b9c0e8");
    }
  }

  /* ---------- Listen to the database (once everything above is ready) ---------- */

  listen("status", v => { status = v === "play" ? "play" : "pick"; render(); });
  listen("song", v => { songId = songById(v).id; render(); });
  listen("slow", v => { slow = !!v; render(); });
  listen("seats", v => {
    seats = both(v);
    // Back after a refresh: the part is still yours
    const i = mySeat();
    if (i >= 0 && seats[i].mid !== me.id) update(gameRef, { [`seats/${i}/mid`]: me.id });
    render();
  });
  listen("run", v => {
    runData = v && typeof v === "object" && v.id ? v : null;
    if (!runData) endRun();
    else if (!play || play.id !== runData.id) beginRun(runData);
    else play.players = both(runData.players); // someone came back after a refresh
    render();
  });
  unsubs.push(onValue(bestRef, snap => { best = snap.val() || {}; render(); }));

  /* ---------- Main loop ---------- */

  let raf = 0, lastSync = 0, wasEnded = false;
  function frame() {
    try {
      if (synth) synth.setVolume(sound.on ? 0.85 : 0);
      if (play) {
        if (performance.now() - lastSync > 2000) { lastSync = performance.now(); syncClock(); }
        const t = songTime(performance.now());
        if (autoplay && play.mine >= 0) robot(t);
        if (t > -LEAD - 1 && !ended()) sweep(t);
        const isEnded = ended();
        if (isEnded !== wasEnded) { wasEnded = isEnded; render(); }
        q(".nf-wake").hidden = heard() || !sound.on || isEnded || status !== "play";
      } else { wasEnded = false; q(".nf-wake").hidden = true; }
      draw();
    } catch (err) { console.error(err); }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  // For automated tests: play your part by itself (perfectly, or missing some notes)
  function robot(t) {
    const notes = play.c.parts[play.mine].notes, res = play.res[play.mine];
    for (let i = play.cursor; i < notes.length && notes[i].t <= t; i++) {
      if (res[i] !== -1) continue;
      if (autoplay.miss && (i % autoplay.miss === autoplay.miss - 1)) continue;
      if (autoplay.only && i % autoplay.only !== 0) continue;
      const perf = (notes[i].t + autoplay.offset) * 1000 + num(play.at) - clockBase;
      press(notes[i].lane, perf);
    }
  }
  const debug = {
    state: () => ({
      status, song: songId, slow, seats: seats.map(s => s && s.n), mine: play ? play.mine : -1, playing: !!play, ended: ended(),
      t: play ? songTime(performance.now()) : null, heard: heard(), sounded: play ? [...play.sounded] : null,
      results: play ? play.res.map(r => tally([...r].filter(j => j !== -1))) : null,
      judged: play ? play.res.map(r => [...r].filter(j => j !== -1).length) : null,
      notes: play ? play.c.parts.map(p => p.notes.length) : null, combo: play ? play.combo : 0
    }),
    autoplay: (on, { miss = 0, only = 0, offset = 0 } = {}) => { autoplay = on ? { miss, only, offset } : null; },
    press: lane => press(lane, performance.now()),
    skipTo: secs => { if (play) play.at -= Math.max(0, secs - songTime(performance.now())) * 1000; }
  };
  window.__nf = debug;

  return {
    stop() {
      cancelAnimationFrame(raf);
      clearInterval(scheduler);
      clearTimeout(hintTimer);
      removeEventListener("keydown", onKey);
      unsubs.forEach(u => u());
      endRun();
      synth?.setVolume(0);
      if (window.__nf === debug) delete window.__nf;
      mount.replaceChildren();
    }
  };
}
