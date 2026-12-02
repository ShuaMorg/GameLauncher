// JEGames admin page (admin.html): who has played which games, and for how long.
// Reads the visit records the lobby writes to visits/<key> (see app.js). Not linked from the site.
import { db, serverNow, ref, query, limitToLast, onValue } from "./firebase.js?v=2026-12-02.2";

const GAMES = { swarm: "Sky Swarm", bannerfall: "Bannerfall", starfront: "Starfront", notefall: "Notefall", homelife: "Home Life", colour: "Colour Together" };
const STALE = 150000; // no sign of life for two and a half minutes: they've gone
const $ = id => document.getElementById(id);
const num = v => (Number.isFinite(+v) ? +v : 0);
const gameName = id => GAMES[id] || String(id || "?");

let visits = [];

// Connection light
onValue(ref(db, ".info/connected"), snap => {
  const on = !!snap.val();
  $("conn").classList.toggle("on", on);
  $("conn").lastElementChild.textContent = on ? "Live" : "Connecting";
});

// The latest few thousand visits, kept up to date as people come and go
onValue(query(ref(db, "visits"), limitToLast(5000)), snap => {
  const all = snap.val() || {};
  visits = Object.entries(all)
    .map(([key, v]) => ({ key, ...v, start: num(v?.start), last: num(v?.last), end: num(v?.end) }))
    .filter(v => v.start && typeof v.name === "string");
  render();
});
$("period").addEventListener("change", render);
setInterval(render, 30000); // keep "so far" times ticking

const isLive = (v, now) => !v.end && now - (v.last || v.start) < STALE;
// How long a visit lasted: to when they left; or so far, if they're still there; or, if they went
// without a word (their device just stopped), to the last time it checked in
function spent(v, now) {
  if (v.end) return Math.max(0, v.end - v.start);
  if (isLive(v, now)) return Math.max(0, now - v.start);
  return Math.max(0, (v.last || v.start) - v.start);
}

function duration(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
}

function when(t) {
  const d = new Date(t), today = new Date();
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return `Today ${time}`;
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday ${time}`;
  return `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} ${time}`;
}

function since() {
  const p = $("period").value;
  if (p === "all") return 0;
  if (p === "today") { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
  return serverNow() - Number(p) * 86400000;
}

// Tables are built with textContent, so names can't inject anything into the page
function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function row(cells, cls) {
  const tr = el("tr", undefined, cls);
  for (const c of cells) {
    const td = el("td", undefined, c.num ? "num" : "");
    if (c.text !== undefined) td.append(c.text);
    if (c.small) td.append(" ", el("small", c.small));
    if (c.live) td.append(" ", el("span", "playing", "live"));
    tr.append(td);
  }
  return tr;
}
function head(labels) {
  const thead = el("thead"), tr = el("tr");
  for (const [label, isNum] of labels) tr.append(el("th", label, isNum ? "num" : ""));
  thead.append(tr);
  return thead;
}
const personKey = name => name.trim().toLowerCase();

function render() {
  const now = serverNow(), from = since();
  const list = visits.filter(v => v.start >= from).sort((a, b) => b.start - a.start);

  // Totals
  const people = new Map(), games = new Map();
  for (const v of list) {
    const ms = spent(v, now), pk = personKey(v.name);
    if (!people.has(pk)) people.set(pk, { name: v.name, total: 0, visits: 0, games: new Map() });
    const p = people.get(pk);
    p.total += ms;
    p.visits++;
    const g = p.games.get(v.game) || { ms: 0, visits: 0 };
    g.ms += ms;
    g.visits++;
    p.games.set(v.game, g);
    if (!games.has(v.game)) games.set(v.game, { ms: 0, visits: 0, people: new Set() });
    const gg = games.get(v.game);
    gg.ms += ms;
    gg.visits++;
    gg.people.add(pk);
  }
  const total = [...people.values()].reduce((t, p) => t + p.total, 0);
  const live = visits.filter(v => isLive(v, now)).sort((a, b) => a.start - b.start);

  $("stats").replaceChildren(...[
    [people.size, people.size === 1 ? "person" : "people"],
    [list.length, list.length === 1 ? "visit" : "visits"],
    [duration(total), "played altogether"],
    [live.length, "playing now"]
  ].map(([value, label]) => { const d = el("div", undefined, "stat"); d.append(el("b", String(value)), el("span", label)); return d; }));

  // Playing now
  $("now").replaceChildren(...live.map(v => el("li", `${v.name} in ${gameName(v.game)}${v.room === "PUBLIC" ? "" : ` (room ${v.room})`}, ${duration(now - v.start)} so far`)));
  $("nowEmpty").hidden = live.length > 0;

  // Time by person: a column for each game anyone played
  const gameIds = [...games.keys()].sort((a, b) => games.get(b).ms - games.get(a).ms);
  const byPerson = $("byPerson");
  byPerson.replaceChildren();
  $("byPersonEmpty").hidden = people.size > 0;
  if (people.size) {
    byPerson.append(head([["Person"], ...gameIds.map(id => [gameName(id), true]), ["Total", true]]));
    const body = el("tbody");
    for (const p of [...people.values()].sort((a, b) => b.total - a.total)) {
      const isLiveNow = live.some(v => personKey(v.name) === personKey(p.name));
      body.append(row([
        { text: p.name, live: isLiveNow },
        ...gameIds.map(id => { const g = p.games.get(id); return g ? { text: duration(g.ms), small: `(${g.visits})`, num: true } : { text: "", num: true }; }),
        { text: duration(p.total), small: `(${p.visits})`, num: true }
      ]));
    }
    byPerson.append(body);
  }

  // Time by game
  const byGame = $("byGame");
  byGame.replaceChildren();
  if (games.size) {
    byGame.append(head([["Game"], ["People", true], ["Visits", true], ["Total time", true], ["Average visit", true]]));
    const body = el("tbody");
    for (const id of gameIds) {
      const g = games.get(id);
      body.append(row([{ text: gameName(id) }, { text: String(g.people.size), num: true }, { text: String(g.visits), num: true }, { text: duration(g.ms), num: true }, { text: duration(g.ms / g.visits), num: true }]));
    }
    byGame.append(body);
  } else byGame.append(el("caption", "Nothing yet."));

  // Recent visits
  const recent = $("recent");
  recent.replaceChildren();
  if (list.length) {
    recent.append(head([["Started"], ["Who"], ["Game"], ["Room"], ["Time spent", true]]));
    const body = el("tbody");
    for (const v of list.slice(0, 150)) {
      body.append(row([
        { text: when(v.start) }, { text: v.name }, { text: gameName(v.game) },
        { text: v.room === "PUBLIC" ? "Public" : String(v.room || "") },
        { text: duration(spent(v, now)), num: true, live: isLive(v, now) }
      ]));
    }
    recent.append(body);
  } else recent.append(el("caption", "No visits in this time."));
}
