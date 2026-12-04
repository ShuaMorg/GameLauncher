// Office Life: Josh's needs at work, the things he can do, and what he chooses to do on his own.
// Adapted from Home Life's household (games/homelife/sim.js): the same machinery, with the office's
// cast, needs and activities. Pure game logic (no screen or database), run by one player's device.
import { NODES, SPOTS, AWAY_BUBBLE, DESK, route, nearestNode, depth } from "./house.js";

export const CAST = {
  josh: { name: "Josh", kind: "adult", height: 175, speed: 135, colour: "#5ee6ff" },
  michael: { name: "Michael", kind: "adult", height: 180, speed: 125, colour: "#d9a55b" },
  sheila: { name: "Sheila", kind: "adult", height: 163, speed: 130, colour: "#c9c9c9" },
  stacey: { name: "Stacey", kind: "adult", height: 165, speed: 135, colour: "#8fb3e0" },
  kelly: { name: "Kelly", kind: "adult", height: 158, speed: 130, colour: "#4f7bd9" }
};
export const PEOPLE = ["josh", "michael", "sheila", "stacey", "kelly"];
export const EVERYONE = [...PEOPLE];
// Visitors are only in the house while they're visiting: Grandma Edwina comes when Josh picks her
// up from the bus, and stays until she's told to go back and check on David
export const GUESTS = [];
export const present = state => [...EVERYONE, ...GUESTS.filter(id => state.sims[id])];   // everyone in the house
export const peopleHere = state => [...PEOPLE, ...GUESTS.filter(id => state.sims[id])];  // just the people

// Needs run from 0 (desperate) to 100 (perfectly happy), and fall by `decay` every game hour
export const NEEDS = {
  hunger: { label: "Hunger", decay: 6 },
  energy: { label: "Energy", decay: 4.5 },
  fun: { label: "Fun", decay: 4.5 },
  social: { label: "Social", decay: 4.5 },
  bladder: { label: "Bladder", decay: 8 },
  inbox: { label: "Inbox", decay: 7 }        // emails pile up all day: work clears them
};
export const CAT_NEEDS = { hunger: { label: "Hunger", decay: 5 }, energy: { label: "Energy", decay: 4 }, fun: { label: "Fun", decay: 6 } };

// Game minutes per real second, for each speed setting. Everyone asleep: the night flies by.
export const SPEEDS = [0, 2, 6];
const NIGHT_RATE = 30; // the office is empty overnight, so the night goes quickly

// Everything people can do. `gain` is the total change to each need over the whole action.
//   obj: what you click to do it    spot: where it's done ("sofa" and "seat" mean any free one)
//   who: "adult" or "child" if only some can     social: done with another person (or the cat)
//   only: just this one person can     ordered: only ever done when asked (never chosen by themselves)
export const ACTIONS = {
  work: { label: "Get some work done", ing: "Working at their desk", going: "Off to their desk", obj: "desk", spot: "desk", mins: 60, gain: { inbox: 45, fun: -6, energy: -6 }, icon: "💻" },
  emails: { label: "Answer emails", ing: "Answering emails", going: "Off to answer emails", obj: "desk", spot: "desk", mins: 20, gain: { inbox: 22, social: 5 }, icon: "📧" },
  call: { label: "Call a colleague", ing: "On a call", going: "Off to make a call", obj: "desk", spot: "desk", mins: 15, gain: { social: 30, fun: 8 }, icon: "📞" },
  chat: { label: "Chat with", ing: "Chatting with", going: "Going to chat with", social: "person", mins: 15, gain: { social: 30, fun: 8, inbox: -2 }, icon: "💬" },
  joke: { label: "Tell a joke to", ing: "Telling a joke to", going: "Going to tell a joke to", social: "person", mins: 8, gain: { fun: 14, social: 10 }, icon: "😂" },
  ask: { label: "Ask for help with work", ing: "Asking for help from", going: "Going to ask", social: "person", mins: 12, gain: { inbox: 10, social: 12 }, icon: "🙋" },
  snack: { label: "Grab a snack", ing: "Having a snack", going: "Off to grab a snack", obj: "snacks", spot: "snack", mins: 6, gain: { hunger: 22, bladder: -3 }, icon: "🍎" },
  coffee: { label: "Make a coffee", ing: "Making a coffee", going: "Off to make a coffee", obj: "kitchen", spot: "kitchen", mins: 10, gain: { energy: 18, fun: 8, bladder: -10 }, icon: "☕" },
  lunch: { label: "Go out for lunch", ing: "Out for lunch", going: "Off out for lunch", obj: "out", spot: "out", mins: 45, gain: { hunger: 75, fun: 12, social: 8, energy: 4 }, icon: "🥪" },
  meeting: { label: "Go to a meeting", ing: "In a meeting", going: "Off to a meeting", obj: "meeting", spot: "meeting", mins: 60, gain: { social: 30, inbox: 12, energy: -10, fun: -6 }, icon: "👥" },
  window: { label: "Look out of the window", ing: "Looking out of the window", going: "Off to look out of the window", obj: "window", spot: "window", mins: 10, gain: { fun: 18, energy: 4 }, icon: "🌳" },
  notices: { label: "Read the noticeboard", ing: "Reading the noticeboard", going: "Off to read the noticeboard", obj: "notices", spot: "notices", mins: 8, gain: { fun: 12, social: 5 }, icon: "📌" },
  loo: { label: "Use the loo", ing: "In the loo", going: "Off to the loo", obj: "toilets", spot: "toilets", mins: 5, gain: { bladder: 100 }, icon: "🚽" },
  sleep: { label: "Go home for the day", ing: "At home for the night", going: "Off home", obj: "out", spot: "out", mins: 0, gain: {}, icon: "🏠", sleep: true }
};
// Which actions each clickable thing offers
export const MENUS = {
  desk: ["work", "emails", "call"], desk2: ["work", "emails", "call"], snacks: ["snack"], kitchen: ["coffee"], out: ["lunch", "sleep"],
  meeting: ["meeting"], window: ["window"], notices: ["notices"], toilets: ["loo"]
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
const isNight = clock => { const m = minuteOfDay(clock); return m >= 18 * 60 || m < 8 * 60; }; // office hours are 8am to 6pm

/* ---------- A fresh household ---------- */

export function newHousehold() {
  const sim = (at, needs) => ({ p: [...NODES[at]], at, spot: null, walk: null, act: null, needs, queue: [], face: 1, idle: 0, by: "" });
  return {
    clock: 8 * 60 + 30, // day 1, 8:30am
    speed: 1,
    meals: 0,
    bowl: 0,
    log: [],
    sims: {
      josh: sim("cbot", { hunger: 70, energy: 85, fun: 65, social: 60, bladder: 75, inbox: 55 }),
      michael: sim("m4", { hunger: 65, energy: 75, fun: 60, social: 55, bladder: 80, inbox: 50 }),
      sheila: sim("m1", { hunger: 75, energy: 80, fun: 70, social: 65, bladder: 70, inbox: 60 }),
      stacey: sim("n2", { hunger: 60, energy: 85, fun: 75, social: 50, bladder: 85, inbox: 65 }),
      kelly: sim("cup", { hunger: 80, energy: 70, fun: 60, social: 70, bladder: 75, inbox: 45 })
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
    const a = w.pts[i - 1], b = w.pts[i], ms = b[2] ? PORTAL_MS : (dist(a, b) / (w.v * depth((a[1] + b[1]) / 2))) * 1000;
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
  s.walk = { pts: clean, t0: now, v: CAST[id].speed * (rate / SPEEDS[1]) };
  return walkEnd(s.walk);
}

/* ---------- Choosing and doing things ---------- */

const busyWith = (state, spot, except) => present(state).some(id => id !== except && state.sims[id].act?.spot === spot);
const SOFA = ["sofa1", "sofa2", "chaise"], SEATS = ["seat1", "seat2", "seat3"];
// Spots that overlap: someone napping along the sofa takes up both of its seats
const CLASH = { napspot: ["sofa1", "sofa2"], sofa1: ["napspot"], sofa2: ["napspot"] };
function freeSpot(state, kind, id) {
  if (SPOTS[kind]?.pose === "away") return kind;
  const list = kind === "desk" ? [DESK[id] || "desk"] : kind === "sofa" ? SOFA : kind === "seat" ? SEATS : [kind]; // (everyone has their own desk)
  return list.find(sp => !busyWith(state, sp, id) && !(CLASH[sp] || []).some(o => busyWith(state, o, id))) || null;
}
const away = s => !!s.act && s.act.phase === "do" && SPOTS[s.act.spot]?.pose === "away";

// Can this person do this right now? Returns a reason if not.
export function whyNot(state, id, k, tg, inside) {
  const a = own(ACTIONS, k) ? ACTIONS[k] : null, me = CAST[id];
  if (!a || !own(CAST, id) || id === "sally") return "That's not something they can do";
  if (a.hidden && !inside) return "That's not something they can do"; // (the household starts these itself)
  if (a.only && a.only !== id) return `Only ${CAST[a.only].name} can do that`;
  if (a.who && a.who !== me.kind) return a.who === "adult" ? `${me.name} is too young for that` : "That's just for children";
  if (a.brings && state.sims[a.brings]) return "Grandma's already here";
  if (a.brings && state.sims[id]?.act?.k === k) return `${me.name} is already on his way`;
  if (a.meal && state.meals <= 0) return "There's no dinner yet: someone needs to cook first";
  if (a.social) {
    const t = own(state.sims, tg) ? state.sims[tg] : null;
    if (!t || tg === id) return "Pick someone to do that with";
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
    dest = sp.at;
    node = sp.node;
    if (sp.climb) { dest = sp.climb[0]; extra = sp.climb.slice(1); }
  }
  s.act = { k: job.k, tg: job.tg || null, spot, phase: "walk", st: state.clock, mins: a.mins, auto: !!job.auto, by: job.by || "" };
  s.spot = null;
  if (job.by) s.by = job.by;
  walkTo(state, id, dest, node, now, extra);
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
  if (act.k === "sleep") say(state, `${CAST[id].name} is in for the day`);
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
    s.walk = { pts, t0: now, v: CAST[id].speed * (rate / SPEEDS[1]) };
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

// Hayley and Edwyn stop what they're doing (unless they're in bed for the night) and come to say hello.
// Something they were asked to do is picked up again afterwards.
function comeAndSayHello(state, guest, now) {
  for (const o of ["hayley", "edwyn"]) {
    const s = state.sims[o];
    if (!s || (s.act?.k === "sleep" && s.act.phase === "do" && isNight(state.clock, CAST[o].kind))) continue;
    const act = s.act;
    if (act && !act.auto && !act.listen && act.k !== "potter" && s.queue.length < 6) s.queue.unshift({ k: act.k, tg: act.tg, by: act.by });
    if (act) {
      if (ACTIONS[act.k]?.social) endSocial(state, o, now);
      else if (act.phase === "do") finish(state, o, now);
      else { stopWalking(s, now); s.act = null; }
    }
    s.queue = s.queue.filter(j => j.k !== "greet");
    s.queue.unshift({ k: "greet", tg: guest, auto: true });
    s.idle = now; // straight away (once they're back down the stairs, if they were up there)
  }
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
  say(state, "Grandma's gone back to check on David");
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
    if (!night && (s.needs.energy >= 99.5 || (m < 11 * 60 && s.needs.energy > 75))) finish(state, id, now, true); // back in the next morning
    return;
  }
  for (const [k, v] of Object.entries(gain)) if (k in s.needs) s.needs[k] = clamp(s.needs[k] + (v / Math.max(1, act.mins)) * dMin);
  if (state.clock - act.st >= act.mins) {
    finish(state, id, now, true);
    if (a.social && !act.listen) { const t = state.sims[act.tg]; if (t?.act?.listen && t.act.tg === id) finish(state, act.tg, now, true); }
  }
}

// How much each need counts for when people choose what to do for themselves
const WEIGHT = { hunger: 1.15, energy: 1, fun: 1, social: 0.9, bladder: 1.25, inbox: 1.2 };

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
  const lunchtime = m >= 12 * 60 && m < 14 * 60;
  if (k === "lunch") score += lunchtime && s.needs.hunger < 85 ? 60 : s.needs.hunger < 25 ? 0 : -200; // out for lunch at lunchtime
  if (k === "snack" && m >= 11.5 * 60 && m < 14 * 60) score -= 40;  // (not just before lunch)
  if (k === "work" && !night) score += 25;                             // it's what he's there for
  if (k === "feed") score = state.bowl > 0 ? -100 : state.sims.sally.needs.hunger < 45 ? 70 : -20;
  if (k === "presents" && CAST[id].kind === "child") score *= 1.6;
  // Long things cost time; and not too far away
  score -= (a.mins || 0) * 0.35;
  const spot = a.social ? null : SPOTS[a.spot === "desk" ? DESK[id] || "desk" : a.spot === "sofa" ? "sofa1" : a.spot === "seat" ? "seat1" : a.spot];
  const there = a.social ? posAt(state.sims[tg], now).p : spot.at;
  score -= dist(s.p, there) / 45;
  return score * rnd(0.8, 1.2);
}

// Doing their own thing when nobody's told them what to do
function autonomy(state, id, now) {
  const s = state.sims[id];
  if (id === "sally") return catAutonomy(state, now);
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
        if (t.act && t.act.phase === "do" && tg !== "sally" && !t.act.auto) continue;                 // busy with something they were asked to do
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

/* ---------- Sally the cat ---------- */

const CAT_ACTIONS = {
  catEat: { label: "Eating her dinner", mins: 6, gain: { hunger: 60 }, icon: "🐟" },
  catNap: { label: "Napping", mins: 90, gain: { energy: 60, fun: 3 }, icon: "💤" },
  catSit: { label: "Watching the world go by", mins: 20, gain: { fun: 8 }, icon: "👀" },
  meow: { label: "Asking for her dinner", mins: 12, gain: {}, icon: "😿" }
};

function catAutonomy(state, now) {
  const c = state.sims.sally, n = c.needs;
  let k = "catSit", spotId = CAT_SPOTS[Math.floor(Math.random() * CAT_SPOTS.length)], dest = null, node = null;
  if (n.hunger < 45 && state.bowl > 0) { k = "catEat"; spotId = "bowl"; }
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
  if (spotId && busyWith(state, spotId, "sally")) spotId = "cattower";
  if (spotId) { dest = SPOTS[spotId].at; node = SPOTS[spotId].node; }
  c.act = { k, phase: "walk", st: state.clock, mins: CAT_ACTIONS[k].mins * rnd(0.8, 1.3), spot: spotId, auto: true };
  walkTo(state, "sally", dest, node, now);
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
  const dMin = Math.max(0, Math.min(dtSeconds, 2)) * r;
  state.clock += dMin;
  for (const id of present(state)) {
    const s = state.sims[id], table = id === "sally" ? CAT_NEEDS : NEEDS;
    const home = s.act?.k === "sleep" && s.act.phase === "do";
    for (const [k, def] of Object.entries(table)) {
      if (home && k === "energy") continue;
      // At home for the night he eats, rests and sees his family (everything heads back up to 80),
      // but emails still trickle in, so he comes back to a fuller inbox
      if (home && k !== "inbox") s.needs[k] = clamp(s.needs[k] + (80 - s.needs[k]) * Math.min(1, dMin / 240));
      else s.needs[k] = clamp(s.needs[k] - (def.decay / 60) * dMin * (home ? 0.3 : 1));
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
