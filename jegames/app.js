// JEGames lobby and rooms.
// Database layout:
//   rooms/<CODE>/meta          when the room was made
//   rooms/<CODE>/members/<id>  everyone currently in the room
//   rooms/<CODE>/game          the game being played right now (if any)
//   rooms/<CODE>/best/<game>   the room's best score for each game
import { db, serverNow, ref, child, get, set, update, remove, onValue, onDisconnect, serverTimestamp } from "./firebase.js";
import { randomId, safeColour, cleanName, spriteSVG } from "./util.js";
import { sound } from "./sound.js";
import swarm, { SPRITES } from "./games/swarm.js";
import bannerfall from "./games/bannerfall/index.js";
import colour from "./games/colour/index.js";

// Every game a room can choose from. To add a game, import it above and add it here.
const GAMES = [swarm, bannerfall, colour];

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

let room = null; // the room I'm in: { code, isPublic, ref, members, best, unsubs, gameId, game }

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

const invited = (new URLSearchParams(location.search).get("room") || "").toUpperCase();
if (/^[A-Z0-9]{5}$/.test(invited)) {
  $("code").value = invited;
  $("invite").hidden = false;
  $("invite").textContent = `You've been invited to room ${invited}. Enter your name, then press Join.`;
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
const busy = on => { for (const id of ["joinPublic", "createRoom", "joinCode"]) $(id).disabled = on; };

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

  const r = { code, isPublic, ref: roomRef, members: {}, best: {}, unsubs: [], gameId: null, game: null };
  room = r;
  await joinAsMember();

  history.replaceState(null, "", isPublic ? location.pathname : `${location.pathname}?room=${code}`);
  $("roomKind").textContent = isPublic ? "Open to everyone" : "Private room";
  $("roomTitle").textContent = isPublic ? "Public room" : `Room ${code}`;
  $("copyNote").textContent = isPublic ? "" : `Friends can join with the code ${code}, or the invite link.`;

  const watch = (path, fn) => r.unsubs.push(onValue(child(roomRef, path), snap => { if (room === r) fn(snap.val()); }));
  watch("members", v => { r.members = v || {}; renderMembers(); });
  watch("best", v => { r.best = v || {}; renderGames(); });
  watch("game/id", v => openGame(v));

  renderGames();
  show("room");
}

async function joinAsMember() {
  const memberRef = child(room.ref, "members/" + me.id);
  await onDisconnect(memberRef).remove(); // the server removes me if I close the tab or lose signal
  await set(memberRef, { name: me.name, colour: me.colour, joined: serverTimestamp(), away: document.hidden });
}

// Let the room know when this tab is in the background (games use this to pick who runs things)
document.addEventListener("visibilitychange", () => {
  if (room) update(child(room.ref, "members/" + me.id), { away: document.hidden });
});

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
    if (m[id].away) li.append(el("span", "tag dim", "away"));
    return li;
  }));
}

function renderGames() {
  const cards = GAMES.map(game => {
    const card = el("article", "gameCard");
    const art = el("div", "art");
    art.innerHTML = spriteSVG(game.icon, game.accent); // built-in art only
    const body = el("div");
    body.append(el("h3", "", game.name), el("p", "", game.blurb));
    if (game.players) body.append(el("p", "players", game.players));
    const best = room?.best?.[game.id];
    if (best) body.append(el("p", "best", `Room best: ${best.score | 0}, wave ${best.wave | 0}`));
    const play = el("button", "btn primary", "Play");
    play.onclick = () => startGame(game);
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
  const link = room.isPublic ? location.origin + location.pathname : `${location.origin}${location.pathname}?room=${room.code}`;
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
  room = null;
  r.game?.stop();
  r.unsubs.forEach(unsub => unsub());
  const memberRef = child(r.ref, "members/" + me.id);
  try {
    await onDisconnect(memberRef).cancel();
    await remove(memberRef);
    // Last one out of a private room tidies it away, unless there's a picture in progress to come back to
    if (!r.isPublic && !(await get(child(r.ref, "members"))).exists() && !(await get(child(r.ref, "colour"))).exists()) await remove(r.ref);
  } catch (err) { console.error(err); }
  history.replaceState(null, "", location.pathname);
  show("lobby");
}

/* ---------- Games ---------- */

function startGame(game) {
  return set(child(room.ref, "game"), { id: game.id, startedBy: me.name, ...game.newState(me) });
}

function endGame() {
  if (room) return remove(child(room.ref, "game"));
}

// Called whenever the room's game changes. Everyone in the room follows along.
function openGame(id) {
  if (!room || room.gameId === id) return;
  room.gameId = id;
  room.game?.stop();
  room.game = null;
  const game = GAMES.find(g => g.id === id);
  if (!game) { show("room"); return; }

  $("gameTitle").textContent = game.name;
  $("gameRoom").textContent = room.isPublic ? "Public room" : `Room ${room.code}`;
  room.gameDef = game;
  resetEndButton();
  show("game");
  room.game = game.start({
    gameRef: child(room.ref, "game"),
    roomRef: room.ref,
    bestRef: child(room.ref, "best/" + game.id),
    me,
    serverNow,
    getMembers: () => room?.members || {},
    mount: $("gameMount"),
    sound,
    exit: endGame
  });
}

// "End game" needs a second tap, because it ends the game for everyone
let endArmedAt = 0;
function resetEndButton() { endArmedAt = 0; $("endGame").textContent = room?.gameDef?.endLabel || "End game"; }
$("endGame").onclick = () => {
  if (Date.now() - endArmedAt < 3000) { resetEndButton(); endGame(); return; }
  endArmedAt = Date.now();
  $("endGame").textContent = room?.gameDef?.endConfirm || "Tap again to end for everyone";
  setTimeout(() => { if (endArmedAt && Date.now() - endArmedAt >= 3000) resetEndButton(); }, 3100);
};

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
