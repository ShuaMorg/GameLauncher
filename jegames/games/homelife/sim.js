// Home Life: the family's needs, the things they can do, and what they choose to do on their own.
// Pure game logic (no screen or database), run by one player's device for everyone.
import { NODES, SPOTS, AWAY_BUBBLE, route, nearestNode } from "./house.js";

export const CAST = {
  josh: { name: "Josh", kind: "adult", height: 108, speed: 82, colour: "#5ee6ff" },
  hayley: { name: "Hayley", kind: "adult", height: 103, speed: 82, colour: "#ff6bd6" },
  edwyn: { name: "Edwyn", kind: "child", height: 80, speed: 92, colour: "#ffd166" },
  sally: { name: "Sally", kind: "cat", height: 34, speed: 62, colour: "#7cf29a" },
  edwina: { name: "Edwina", kind: "adult", height: 98, speed: 70, colour: "#c4a7ff" },
  matt: { name: "Matt", kind: "adult", height: 108, speed: 84, colour: "#7fd6c2" },
  // Two elves (the same pictures, "art"): they sit on shelves watching, sneak about and peek round doors,
  // and get up to mischief when told to (like flooding the house)
  jingle: { name: "Jingle", kind: "elf", height: 54, speed: 96, colour: "#ff6b6b", art: "elf" },
  tinsel: { name: "Tinsel", kind: "elf", height: 54, speed: 96, colour: "#ffb0c8", art: "elf" }
};
export const PEOPLE = ["josh", "hayley", "edwyn"];
export const ELVES = ["jingle", "tinsel"];
export const EVERYONE = [...PEOPLE, "sally", ...ELVES];
// Visitors are only in the house while they're visiting: Grandma Edwina comes when Josh picks her
// up from the bus, and stays until she's told to go back and check on David. Matt comes round 10
// seconds after someone invites him over (from the front door), and stays until he's sent home.
export const GUESTS = ["edwina", "matt"];
export const MATT_DELAY = 10000; // ms from the invite to Matt at the door
const GOODBYE = { edwina: "Grandma's gone back to check on David", matt: "Matt's gone home" };
export const present = state => [...EVERYONE, ...GUESTS.filter(id => state.sims[id])];   // everyone in the house
export const peopleHere = state => [...PEOPLE, ...GUESTS.filter(id => state.sims[id])];  // just the people

// Needs run from 0 (desperate) to 100 (perfectly happy), and fall by `decay` every game hour
export const NEEDS = {
  hunger: { label: "Hunger", decay: 7 },
  energy: { label: "Energy", decay: 5 },
  fun: { label: "Fun", decay: 6 },
  social: { label: "Social", decay: 4.5 },
  hygiene: { label: "Hygiene", decay: 3.5 },
  bladder: { label: "Bladder", decay: 9 }
};
export const CAT_NEEDS = { hunger: { label: "Hunger", decay: 5 }, energy: { label: "Energy", decay: 4 }, fun: { label: "Fun", decay: 6 } };
export const ELF_NEEDS = { fun: { label: "Fun", decay: 6 }, mischief: { label: "Mischief", decay: 4 } };
export const needsOf = id => (id === "sally" ? CAT_NEEDS : CAST[id]?.kind === "elf" ? ELF_NEEDS : NEEDS);

// The flood: while the kitchen tap's running the water rises (all the way in `rise` per game minute),
// and each person mopping takes it down by `mop` a minute. `deep` is how deep it gets, in house pixels.
export const WATER = { rise: 1 / 28, mop: 1 / 35, deep: 24 };
const wade = state => 1 - 0.4 * (state.water || 0); // walking through water is slower

// Game minutes per real second, for each speed setting. Everyone asleep: the night flies by.
export const SPEEDS = [0, 2, 6];
const NIGHT_RATE = 14;

// Everything people can do. `gain` is the total change to each need over the whole action.
//   obj: what you click to do it    spot: where it's done ("sofa" and "seat" mean any free one)
//   who: "adult", "child" or "elf" if only some can     social: done with another person (or the cat)
//   only: just this one person can     ordered: only ever done when asked (never chosen by themselves)
export const ACTIONS = {
  snack: { label: "Grab a snack", ing: "Having a snack", going: "Off to grab a snack", obj: "fridge", spot: "fridge", mins: 10, gain: { hunger: 28, bladder: -4 }, icon: "🥪" },
  cook: { label: "Cook a family meal", ing: "Cooking dinner", going: "Off to cook dinner", obj: "cooker", spot: "cook", mins: 40, gain: { fun: 6, hunger: -2 }, who: "adult", icon: "🍳", makes: "meal" },
  eat: { label: "Have dinner", ing: "Having dinner", going: "Coming for dinner", obj: "table", spot: "seat", mins: 25, gain: { hunger: 70, social: 8, bladder: -6 }, icon: "🍽️", meal: true },
  tea: { label: "Make a cup of tea", ing: "Making a cup of tea", going: "Off to make a cup of tea", obj: "kettle", spot: "tea", mins: 12, gain: { energy: 10, fun: 6, hunger: 3, bladder: -8 }, icon: "☕" },
  hands: { label: "Wash hands", ing: "Washing their hands", going: "Off to wash their hands", obj: "sink", spot: "sink", mins: 5, gain: { hygiene: 14 }, icon: "🧼" },
  tv: { label: "Watch TV", ing: "Watching TV", going: "Off to watch TV", obj: "tv", spot: "sofa", mins: 45, gain: { fun: 42, energy: -3 }, icon: "📺" },
  read: { label: "Read a book", ing: "Reading a book", going: "Off to read a book", obj: "books", spot: "sofa", mins: 40, gain: { fun: 28, energy: -2 }, icon: "📖" },
  guitar: { label: "Play the guitar", ing: "Playing the guitar", going: "Off to play the guitar", obj: "guitar", spot: "sofa", mins: 30, gain: { fun: 36 }, who: "adult", icon: "🎸" },
  nap: { label: "Have a nap", ing: "Having a nap", going: "Off for a nap", obj: "sofa", spot: "napspot", mins: 70, gain: { energy: 34, fun: 2 }, icon: "💤" },
  run: { label: "Go for a run", ing: "Running on the treadmill", going: "Off for a run", obj: "treadmill", spot: "tread", mins: 30, gain: { fun: 14, energy: -16, hygiene: -18, hunger: -8 }, icon: "🏃" },
  fire: { label: "Warm up by the fire", ing: "Warming up by the fire", going: "Off to warm up by the fire", obj: "fireplace", spot: "fire", mins: 20, gain: { fun: 12, energy: 5 }, icon: "🔥" },
  tree: { label: "Admire the tree", ing: "Admiring the tree", going: "Off to look at the tree", obj: "tree", spot: "tree", mins: 10, gain: { fun: 14 }, icon: "🎄" },
  presents: { label: "Shake the presents", ing: "Shaking the presents", going: "Off to have a peek at the presents", obj: "tree", spot: "tree", mins: 6, gain: { fun: 20 }, icon: "🎁" },
  sleep: { label: "Go to bed", ing: "Asleep upstairs", going: "Off to bed", obj: "stairs", spot: "upstairs", mins: 0, gain: {}, icon: "😴", sleep: true },
  shower: { label: "Have a shower", ing: "In the shower", going: "Off for a shower", obj: "stairs", spot: "upstairs", mins: 15, gain: { hygiene: 85 }, icon: "🚿" },
  bath: { label: "Have a bath", ing: "In the bath", going: "Off for a bath", obj: "stairs", spot: "upstairs", mins: 40, gain: { hygiene: 75, fun: 8, energy: 3 }, icon: "🛁" },
  loo: { label: "Use the loo", ing: "In the loo", going: "Off to the loo", obj: "loo", spot: "loo", mins: 5, gain: { bladder: 100, hygiene: -4 }, icon: "🚽" },
  walk: { label: "Go for a walk", ing: "Out for a walk", going: "Heading out for a walk", obj: "frontdoor", spot: "frontdoor", mins: 50, gain: { fun: 26, energy: -8, social: 4, hygiene: -4 }, who: "adult", icon: "🌳" },
  fetch: { label: "Pick up Grandma from the bus", ing: "Picking Grandma up from the bus", going: "Off to pick Grandma up", obj: "frontdoor", spot: "frontdoor", mins: 120, gain: { social: 6, energy: -4 }, only: "josh", ordered: true, brings: "edwina", icon: "🚌" },
  leave: { label: "Go back to check on David", ing: "Going back to check on David", going: "Off to check on David", obj: "frontdoor", spot: "frontdoor", mins: 2, gain: {}, only: "edwina", ordered: true, leaves: true, icon: "👋" },
  invite: { label: "Invite Matt over", ing: "Inviting Matt over", going: "Inviting Matt over", obj: "frontdoor", mins: 0, gain: {}, ordered: true, invites: "matt", icon: "📱" },
  sing: { label: "Sing a song", ing: "Singing and dancing", going: "Off to sing a song", spot: "dance", mins: 20, gain: { fun: 25, social: 4 }, only: "matt", icon: "🎤" },
  gohome: { label: "Go home", ing: "Heading home", going: "Off home", obj: "frontdoor", spot: "frontdoor", mins: 2, gain: {}, only: "matt", ordered: true, leaves: true, icon: "👋" },
  arrive: { label: "Coming in", ing: "Coming in", going: "Coming in", spot: "frontdoor", mins: 5, gain: {}, ordered: true, hidden: true, icon: "🚪" },
  // When Grandma arrives, Hayley and Edwyn come to say hello while she waits in the hall
  welcome: { label: "Say hello", ing: "Saying hello to everyone", going: "Coming in", mins: 50, gain: { social: 30, fun: 8 }, ordered: true, hidden: true, icon: "💬" },
  greet: { label: "Say hello to", ing: "Saying hello to", going: "Coming to say hello to", mins: 30, gain: { social: 30, fun: 10 }, ordered: true, hidden: true, named: true, greet: true, icon: "👋" },
  // The flood, and putting it right
  tapoff: { label: "Turn the tap off", ing: "Turning the tap off", going: "Wading over to turn the tap off", obj: "sink", spot: "tapspot", mins: 2, gain: {}, who: "adult", stops: true, icon: "🚰" },
  mop: { label: "Mop up the water", ing: "Mopping up", going: "Fetching the mop", obj: "sink", spot: "mop", mins: 25, gain: { fun: -5, energy: -6 }, who: "adult", icon: "🧹" },
  splash: { label: "Splash in the water", ing: "Splashing about in the water", going: "Off to splash in the water", obj: "sink", spot: "puddle", mins: 15, gain: { fun: 40, hygiene: -12 }, who: "child", icon: "💦" },
  // The elves' own things
  shelf: { label: "Sit on a shelf", ing: "Sitting on the shelf, watching everyone", going: "Off to find a shelf", obj: "fireplace", spot: "shelf", mins: 60, gain: { fun: 8, mischief: 12 }, who: "elf", icon: "👀" },
  peek: { label: "Peek round the door", ing: "Peeking round the door", going: "Sneaking off to peek round the door", obj: "doorway", spot: "peek", mins: 15, gain: { mischief: 35, fun: 8 }, who: "elf", icon: "🫣" },
  dance: { label: "Have a dance", ing: "Dancing about", going: "Off for a dance", obj: "tree", spot: "edance", mins: 12, gain: { fun: 40 }, who: "elf", icon: "💃" },
  flood: { label: "Flood the house", ing: "Turning the tap on full", going: "Sneaking over to the sink", obj: "sink", spot: "elfsink", mins: 3, gain: { mischief: 100, fun: 25 }, who: "elf", ordered: true, floods: true, icon: "🌊" },
  feed: { label: "Feed Sally", ing: "Feeding Sally", going: "Off to feed Sally", obj: "bowl", spot: "bowl", mins: 4, gain: { fun: 3 }, icon: "🥫", fills: "bowl" },
  chat: { label: "Chat with", ing: "Chatting with", going: "Going to chat with", social: "person", mins: 15, gain: { social: 30, fun: 5 }, icon: "💬" },
  joke: { label: "Tell a joke to", ing: "Telling a joke to", going: "Going to tell a joke to", social: "person", mins: 8, gain: { fun: 14, social: 10 }, icon: "😂" },
  hug: { label: "Hug", ing: "Hugging", going: "Going to hug", social: "person", mins: 4, gain: { social: 20, fun: 3 }, icon: "🤗" },
  tickle: { label: "Tickle", ing: "Tickling", going: "Going to tickle", social: "child", mins: 5, gain: { fun: 16, social: 8 }, who: "adult", icon: "🤭" },
  pet: { label: "Stroke", ing: "Stroking", going: "Going to stroke", social: "cat", mins: 6, gain: { fun: 9, social: 10 }, icon: "🐱", catGain: { fun: 30 } },
  play: { label: "Play with", ing: "Playing with", going: "Going to play with", social: "cat", mins: 10, gain: { fun: 18 }, icon: "🧶", catGain: { fun: 40, energy: -8 } }
};
// Which actions each clickable thing offers
export const MENUS = {
  fridge: ["snack"], cooker: ["cook"], table: ["eat"], kettle: ["tea"], sink: ["hands", "tapoff", "mop", "splash", "flood"],
  rack: ["shelf"], doorway: ["peek"],
  sofa: ["tv", "read", "nap"], tv: ["tv"], books: ["read"], guitar: ["guitar"], treadmill: ["run"],
  fireplace: ["fire", "shelf"], tree: ["tree", "presents", "dance"], stairs: ["sleep", "shower", "bath"], loo: ["loo"], frontdoor: ["walk", "fetch", "invite", "leave", "gohome"], bowl: ["feed"]
};

// The cat's own pastimes
const CAT_SPOTS = ["cattower", "chaise", "fire", "tree", "bowl"];
const CAT_WANDER = ["lmid", "hlow", "kmid", "kfront", "hmid", "ltree"];

const clamp = v => Math.max(0, Math.min(100, v));
// A real entry in one of our own lists (never something like "constructor" from a broken save)
export const own = (list, key) => typeof key === "string" && Object.hasOwn(list, key);
// How much faster than normal things are going (pauses between activities shrink to match)
const pace = state => (SPEEDS[state.speed] || SPEEDS[1]) / SPEEDS[1];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const rnd = (a, b) => a + Math.random() * (b - a);
export const minuteOfDay = clock => ((clock % 1440) + 1440) % 1440;
export const dayOf = clock => Math.floor(clock / 1440) + 1;
export function clockText(clock) {
  const m = Math.floor(minuteOfDay(clock)), h = Math.floor(m / 60), mm = String(m % 60).padStart(2, "0");
  return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? "am" : "pm"}`;
}
const isNight = (clock, kind) => { const m = minuteOfDay(clock); return kind === "child" ? (m >= 19.5 * 60 || m < 7.5 * 60) : (m >= 22 * 60 || m < 6.5 * 60); };

/* ---------- A fresh household ---------- */

export function newHousehold() {
  const sim = (at, needs, extra = {}) => ({ p: [...NODES[at]], at, spot: null, walk: null, act: null, needs, queue: [], face: 1, idle: 0, by: "", ...extra });
  return {
    clock: 8 * 60,   // day 1, 8am
    speed: 1,
    meals: 0,
    bowl: 1,
    mattAt: 0,   // when Matt's due at the door (server time), once he's been invited
    tap: false,  // the kitchen tap's running (an elf turned it on)
    water: 0,    // how flooded the house is, 0 to 1
    log: [],
    sims: {
      josh: sim("kmid", { hunger: 62, energy: 82, fun: 58, social: 60, hygiene: 74, bladder: 66 }),
      hayley: sim("lfire", { hunger: 55, energy: 76, fun: 64, social: 58, hygiene: 80, bladder: 72 }),
      edwyn: sim("ltree", { hunger: 50, energy: 90, fun: 46, social: 62, hygiene: 70, bladder: 64 }),
      sally: sim("kcat", { hunger: 40, energy: 70, fun: 50 }),
      jingle: sim("lmid", { fun: 70, mischief: 45 }),
      tinsel: sim("kmid", { fun: 60, mischief: 55 })
    }
  };
}

const WELCOME = NODES.hup;                         // just inside the front door
const AROUND = [[-42, 6], [42, 8], [0, 30]];      // where people stand to say hello: either side, then in front

// Grandma at the front door, about to come in (a couple of seconds after Josh)
export function newVisitor(state, id) {
  return {
    p: [...SPOTS.frontdoor.at], at: null, spot: "frontdoor", walk: null,
    act: { k: "arrive", tg: null, spot: "frontdoor", phase: "do", st: state.clock, mins: ACTIONS.arrive.mins, auto: true, by: "" },
    needs: { hunger: 72, energy: 80, fun: 70, social: 55, hygiene: 88, bladder: 75 }, queue: [], face: 1, idle: 0, by: ""
  };
}

/* ---------- Walking ---------- */

// A walk is a list of points [x, y, portal] covered at `v` pixels a second from time `t0`.
// A portal point means "through a doorway": you vanish and reappear there.
const PORTAL_MS = 900;
function walkLegs(w) {
  const legs = [];
  let t = w.t0;
  for (let i = 1; i < w.pts.length; i++) {
    const a = w.pts[i - 1], b = w.pts[i], ms = b[2] ? PORTAL_MS : (dist(a, b) / w.v) * 1000;
    legs.push({ a, b, t, ms, portal: !!b[2] });
    t += ms;
  }
  return legs;
}
export const walkEnd = w => walkLegs(w).reduce((e, l) => Math.max(e, l.t + l.ms), w.t0);

// Where someone is at a moment, which way they face, and how visible they are (for doorways)
export function posAt(s, now) {
  const w = s.walk;
  if (!w || !w.pts || w.pts.length < 2) return { p: s.p, face: s.face, alpha: 1, moving: false };
  if (w.pausedAt) now = w.pausedAt;
  for (const leg of walkLegs(w)) {
    if (now > leg.t + leg.ms) continue;
    const k = Math.max(0, Math.min(1, (now - leg.t) / (leg.ms || 1)));
    if (leg.portal) return { p: k < 0.5 ? leg.a : leg.b, face: s.face, alpha: Math.abs(1 - 2 * k), moving: true };
    const face = leg.b[0] > leg.a[0] + 1 ? 1 : leg.b[0] < leg.a[0] - 1 ? -1 : s.face;
    return { p: [leg.a[0] + (leg.b[0] - leg.a[0]) * k, leg.a[1] + (leg.b[1] - leg.a[1]) * k], face, alpha: 1, moving: true, dir: [leg.b[0] - leg.a[0], leg.b[1] - leg.a[1]] };
  }
  const last = w.pts[w.pts.length - 1];
  return { p: [last[0], last[1]], face: s.face, alpha: 1, moving: false };
}

function stopWalking(s, now) {
  if (!s.walk) return;
  const here = posAt(s, now);
  s.p = here.p.slice();
  s.face = here.face;
  s.walk = null;
  s.at = null;
}

// Walk to a point by way of the house's paths
function walkTo(state, id, dest, destNode, now, extra = []) {
  const s = state.sims[id];
  stopWalking(s, now);
  const from = s.at || nearestNode(s.p);
  const steps = route(from, destNode) || [];
  const pts = [[s.p[0], s.p[1], 0]];
  if (!s.at) pts.push([...NODES[from], 0]);
  for (const step of steps) pts.push([...NODES[step.id], step.portal ? 1 : 0]);
  if (dest) pts.push([dest[0], dest[1], 0]);
  for (const p of extra) pts.push([p[0], p[1], 0]);
  // Leave out points you're already standing on
  const clean = [pts[0]];
  for (const p of pts.slice(1)) if (p[2] || dist(p, clean[clean.length - 1]) > 2) clean.push(p);
  s.at = dest ? null : destNode;
  if (clean.length < 2) { s.walk = null; return 0; }
  const rate = SPEEDS[state.speed] || SPEEDS[1];
  s.walk = { pts: clean, t0: now, v: CAST[id].speed * (rate / SPEEDS[1]) * wade(state) };
  return walkEnd(s.walk);
}

// Hop up onto (or down off) somewhere off the floor, in a twinkle: gone from here, and there a moment later
function hop(state, id, to, now) {
  const s = state.sims[id], rate = SPEEDS[state.speed] || SPEEDS[1], pt = [to[0], to[1], 1];
  if (s.walk) s.walk.pts.push(pt);
  else s.walk = { pts: [[s.p[0], s.p[1], 0], pt], t0: now, v: CAST[id].speed * (rate / SPEEDS[1]) };
  s.at = null;
}

/* ---------- Choosing and doing things ---------- */

const busyWith = (state, spot, except) => present(state).some(id => id !== except && state.sims[id].act?.spot === spot);
const SOFA = ["sofa1", "sofa2", "chaise"], SEATS = ["seat1", "seat2", "seat3"];
const SHELVES = ["mantel", "rack"], EDANCE = ["edance1", "edance2", "edance3"], MOPS = ["mop1", "mop2", "mop3"];
// The spots an action can use ("sofa" means any of the sofa's seats, and so on)
const spotList = kind => ({ sofa: SOFA, seat: SEATS, shelf: SHELVES, edance: EDANCE, mop: MOPS })[kind] || [kind];
// Spots that overlap: someone napping along the sofa takes up both of its seats
const CLASH = { napspot: ["sofa1", "sofa2"], sofa1: ["napspot"], sofa2: ["napspot"] };
function freeSpot(state, kind, id) {
  if (SPOTS[kind]?.pose === "away") return kind;
  return spotList(kind).find(sp => !busyWith(state, sp, id) && !(CLASH[sp] || []).some(o => busyWith(state, o, id))) || null;
}
const away = s => !!s.act && s.act.phase === "do" && SPOTS[s.act.spot]?.pose === "away";

// Can this person do this right now? Returns a reason if not.
export function whyNot(state, id, k, tg, inside) {
  const a = own(ACTIONS, k) ? ACTIONS[k] : null, me = CAST[id];
  if (!a || !own(CAST, id) || id === "sally") return "That's not something they can do";
  if (a.hidden && !inside) return "That's not something they can do"; // (the household starts these itself)
  if (a.only && a.only !== id) return `Only ${CAST[a.only].name} can do that`;
  if (me.kind === "elf" && a.who !== "elf") return "Elves don't do that sort of thing";
  if (a.who && a.who !== me.kind) return a.who === "adult" ? `${me.name} is too young for that` : a.who === "elf" ? "Only the elves get up to that" : "That's just for children";
  if (a.floods && state.tap) return "The tap's already running";
  if (a.stops && !state.tap) return "The tap isn't running";
  if (k === "mop" && state.tap) return "Turn the tap off first";
  if (k === "mop" && !(state.water > 0)) return "There's nothing to mop up";
  if (k === "splash" && !state.tap && !(state.water >= 0.05)) return "There's no water to splash in";
  if (a.brings && state.sims[a.brings]) return "Grandma's already here";
  if (a.invites && GUESTS.includes(id)) return "Only the family can invite people over";
  if (a.invites && state.sims[a.invites]) return `${CAST[a.invites].name}'s already here`;
  if (a.invites && state.mattAt) return `${CAST[a.invites].name}'s on his way`;
  if (a.brings && state.sims[id]?.act?.k === k) return `${me.name} is already on his way`;
  if (a.meal && state.meals <= 0) return "There's no dinner yet: someone needs to cook first";
  if (a.social) {
    const t = own(state.sims, tg) ? state.sims[tg] : null;
    if (!t || tg === id) return "Pick someone to do that with";
    if (CAST[tg].kind === "elf") return "The elves won't keep still for that";
    if (a.social === "cat" ? tg !== "sally" : tg === "sally") return "That's not something to do with them";
    if (a.social === "child" && CAST[tg].kind !== "child") return `You can't ${a.label.toLowerCase()} ${CAST[tg].name}`;
    if (away(t)) return `${CAST[tg].name} isn't downstairs right now`;
    if (t.act?.k === "nap" && t.act.phase === "do") return `${CAST[tg].name} is having a nap`;
  }
  return "";
}

// Someone else is using it right now (an order waits its turn; people choosing for themselves pick something else)
export function busyNow(state, id, k) {
  const a = own(ACTIONS, k) ? ACTIONS[k] : null;
  if (!a || a.social || !a.spot || freeSpot(state, a.spot, id)) return "";
  if (a.spot === "sofa") return "The sofa's full";
  if (a.spot === "seat") return "Every seat's taken";
  const spots = [a.spot, ...(CLASH[a.spot] || [])];
  const who = present(state).find(o => o !== id && spots.includes(state.sims[o].act?.spot));
  return who ? `${CAST[who].name} is using it` : "Someone's using it";
}

function say(state, text) {
  state.log.push({ t: Math.round(state.clock), m: text });
  if (state.log.length > 6) state.log.shift();
}

// Start doing something: false if it can't be done, "wait" if someone else is using it
function begin(state, id, job, now) {
  const s = state.sims[id], a = ACTIONS[job.k];
  if (whyNot(state, id, job.k, job.tg, true)) return false;
  if (busyNow(state, id, job.k)) return "wait";
  let spot = null, dest = null, node = null, extra = [];
  if (a.greet) {
    // Saying hello: stand round her in the hall (or wherever she's got to), without interrupting her
    const t = state.sims[job.tg];
    if (!t) return false;
    if (away(t) && t.act?.k !== "arrive") return "wait";
    const there = t.act?.k === "arrive" || t.act?.k === "welcome" ? WELCOME : t.walk ? t.walk.pts[t.walk.pts.length - 1] : t.p;
    const n = present(state).filter(o => o !== id && state.sims[o].act?.k === job.k && state.sims[o].act.tg === job.tg).length;
    const off = AROUND[n % AROUND.length];
    dest = [there[0] + off[0], there[1] + off[1]];
    node = nearestNode(dest);
    s.act = { k: job.k, tg: job.tg, spot: null, phase: "walk", st: state.clock, mins: a.mins, auto: !!job.auto, by: job.by || "" };
    s.spot = null;
    walkTo(state, id, dest, node, now);
    if (!s.walk) arrive(state, id, now);
    return true;
  }
  if (a.social) {
    const t = state.sims[job.tg];
    endSocial(state, job.tg, now);
    // The other person stops what they're doing and waits (and picks it up again later if they were asked to do it)
    if (t.act && !t.act.listen && job.tg !== "sally" && !t.act.auto && t.act.k !== "potter" && t.queue.length < 6) t.queue.unshift({ k: t.act.k, tg: t.act.tg, by: t.act.by });
    stopWalking(t, now);
    const tp = t.p, seat = t.spot && SPOTS[t.spot].pose === "sit" ? t.spot : null;
    const side = s.p[0] < tp[0] ? -1 : 1;
    if (seat) { dest = null; node = SPOTS[seat].node; }
    else { dest = [tp[0] + side * (job.tg === "sally" ? 30 : 40), tp[1] + 3]; node = nearestNode(dest); }
    t.act = { k: job.k, tg: id, listen: true, phase: "wait", st: state.clock, mins: a.mins + 30, spot: seat };
    if (!seat) { t.face = -side; t.spot = null; }
  } else {
    spot = freeSpot(state, a.spot, id);
    const sp = SPOTS[spot];
    dest = sp.hop ? null : sp.at;
    node = sp.node;
    if (sp.climb) { dest = sp.climb[0]; extra = sp.climb.slice(1); }
  }
  s.act = { k: job.k, tg: job.tg || null, spot, phase: "walk", st: state.clock, mins: a.mins, auto: !!job.auto, by: job.by || "" };
  s.spot = null;
  if (job.by) s.by = job.by;
  walkTo(state, id, dest, node, now, extra);
  if (spot && SPOTS[spot].hop) hop(state, id, SPOTS[spot].at, now);
  if (!s.walk) arrive(state, id, now);
  return true;
}

// Stop any conversation this person is part of, on both sides
function endSocial(state, id, now) {
  const s = state.sims[id], act = s.act;
  if (!act || !(ACTIONS[act.k]?.social)) return;
  const other = state.sims[act.tg];
  if (other?.act && other.act.tg === id && ACTIONS[other.act.k]?.social) {
    if (other.act.phase === "do") finish(state, act.tg, now);
    else { stopWalking(other, now); other.act = null; }
  }
  if (act.phase === "do") finish(state, id, now);
  else { stopWalking(s, now); s.act = null; }
}

function arrive(state, id, now) {
  const s = state.sims[id], act = s.act;
  if (!act) return;
  const a = ACTIONS[act.k] || CAT_ACTIONS[act.k];
  if (act.listen) return;
  if (a && a.social) {
    const t = state.sims[act.tg];
    if (!t || !t.act || t.act.tg !== id || away(t)) { s.act = null; return; } // they wandered off
    s.face = posAt(t, now).p[0] >= s.p[0] ? 1 : -1;
    t.face = -s.face;
    t.act.phase = "do";
    t.act.st = state.clock;
    t.act.mins = a.mins;
  }
  if (a && a.meal) {
    if (state.meals <= 0) { s.act = null; say(state, `${CAST[id].name} found the dinner had all gone`); return; }
    state.meals -= 1;
  }
  if (act.k === "catEat") {
    if (state.bowl <= 0) { s.act = null; return; }
    state.bowl -= 1;
  }
  if (a?.greet) {
    const t = state.sims[act.tg];
    if (!t) { s.act = null; return; }
    const there = t.act?.k === "arrive" || t.act?.k === "welcome" ? WELCOME : posAt(t, now).p;
    s.face = there[0] >= s.p[0] ? 1 : -1;
  }
  act.phase = "do";
  act.st = state.clock;
  if (act.spot) { s.spot = act.spot; s.face = SPOTS[act.spot].face; }
}

// Stop doing something. Only something done to the end (done) makes dinner or fills Sally's bowl.
function finish(state, id, now, done) {
  const s = state.sims[id], act = s.act;
  if (!act) return;
  const a = ACTIONS[act.k] || CAT_ACTIONS[act.k];
  s.act = null;
  s.idle = now + rnd(800, 2200) / pace(state);
  if (a?.makes === "meal" && done) {
    state.meals = 3;
    say(state, `${CAST[id].name} cooked dinner for everyone`);
    if (s.queue.length < 6) s.queue.unshift({ k: "eat", by: act.by, auto: act.auto });
  }
  if (a?.fills === "bowl" && done) { state.bowl = 3; say(state, `${CAST[id].name} fed Sally`); }
  if (a?.floods && done) startFlood(state, id, now);
  if (a?.stops && done && state.tap) { state.tap = false; say(state, `${CAST[id].name} turned the tap off. Time to mop up!`); }
  if (act.k === "sleep") say(state, `${CAST[id].name} is up and about`);
  // Back from the bus stop with Grandma, who follows him in a moment later
  if (a?.brings && done && !state.sims[a.brings]) {
    state.sims[a.brings] = newVisitor(state, a.brings);
    say(state, `${CAST[id].name} is back with Grandma`);
    comeAndSayHello(state, a.brings, now);
  }
  if (a?.leaves && done) { goHome(state, id, now); return; }
  // Come back from out of sight: down the stairs, in through the door, or out of the loo
  const sp = act.spot && SPOTS[act.spot];
  if (sp && sp.pose === "away") {
    const back = sp.climb ? [...sp.climb].reverse().slice(1) : [];
    s.p = [...sp.at];
    s.at = null;
    s.spot = null;
    const rate = SPEEDS[state.speed] || SPEEDS[1];
    const pts = [[sp.at[0], sp.at[1], 0], ...back.map(p => [p[0], p[1], 0]), [...NODES[sp.node], 0]];
    s.walk = { pts, t0: now, v: CAST[id].speed * (rate / SPEEDS[1]) * wade(state) };
    s.at = sp.node;
  }
  // Hopping back down off a shelf or the worktop
  else if (sp && sp.hop) {
    s.p = [...sp.at];
    s.spot = null;
    s.walk = null;
    hop(state, id, NODES[sp.node], now);
    s.at = sp.node;
  }
  // Getting up from a seat: step back onto the path
  else if (sp && sp.pose !== "stand") {
    s.spot = null;
    walkTo(state, id, null, sp.node, now);
  } else s.spot = null;
  // Grandma's in: she steps into the hall and waits there while everyone says hello
  if (act.k === "arrive" && done) {
    if (s.walk) s.walk.pts.push([WELCOME[0], WELCOME[1], 0]);
    else walkTo(state, id, null, "hup", now);
    s.at = "hup";
    s.act = { k: "welcome", tg: null, spot: null, phase: "walk", st: state.clock, mins: ACTIONS.welcome.mins, auto: true, by: "" };
  }
}

// The family stop what they're doing (unless they're in bed for the night, or out of the house) and
// come to say hello: Hayley and Edwyn for Grandma (Josh brought her), and Josh too for Matt.
// Something they were asked to do is picked up again afterwards.
function comeAndSayHello(state, guest, now) {
  for (const o of guest === "edwina" ? ["hayley", "edwyn"] : ["josh", "hayley", "edwyn"]) {
    const s = state.sims[o];
    if (!s || (s.act?.k === "sleep" && s.act.phase === "do" && isNight(state.clock, CAST[o].kind))) continue;
    if (s.act?.spot === "frontdoor" && s.act.phase === "do") continue; // (out, or off to the bus stop)
    dropEverything(state, o, { k: "greet", tg: guest }, now);
  }
}

// Stop what they're doing (picking it up again later if they were asked to do it) and do this next
function dropEverything(state, o, job, now) {
  const s = state.sims[o], act = s.act;
  if (act && !act.auto && !act.listen && act.k !== "potter" && act.k !== job.k && s.queue.length < 6) s.queue.unshift({ k: act.k, tg: act.tg, by: act.by });
  if (act) {
    if (ACTIONS[act.k]?.social) endSocial(state, o, now);
    else if (act.phase === "do") finish(state, o, now);
    else { stopWalking(s, now); s.act = null; }
  }
  if (o === "sally") { s.idle = now; return; } // (she decides for herself what to do next)
  s.queue = s.queue.filter(j => j.k !== job.k);
  s.queue.unshift({ k: job.k, tg: job.tg || null, auto: true });
  s.idle = now; // straight away (once they're back down the stairs, if they were up there)
}

// An elf has turned the kitchen tap on full. The nearest grown-up who's in (woken up, if they're all in
// bed) wades over to turn it off, Edwyn comes to splash about, Sally runs upstairs, and the elves dance.
function startFlood(state, id, now) {
  state.tap = true;
  say(state, `${CAST[id].name} turned the kitchen tap on full! The house is flooding`);
  const out = o => state.sims[o].act?.spot === "frontdoor" && state.sims[o].act.phase === "do";
  const inBed = o => state.sims[o].act?.k === "sleep" && state.sims[o].act.phase === "do";
  const grownUps = peopleHere(state).filter(o => CAST[o].kind === "adult" && o !== "edwina" && !out(o));
  const awake = grownUps.filter(o => !inBed(o)), pool = awake.length ? awake : grownUps;
  const tap = SPOTS.tapspot.at, far = o => dist(posAt(state.sims[o], now).p, tap);
  const who = pool.sort((a, b) => far(a) - far(b))[0];
  if (who) dropEverything(state, who, { k: "tapoff" }, now);
  const e = state.sims.edwyn;
  if (e && !inBed("edwyn") && !out("edwyn")) dropEverything(state, "edwyn", { k: "splash" }, now);
  const c = state.sims.sally;
  if (c && !away(c)) dropEverything(state, "sally", {}, now);
  for (const o of ELVES) if (o !== id && state.sims[o]) dropEverything(state, o, { k: "dance" }, now);
}

// A visitor going home: gone from the house, and anyone waiting to do something with them forgets it
function goHome(state, id, now) {
  delete state.sims[id];
  for (const o of present(state)) {
    const t = state.sims[o];
    t.queue = t.queue.filter(j => j.tg !== id);
    if (t.act?.tg === id) {
      if (t.act.phase === "do") finish(state, o, now);
      else { stopWalking(t, now); t.act = null; }
    }
  }
  say(state, GOODBYE[id] || `${CAST[id].name}'s gone home`);
}

// Apply an action's effects for some game minutes
function progress(state, id, dMin, now) {
  const s = state.sims[id], act = s.act;
  const a = ACTIONS[act.k] || CAT_ACTIONS[act.k];
  if (!a) { s.act = null; return; }
  const gain = act.listen && id === "sally" ? a.catGain || {} : a.gain;
  if (act.k === "welcome") {
    for (const [k, v] of Object.entries(a.gain)) s.needs[k] = clamp(s.needs[k] + (v / act.mins) * dMin);
    const coming = present(state).some(o => o !== id && ((state.sims[o].act?.k === "greet" && state.sims[o].act.tg === id) || state.sims[o].queue.some(j => j.k === "greet" && j.tg === id)));
    if (state.clock - act.st >= act.mins || (!coming && state.clock - act.st > 6)) finish(state, id, now, true);
    return;
  }
  if (act.k === "sleep") {
    s.needs.energy = clamp(s.needs.energy + 0.27 * dMin);
    // Stay in bed through the night; get up in the morning once rested (or when fully rested in the day)
    const night = isNight(state.clock, CAST[id].kind), m = minuteOfDay(state.clock);
    const urgent = s.needs.bladder < 12 || s.needs.hunger < 8;
    if (urgent || (!night && (s.needs.energy >= 99.5 || (m < 11 * 60 && s.needs.energy > 75)))) finish(state, id, now, true);
    return;
  }
  if (act.k === "mop") {
    state.water = Math.max(0, state.water - WATER.mop * dMin);
    if (state.water <= 0) { finish(state, id, now, true); return; }
  }
  for (const [k, v] of Object.entries(gain)) if (k in s.needs) s.needs[k] = clamp(s.needs[k] + (v / Math.max(1, act.mins)) * dMin);
  if (state.clock - act.st >= act.mins) {
    finish(state, id, now, true);
    if (a.social && !act.listen) { const t = state.sims[act.tg]; if (t?.act?.listen && t.act.tg === id) finish(state, act.tg, now, true); }
  }
}

// How much each need counts for when people choose what to do for themselves
const WEIGHT = { hunger: 1.15, energy: 1, fun: 1, social: 0.9, hygiene: 0.6, bladder: 1.25 };

// A score for how much an action would help right now (higher is better)
function appeal(state, id, k, tg, now) {
  const s = state.sims[id], a = ACTIONS[k];
  let score = 0;
  for (const [need, v] of Object.entries(a.gain)) {
    const have = s.needs[need];
    if (have === undefined) continue;
    const urgency = (WEIGHT[need] || 1) * (1 + 3.5 * Math.pow((100 - have) / 100, 2));
    score += v > 0 ? Math.min(v, 100 - have) * urgency : v * 0.35 * urgency;
  }
  const night = isNight(state.clock, CAST[id].kind), m = minuteOfDay(state.clock);
  const urgent = Object.entries(a.gain).some(([need, v]) => v > 0 && s.needs[need] < 30);
  if (k === "sleep") {
    const e = s.needs.energy;
    score = e < 30 ? 400 : night && e < 92 ? 260 : night ? 60 : e < 45 ? 120 : -50;
  } else if (night && !urgent) score *= 0.4;
  if (k === "loo" && s.needs.bladder < 30) score += 150;
  if (k === "eat") score += 40;          // dinner's ready: come and eat
  const mealtime = (m >= 12 * 60 && m < 13.5 * 60) || (m >= 17 * 60 && m < 19 * 60);
  const here = peopleHere(state);
  const familyHunger = here.reduce((t, p) => t + state.sims[p].needs.hunger, 0) / here.length;
  const someoneCooking = here.some(p => p !== id && state.sims[p].act?.k === "cook");
  if (k === "cook") score = state.meals > 0 || someoneCooking ? -200 : mealtime || familyHunger < 45 ? 90 + (100 - familyHunger) * 0.8 : -10;
  if (k === "snack" && (state.meals > 0 || someoneCooking)) score -= 60;
  if (k === "feed") score = state.bowl > 0 ? -100 : state.sims.sally.needs.hunger < 45 ? 70 : -20;
  if (k === "presents" && CAST[id].kind === "child") score *= 1.6;
  if (k === "sing") score = !night && Math.random() < 0.15 ? 70 : -100; // Matt bursts into song now and again
  if (k === "tapoff") score = 600;                                         // (only when it's running: see whyNot)
  if (k === "mop") score = 150;                                            // (only when there's water)
  if (k === "splash") score = 130;
  // Long things cost time; and not too far away
  score -= (a.mins || 0) * 0.35;
  const spot = a.social ? null : SPOTS[spotList(a.spot)[0]];
  const there = a.social ? posAt(state.sims[tg], now).p : spot.at;
  score -= dist(s.p, there) / 45;
  return score * rnd(0.8, 1.2);
}

// Doing their own thing when nobody's told them what to do
function autonomy(state, id, now) {
  const s = state.sims[id];
  if (id === "sally") return catAutonomy(state, now);
  if (CAST[id].kind === "elf") return elfAutonomy(state, id, now);
  const options = [];
  for (const k of Object.keys(ACTIONS)) {
    const a = ACTIONS[k];
    if (a.ordered) continue;
    if (a.social) {
      const targets = a.social === "cat" ? ["sally"] : peopleHere(state).filter(p => p !== id && (a.social !== "child" || CAST[p].kind === "child"));
      for (const tg of targets) {
        if (whyNot(state, id, k, tg)) continue;
        const t = state.sims[tg];
        if (t.act && ACTIONS[t.act.k]?.social) continue;                                              // already talking to someone
        if (tg !== "sally" && ((t.act && !t.act.auto) || t.queue.length)) continue;                  // busy with (or about to do) something they were asked to do
        options.push({ k, tg, score: appeal(state, id, k, tg, now) * (t.act?.k === "sleep" ? 0 : 1) });
      }
    } else if (!whyNot(state, id, k) && !busyNow(state, id, k)) options.push({ k, score: appeal(state, id, k, null, now) });
  }
  options.sort((x, y) => y.score - x.score);
  const pick = options[0];
  if (!pick || pick.score < 8) {
    // Nothing pressing: potter about
    const spots = Object.keys(NODES).filter(n => n !== s.at);
    const to = spots[Math.floor(Math.random() * spots.length)];
    s.act = { k: "potter", phase: "walk", st: state.clock, mins: 0, auto: true };
    walkTo(state, id, null, to, now);
    if (!s.walk) s.act = null;
    s.idle = now + rnd(2000, 5000) / pace(state);
    return;
  }
  begin(state, id, { k: pick.k, tg: pick.tg, auto: true }, now);
}

/* ---------- The elves ---------- */

// In the day the elves mostly sit on a shelf, watching; when everyone's in bed they get up to more.
// While the tap's running they dance about in the water.
function elfAutonomy(state, id, now) {
  const s = state.sims[id], night = isNight(state.clock, "adult"), r = Math.random();
  const sit = night ? 0.25 : 0.55;
  let k = null;
  if (state.tap) k = "dance";
  else if (s.needs.mischief < 35 && r < 0.5) k = "peek";
  else if (r < sit) k = "shelf";
  else if (r < sit + 0.15) k = "peek";
  else if (r < sit + 0.27) k = "dance";
  if (k && !whyNot(state, id, k) && !busyNow(state, id, k) && begin(state, id, { k, auto: true }, now) === true) return;
  // A sneaky wander
  const spots = Object.keys(NODES).filter(n => n !== s.at);
  s.act = { k: "potter", phase: "walk", st: state.clock, mins: 0, auto: true };
  walkTo(state, id, null, spots[Math.floor(Math.random() * spots.length)], now);
  if (!s.walk) s.act = null;
  s.idle = now + rnd(1500, 4000) / pace(state);
}

/* ---------- Sally the cat ---------- */

const CAT_ACTIONS = {
  catEat: { label: "Eating her dinner", mins: 6, gain: { hunger: 60 }, icon: "🐟" },
  catNap: { label: "Napping", mins: 90, gain: { energy: 60, fun: 3 }, icon: "💤" },
  catSit: { label: "Watching the world go by", mins: 20, gain: { fun: 8 }, icon: "👀" },
  meow: { label: "Asking for her dinner", mins: 12, gain: {}, icon: "😿" },
  catHide: { label: "Hiding upstairs from the water", mins: 30, gain: {}, icon: "🙀" }
};

function catAutonomy(state, now) {
  const c = state.sims.sally, n = c.needs;
  let k = "catSit", spotId = CAT_SPOTS[Math.floor(Math.random() * CAT_SPOTS.length)], dest = null, node = null;
  if (state.tap || state.water > 0.05) { k = "catHide"; spotId = "upstairs"; } // cats and water don't mix
  else if (n.hunger < 45 && state.bowl > 0) { k = "catEat"; spotId = "bowl"; }
  else if (n.hunger < 30) {
    // Go and sit by somebody, meowing
    const people = peopleHere(state).filter(p => !away(state.sims[p]));
    if (people.length) {
      const near = people.map(p => ({ p, d: dist(posAt(state.sims[p], now).p, c.p) })).sort((a, b) => a.d - b.d)[0].p;
      const tp = posAt(state.sims[near], now).p;
      dest = [tp[0] + 26, tp[1] + 4];
      node = nearestNode(dest);
      k = "meow";
      spotId = null;
      if (Math.random() < 0.5) say(state, "Sally wants her dinner");
    }
  } else if (n.energy < 40) { k = "catNap"; spotId = ["chaise", "cattower", "fire"][Math.floor(Math.random() * 3)]; }
  else if (Math.random() < 0.35) {
    // A wander
    const to = CAT_WANDER[Math.floor(Math.random() * CAT_WANDER.length)];
    c.act = { k: "catSit", phase: "walk", st: state.clock, mins: rnd(6, 14), spot: null, auto: true };
    walkTo(state, "sally", null, to, now);
    if (!c.walk) arrive(state, "sally", now);
    return;
  }
  if (spotId && spotId !== "upstairs" && busyWith(state, spotId, "sally")) spotId = "cattower";
  let extra = [];
  if (spotId) { dest = SPOTS[spotId].at; node = SPOTS[spotId].node; }
  if (spotId && SPOTS[spotId].climb) { dest = SPOTS[spotId].climb[0]; extra = SPOTS[spotId].climb.slice(1); }
  c.act = { k, phase: "walk", st: state.clock, mins: CAT_ACTIONS[k].mins * rnd(0.8, 1.3), spot: spotId, auto: true };
  walkTo(state, "sally", dest, node, now, extra);
  if (!c.walk) arrive(state, "sally", now);
}

/* ---------- Orders from players ---------- */

// { s: who, k: action, tg: with whom, by: player's name }, or { s, cancel: "now" | queue index }
export function command(state, cmd, now) {
  const id = cmd.s, s = own(state.sims, id) ? state.sims[id] : null;
  if (!s || id === "sally") return "";
  if (cmd.cancel !== undefined) {
    if (cmd.cancel === "now") {
      if (s.act) {
        if (ACTIONS[s.act.k]?.social) endSocial(state, id, now);
        else if (s.act.phase === "do") finish(state, id, now);
        else { stopWalking(s, now); s.act = null; }
        s.idle = now + 6000; // stand still a moment rather than rushing off again
      }
    } else s.queue.splice(cmd.cancel | 0, 1);
    return "";
  }
  const why = whyNot(state, id, cmd.k, cmd.tg);
  if (why) return why;
  // Inviting Matt over happens straight away (a quick message): he's at the door 10 seconds later
  if (ACTIONS[cmd.k].invites) {
    state.mattAt = now + MATT_DELAY;
    say(state, `${CAST[id].name} invited Matt over`);
    return "";
  }
  if (s.queue.length >= 4) return `${CAST[id].name} has enough to do already`;
  if (ACTIONS[cmd.k].brings && s.queue.some(j => j.k === cmd.k)) return `${CAST[id].name} is already going`; // (picking up something interrupted can make it up to six)
  s.queue.push({ k: cmd.k, tg: cmd.tg || null, by: String(cmd.by || "").slice(0, 16) });
  // Something they chose for themselves gives way to an order (sleep too: you can wake people up).
  // So does waiting for, or listening to, someone who came over of their own accord.
  const partner = s.act?.listen ? state.sims[s.act.tg]?.act : null;
  if (s.act && (s.act.auto || s.act.k === "potter" || (partner && partner.auto && partner.tg === id))) {
    if (ACTIONS[s.act.k]?.social) endSocial(state, id, now);   // let the other person go too
    else if (s.act.phase === "do") finish(state, id, now);
    else { stopWalking(s, now); s.act = null; }
  }
  return "";
}

/* ---------- One step of household time ---------- */

export function rate(state) {
  const base = SPEEDS[state.speed] ?? SPEEDS[1];
  if (!base) return 0;
  const asleep = peopleHere(state).every(p => state.sims[p].act?.k === "sleep" && state.sims[p].act.phase === "do");
  return asleep ? Math.max(base, NIGHT_RATE) : base;
}

export function step(state, now, dtSeconds) {
  const r = rate(state);
  if (!r) return;
  // Matt's here (once the game's running): in through the front door, and everyone comes to say hello
  if (state.mattAt && now >= state.mattAt) {
    state.mattAt = 0;
    if (!state.sims.matt) {
      state.sims.matt = newVisitor(state, "matt");
      say(state, "Matt's here");
      comeAndSayHello(state, "matt", now);
    }
  }
  const dMin = Math.max(0, Math.min(dtSeconds, 2)) * r;
  state.clock += dMin;
  const wet = state.water > 0;
  if (state.tap) state.water = Math.min(1, (state.water || 0) + WATER.rise * dMin);
  for (const id of present(state)) {
    const s = state.sims[id], table = needsOf(id);
    const asleep = s.act?.k === "sleep" && s.act.phase === "do";
    for (const [k, def] of Object.entries(table)) {
      if (asleep && k === "energy") continue;
      s.needs[k] = clamp(s.needs[k] - (def.decay / 60) * dMin * (asleep ? 0.45 : 1));
    }
  }
  for (const id of present(state)) {
    const s = state.sims[id];
    if (!s) continue; // gone home this step
    if (s.walk) {
      if (now < walkEnd(s.walk)) continue;
      const last = s.walk.pts[s.walk.pts.length - 1];
      s.p = [last[0], last[1]];
      s.face = posAt({ ...s }, now - 1).face;
      s.walk = null;
      if (s.act && s.act.phase === "walk") {
        if (s.act.k === "potter") { s.act = null; s.idle = now + rnd(1500, 4000) / pace(state); }
        else arrive(state, id, now);
      }
      continue;
    }
    if (s.act && s.act.phase === "do") progress(state, id, dMin, now);
    else if (s.act && s.act.phase === "wait") { if (state.clock - s.act.st > 40) s.act = null; } // they never came
    if (!state.sims[id]) continue;
    if (!s.act && !s.walk && now >= s.idle) {
      if (s.queue.length && id !== "sally") {
        const job = s.queue[0], started = begin(state, id, job, now);
        if (started === "wait") {
          if (job.since === undefined) job.since = state.clock;
          if (state.clock - job.since > 60) { s.queue.shift(); say(state, `${CAST[id].name} got fed up of waiting to ${lower(ACTIONS[job.k].label)}`); }
          s.idle = now + 800;
        } else {
          s.queue.shift();
          if (!started) s.idle = now + 500;
        }
      } else autonomy(state, id, now);
    }
  }
  if (wet && !(state.water > 0) && !state.tap) say(state, "The floors are dry again");
}

// Pause, play or fast-forward: walks freeze where they are, or carry on at the new pace
export function setSpeed(state, speed, now) {
  speed = Math.max(0, Math.min(SPEEDS.length - 1, speed | 0));
  const before = SPEEDS[state.speed] ?? SPEEDS[1], after = SPEEDS[speed];
  state.speed = speed;
  for (const id of present(state)) {
    const s = state.sims[id], w = s.walk;
    if (!w) continue;
    if (!after) { w.pausedAt = w.pausedAt || now; continue; }
    if (w.pausedAt) { w.t0 += now - w.pausedAt; delete w.pausedAt; }
    if (before && after !== before) {
      // The rest of the walk, from here, at the new pace
      const legs = walkLegs(w), i = legs.findIndex(l => now <= l.t + l.ms);
      if (i < 0) continue;
      const here = posAt(s, now).p;
      s.walk = { pts: [[here[0], here[1], 0], ...w.pts.slice(i + 1)], t0: now, v: w.v * (after / before) };
    }
  }
}

/* ---------- What to show ---------- */

export function moodOf(s, id) {
  const vals = Object.values(s.needs);
  const low = Math.min(...vals), avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  if (low < 15) return { text: "Desperate", level: 0 };
  if (low < 30 || avg < 45) return { text: "Unhappy", level: 1 };
  if (avg < 65) return { text: "Fine", level: 2 };
  return { text: id === "sally" ? "Content" : "Happy", level: 3 };
}

export function doing(state, id) {
  const s = state.sims[id], act = s.act;
  if ((!act || act.k === "potter") && s.queue[0]?.since !== undefined && ACTIONS[s.queue[0].k]) return `Waiting to ${lower(ACTIONS[s.queue[0].k].label)}`;
  if (!act || act.k === "potter") return s.walk ? "Wandering about" : "Pottering about";
  const cat = CAT_ACTIONS[act.k];
  if (cat) return act.phase === "walk" ? "Padding about" : cat.label;
  const a = ACTIONS[act.k];
  if (!a) return "";
  const who = act.tg ? CAST[act.tg]?.name || "" : "";
  if (act.listen) return act.phase === "wait" ? `Waiting for ${who}` : `${LISTEN[act.k] || "With"} ${who}`;
  const text = act.phase === "walk" ? a.going : a.ing;
  return a.social || a.named ? `${text} ${who}` : text;
}

const lower = text => text[0].toLowerCase() + text.slice(1);
const LISTEN = { chat: "Chatting with", joke: "Laughing with", hug: "Hugging", tickle: "Being tickled by", pet: "Being stroked by", play: "Playing with" };
export const knownAction = k => k === "potter" || own(ACTIONS, k) || own(CAT_ACTIONS, k);
export const iconOf = act => (act ? (ACTIONS[act.k] || CAT_ACTIONS[act.k])?.icon || "" : "");
export const isAway = away;
export { AWAY_BUBBLE };
