// JEGames lobby and rooms.
// A room is a lobby: several games can be running in it at once, and everyone chooses which
// one to join and when to come back out. Nobody can end a game on anyone else.
// Database layout:
//   rooms/<CODE>/meta          when the room was made
//   rooms/<CODE>/members/<id>  everyone in the room, and which game they're in ("in")
//   rooms/<CODE>/games/<game>  each game's own state
//   rooms/<CODE>/colour        the room's colouring pictures (kept for good)
//   rooms/<CODE>/best/<game>   the room's best score for each game
//   visits/<key>               a record of each time someone goes into a game, for the admin page
//                              (admin.html): { id, name, room, game, start, last, end }
import { db, serverNow, ref, child, get, set, update, remove, onValue, onDisconnect, serverTimestamp, push } from "./firebase.js";
import { randomId, safeColour, cleanName, spriteSVG } from "./util.js";
import { sound } from "./sound.js";
import swarm, { SPRITES } from "./games/swarm.js";
import bannerfall from "./games/bannerfall/index.js";
import colour from "./games/colour/index.js";
import starfront from "./games/starfront/index.js";
import notefall from "./games/notefall/index.js";
import homelife from "./games/homelife/index.js";
import officelife from "./games/officelife/index.js";
import { createVoice } from "./voice.js";

// Every game a room can choose from. To add a game, import it above and add it here.
const GAMES = [swarm, bannerfall, starfront, notefall, homelife, officelife, colour];

const COLOURS = ["#5ee6ff", "#ff6bd6", "#ffd166", "#7cf29a", "#a48bff", "#ff8a5c", "#4d9bff", "#f2f2f2"];
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I/L, so codes are easy to read out
const PUBLIC = "PUBLIC";

const $ = id => document.getElementById(id);
function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}
const store = {
  get: key => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (key, value) => { try { localStorage.setItem(key, value); } catch { /* storage blocked: fine */ } }
};

// Who am I? A fresh id each time the page loads, plus a token that survives a refresh of this
// tab (so a two-player game can give you your seat back), with name and colour remembered.
const savedColour = store.get("jg-colour");
let tabToken = null;
try { tabToken = sessionStorage.getItem("jg-tab") || randomId(16); sessionStorage.setItem("jg-tab", tabToken); } catch { tabToken = randomId(16); }
const me = {
  id: randomId(),
  token: tabToken,
  name: store.get("jg-name") || "",
  colour: COLOURS.includes(savedColour) ? savedColour : COLOURS[Math.floor(Math.random() * COLOURS.length)]
};

let room = null; // the room I'm in: { code, isPublic, ref, members, best, lobbyInfo, unsubs, gameDef, game }
const voice = createVoice({ me, onChange: renderVoice }); // the room's voice chat (set up at the end)
let voiceState = voice.state();
window.__voice = voice; // for automated tests

function show(screen) {
  for (const id of ["lobby", "room", "game"]) $(id).hidden = id !== screen;
  scrollTo(0, 0);
}

$("logoArt").innerHTML = spriteSVG(SPRITES[0][0], "#ff6bd6");

/* ---------- Connection status ---------- */

onValue(ref(db, ".info/connected"), snap => {
  const online = snap.val() === true;
  $("conn").classList.toggle("on", online);
  $("conn").lastElementChild.textContent = online ? "Online" : "Offline";
  if (online && room) joinAsMember(); // put myself back after a dropout
});

/* ---------- Lobby ---------- */

$("name").value = me.name;
renderSwatches();

// Links look like ?room=ABCDE (a private room) and ?play=colour (go straight into a game).
// Unlisted games (Office Life) are only reached by their ?play= link: they're not in the room's list.
// With both, you land in that room's game; with just ?play=, in the public room's.
const params = new URLSearchParams(location.search);
const invited = (params.get("room") || "").toUpperCase();
const linkedRoom = /^[A-Z0-9]{5}$/.test(invited) ? invited : null;
const linkedGame = GAMES.find(g => g.id === params.get("play")) || null;

function linkFor(code, gameId) {
  const p = new URLSearchParams();
  if (code && code !== PUBLIC) p.set("room", code);
  if (gameId) p.set("play", gameId);
  const q = p.toString();
  return location.pathname + (q ? "?" + q : "");
}

if (linkedRoom) $("code").value = linkedRoom;
if (linkedGame) {
  // A link straight into a game: just a name, then in you go (no name needed if we already know it)
  $("lobbyForm").classList.add("quick");
  $("quickStart").hidden = false;
  $("quickStart").textContent = `Join ${linkedGame.name}`;
  $("invite").hidden = false;
  $("invite").textContent = linkedGame.inviteText || `You've been invited to play ${linkedGame.name}.`;
  $("quickStart").onclick = () => quickStart();
  if (me.name) setTimeout(quickStart, 0);
} else if (linkedRoom) {
  $("invite").hidden = false;
  $("invite").textContent = `You've been invited to room ${linkedRoom}. Enter your name, then press Join.`;
}

function quickStart() {
  return attempt(async () => {
    const code = linkedRoom || PUBLIC;
    if (linkedRoom && !(await get(ref(db, `rooms/${code}/meta`))).exists()) {
      $("lobbyForm").classList.remove("quick");
      $("quickStart").hidden = true;
      $("invite").hidden = true;
      return lobbyError(`There's no room ${code} any more. You can start a new one below.`);
    }
    await enterRoom(code);
    await enterGame(linkedGame);
  });
}

function renderSwatches() {
  $("swatches").replaceChildren(...COLOURS.map(colour => {
    const b = el("button", "swatch");
    b.type = "button";
    b.style.background = colour;
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(colour === me.colour));
    b.setAttribute("aria-label", "Colour " + (COLOURS.indexOf(colour) + 1));
    b.onclick = () => { me.colour = colour; store.set("jg-colour", colour); renderSwatches(); };
    return b;
  }));
}

function readName() {
  const name = cleanName($("name").value);
  if (!$("name").value.trim()) {
    lobbyError("Enter your name first.");
    $("name").focus();
    return null;
  }
  me.name = name;
  store.set("jg-name", name);
  return name;
}

const lobbyError = msg => { $("lobbyError").textContent = msg; };
const busy = on => { for (const id of ["joinPublic", "createRoom", "joinCode", "quickStart"]) $(id).disabled = on; };

$("joinPublic").onclick = () => attempt(() => enterRoom(PUBLIC));

$("createRoom").onclick = () => attempt(async () => {
  for (let tries = 0; tries < 6; tries++) {
    const code = randomId(5, CODE_CHARS);
    const meta = ref(db, `rooms/${code}/meta`);
    if ((await get(meta)).exists()) continue; // code taken, try another
    await set(meta, { created: serverTimestamp(), by: me.name });
    return enterRoom(code);
  }
  lobbyError("Couldn't create a room. Please try again.");
});

$("lobbyForm").onsubmit = e => {
  e.preventDefault();
  if ($("lobbyForm").classList.contains("quick")) return quickStart();
  attempt(async () => {
    const code = $("code").value.trim().toUpperCase();
    if (!/^[A-Z0-9]{5}$/.test(code)) return lobbyError("Room codes are 5 letters and numbers.");
    if (!(await get(ref(db, `rooms/${code}/meta`))).exists()) {
      return lobbyError(`There's no room ${code}. Check the code with whoever sent it.`);
    }
    return enterRoom(code);
  });
};

async function attempt(action) {
  if (!readName()) return;
  lobbyError("");
  busy(true);
  try { await action(); }
  catch (err) { lobbyError("Couldn't reach the game server. Check your connection and try again."); console.error(err); }
  finally { busy(false); }
}

/* ---------- Room ---------- */

async function enterRoom(code) {
  const isPublic = code === PUBLIC;
  const roomRef = ref(db, "rooms/" + code);
  if (isPublic) await update(child(roomRef, "meta"), { public: true });

  const r = { code, isPublic, ref: roomRef, members: {}, best: {}, lobbyInfo: {}, unsubs: [], gameDef: null, game: null };
  room = r;
  await joinAsMember();
  remove(child(roomRef, "game")).catch(() => {}); // tidy away the old one-game-per-room layout

  history.replaceState(null, "", linkFor(code));
  $("roomKind").textContent = isPublic ? "Open to everyone" : "Private room";
  $("roomTitle").textContent = isPublic ? "Public room" : `Room ${code}`;
  $("copyNote").textContent = isPublic ? "" : `Friends can join with the code ${code}, or the invite link.`;

  const watch = (path, fn) => r.unsubs.push(onValue(child(roomRef, path), snap => { if (room === r) fn(snap.val()); }));
  watch("members", v => { r.members = v || {}; renderMembers(); renderGames(); });
  watch("best", v => { r.best = v || {}; renderGames(); });
  // A few small details about each game for the room's game list (never a whole game's data)
  for (const game of GAMES) {
    for (const key of game.lobbyWatch || []) {
      watch(`games/${game.id}/${key}`, v => { (r.lobbyInfo[game.id] ||= {})[key] = v; renderGames(); });
    }
  }

  renderGames();
  show("room");
}

async function joinAsMember() {
  const memberRef = child(room.ref, "members/" + me.id);
  await onDisconnect(memberRef).remove(); // the server removes me if I close the tab or lose signal
  await set(memberRef, { name: me.name, colour: me.colour, joined: serverTimestamp(), away: document.hidden, in: room.gameDef?.id || null });
}

// Let the room know when this tab is in the background (games use this to pick who runs things)
document.addEventListener("visibilitychange", () => {
  if (room) update(child(room.ref, "members/" + me.id), { away: document.hidden });
});

// Who's in a game right now: [[id, member], ...]
const playersIn = gameId => Object.entries(room?.members || {}).filter(([, m]) => m && m.in === gameId);

function nameList(names) {
  if (names.length <= 1) return names.join("");
  if (names.length > 4) return `${names.slice(0, 3).join(", ")} and ${names.length - 3} others`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function renderMembers() {
  const m = room.members;
  const ids = Object.keys(m).sort((a, b) => (m[a].joined || 0) - (m[b].joined || 0));
  $("memberCount").textContent = `(${ids.length})`;
  $("members").replaceChildren(...ids.map(id => {
    const li = el("li");
    const dot = el("i", "dot");
    dot.style.background = safeColour(m[id].colour);
    li.append(dot, el("span", "name", cleanName(m[id].name)));
    if (id === me.id) li.append(el("span", "tag", "you"));
    const where = GAMES.find(g => g.id === m[id].in);
    li.append(el("span", where ? "tag game" : "tag dim", where ? where.name : "In the lobby"));
    const v = voiceState.people[id];
    if (v) {
      const [cls, text] = v.link === "failed" ? ["off", "can't connect"]
        : v.link !== "me" && v.link !== "connected" ? ["off", "connecting"]
        : v.muted ? ["off", "muted"] : v.talking ? ["talking", "talking"] : ["", "on voice"];
      li.append(el("span", `tag voice ${cls}`.trim(), text));
    }
    return li;
  }));
}

function renderGames() {
  if (!room) return;
  const cards = GAMES.filter(game => !game.unlisted).map(game => {
    const card = el("article", "gameCard");
    const art = el("div", "art");
    art.innerHTML = spriteSVG(game.icon, game.accent); // built-in art only
    const body = el("div");
    body.append(el("h3", "", game.name), el("p", "", game.blurb));
    if (game.players) body.append(el("p", "players", game.players));
    const best = room.best?.[game.id];
    const bestText = best && (game.bestLine ? game.bestLine(best) : `Room best: ${best.score | 0}, wave ${best.wave | 0}`);
    if (bestText) body.append(el("p", "best", bestText));
    const people = playersIn(game.id).map(([, m]) => cleanName(m.name));
    if (people.length) {
      const line = game.lobbyLine?.(room.lobbyInfo[game.id] || {}, people, nameList) || `Playing now: ${nameList(people)}`;
      const live = el("p", "live");
      live.append(el("i"), line);
      body.append(live);
      card.classList.add("busy");
    }
    const play = el("button", "btn primary", people.length ? "Join" : game.startLabel || "Play");
    play.onclick = () => enterGame(game);
    card.append(art, body, play);
    return card;
  });
  const soon = el("article", "gameCard soon");
  const art = el("div", "art");
  art.innerHTML = spriteSVG(SPRITES[2][0], "#8d93b8");
  const body = el("div");
  body.append(el("h3", "", "More games coming"), el("p", "", "New games will appear here."));
  soon.append(art, body);
  $("gameList").replaceChildren(...cards, soon);
}

$("copyLink").onclick = async () => {
  const link = location.origin + linkFor(room.code);
  try {
    await navigator.clipboard.writeText(link);
    $("copyNote").textContent = "Invite link copied. Send it to anyone you want to play with.";
  } catch {
    $("copyNote").textContent = "Copy this link and send it: " + link;
  }
};

$("leaveRoom").onclick = leaveRoom;

async function leaveRoom() {
  const r = room;
  if (!r) return;
  voice.leave();
  room = null;
  r.game?.stop();
  endVisit();
  r.unsubs.forEach(unsub => unsub());
  const memberRef = child(r.ref, "members/" + me.id);
  try {
    await onDisconnect(memberRef).cancel();
    await remove(memberRef);
    // Last one out of a private room tidies it away, unless there's a picture or a family to come back to
    const keep = async path => (await get(child(r.ref, path))).exists();
    if (!r.isPublic && !(await keep("members")) && !(await keep("colour")) && !(await keep("games/homelife/sims")) && !(await keep("games/officelife/sims"))) await remove(r.ref);
  } catch (err) { console.error(err); }
  history.replaceState(null, "", location.pathname);
  // Back to the first screen, with the room's code ready in case you want to go back in
  $("lobbyForm").classList.remove("quick");
  $("quickStart").hidden = true;
  $("invite").hidden = true;
  $("code").value = r.isPublic ? "" : r.code;
  lobbyError("");
  show("lobby");
}

/* ---------- Games ---------- */

// Join a game in this room. A game nobody is playing starts afresh; the colouring is kept for good.
async function enterGame(game) {
  if (!room) return;
  const r = room;
  const others = playersIn(game.id).filter(([id]) => id !== me.id).length;
  const stateRef = child(r.ref, "games/" + game.id);
  if (game.persistent) {
    if (!(await get(stateRef)).exists()) await set(stateRef, game.newState(me));
  } else if (!others) {
    await set(stateRef, game.newState(me));
  }
  if (room !== r) return;
  await update(child(r.ref, "members/" + me.id), { in: game.id });
  openGame(game);
}

function openGame(game) {
  const r = room;
  r.game?.stop();
  r.gameDef = game;
  history.replaceState(null, "", linkFor(r.code, game.id));
  $("gameTitle").textContent = game.name;
  $("gameRoom").textContent = r.isPublic ? "Public room" : `Room ${r.code}`;
  $("mute").hidden = game.sound === false;
  $("backToLobby").hidden = !!game.unlisted; // (an unlisted game is a world of its own: no way back to the lobby)
  show("game");
  r.game = game.start({
    gameRef: child(r.ref, "games/" + game.id),
    roomRef: r.ref,
    bestRef: child(r.ref, "best/" + game.id),
    me,
    serverNow,
    // Only the people in this game count as being here, as far as the game is concerned
    getMembers: () => Object.fromEntries(Object.entries(r.members).filter(([, m]) => m && m.in === game.id)),
    inviteLink: () => location.origin + linkFor(r.code, game.id),
    mount: $("gameMount"),
    sound,
    exit: leaveGame
  });
  startVisit(r, game);
}

/* ---------- A record of who plays what, and for how long (shown only on admin.html) ---------- */

// One record per visit to a game. "last" is touched every minute while you're there, and "end" is
// written when you leave (or by the server, if your connection drops), so the time spent is known
// even if the tab is simply closed.
let visit = null;
function startVisit(r, game) {
  endVisit();
  const vref = push(ref(db, "visits"));
  set(vref, { id: me.id, name: me.name, room: r.isPublic ? "PUBLIC" : r.code, game: game.id, start: serverTimestamp(), last: serverTimestamp() }).catch(err => console.error(err));
  onDisconnect(child(vref, "end")).set(serverTimestamp()).catch(() => {});
  const timer = setInterval(() => set(child(vref, "last"), serverTimestamp()).catch(() => {}), 60000);
  visit = { vref, timer };
}
function endVisit() {
  if (!visit) return;
  const { vref, timer } = visit;
  visit = null;
  clearInterval(timer);
  onDisconnect(child(vref, "end")).cancel().catch(() => {});
  set(child(vref, "end"), serverTimestamp()).catch(() => {});
}

// Back to the room's lobby, just for me: everyone else carries on
async function leaveGame() {
  const r = room;
  if (!r || !r.gameDef) return;
  r.game?.stop();
  r.game = null;
  r.gameDef = null;
  endVisit();
  history.replaceState(null, "", linkFor(r.code));
  show("room");
  renderMembers();
  renderGames();
  await update(child(r.ref, "members/" + me.id), { in: null }).catch(err => console.error(err));
}
$("backToLobby").onclick = leaveGame;

sound.on = store.get("jg-sound") !== "off";
renderMute();
$("mute").onclick = () => {
  sound.on = !sound.on;
  store.set("jg-sound", sound.on ? "on" : "off");
  renderMute();
};
function renderMute() {
  $("mute").textContent = sound.on ? "Sound on" : "Sound off";
  $("mute").setAttribute("aria-pressed", String(!sound.on));
}

/* ---------- Voice chat: an open call for everyone in the room who joins it ---------- */


$("voiceJoin").onclick = () => { if (room) voice.join(room.ref); };
$("voiceMute").onclick = () => voice.setMuted(!voiceState.muted);
$("voiceLeave").onclick = () => voice.leave();
$("voiceHear").onclick = () => voice.unblock();
$("voiceGame").onclick = e => {
  e.currentTarget.blur(); // so the space bar doesn't press it again during a game
  if (voiceState.blocked) voice.unblock();
  else if (voiceState.inCall) voice.setMuted(!voiceState.muted);
  else if (room) voice.join(room.ref);
};

function renderVoice() {
  voiceState = voice.state();
  const v = voiceState, inCall = v.inCall;
  $("voiceJoin").hidden = inCall;
  $("voiceJoin").disabled = v.joining;
  $("voiceJoin").textContent = v.joining ? "Starting your microphone..." : "Join voice chat";
  $("voiceMute").hidden = $("voiceLeave").hidden = !inCall;
  $("voiceMute").textContent = v.muted ? "Unmute" : "Mute";
  $("voiceHear").hidden = !v.blocked;

  const others = Object.values(v.people).filter(p => !p.me);
  const stuck = others.filter(p => p.link === "failed").map(p => p.name);
  const waiting = others.filter(p => p.link !== "connected" && p.link !== "failed").map(p => p.name);
  let note = v.error || "Talk to everyone in the room while you play. Your microphone stays on until you mute it or leave.";
  if (inCall) {
    if (stuck.length) note = `Can't connect to ${nameList(stuck)}. Their network may be blocking direct calls.`;
    else if (waiting.length) note = `Connecting to ${nameList(waiting)}...`;
    else if (others.length) note = `You're talking with ${nameList(others.map(p => p.name))}.${v.muted ? " You're muted." : ""}`;
    else note = "You're in the voice chat. Anyone else in the room can join with the button.";
  }
  $("voiceNote").textContent = note;

  // In a game: one button, and a line saying who's talking
  const game = $("voiceGame");
  game.textContent = v.blocked ? "Tap to hear" : !inCall ? (v.joining ? "Starting..." : "Join voice") : v.muted ? "Unmute" : "Mute";
  game.classList.toggle("live", inCall && !v.muted);
  game.title = inCall ? "Your microphone is " + (v.muted ? "muted" : "on") : "Join the room's voice chat";
  const talking = others.filter(p => p.talking).map(p => p.name);
  $("voiceNow").textContent = !inCall ? (v.error ? "Microphone blocked" : "") : talking.length ? `${nameList(talking)} ${talking.length > 1 ? "are" : "is"} talking` : v.muted ? "You're muted" : "";
  if (room) renderMembers();
}
renderVoice();
