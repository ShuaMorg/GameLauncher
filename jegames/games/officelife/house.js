// The office: where people can walk, and what they can use. All positions are in pixels on the
// office picture (art/office.webp, 1015 x 737). Unlike the house, it's drawn in perspective, so
// people are smaller (and cover the ground more slowly) the further back they are: see depth().
export const WIDTH = 1015, HEIGHT = 737;

// How big someone standing at this height on the picture is drawn, compared with at the front (y 690)
export const depth = y => Math.max(0.15, (y + 27) / 717);

// Places people walk between. Each is a spot of clear floor.
export const NODES = {
  cbot: [330, 700], cmid: [285, 520], cj: [262, 450], cup: [226, 330], ctop: [190, 215],     // the corridor, front to back
  m1: [382, 455], m2: [560, 428], m3: [700, 398], m4: [792, 378],                            // between the first two rows of desks
  f1: [430, 714], f2: [575, 704], f3: [725, 690], f4: [870, 642]                             // in front of the first row
};

// Which places connect
export const EDGES = [
  ["cbot", "cmid"], ["cmid", "cj"], ["cj", "cup"], ["cup", "ctop"],
  ["cj", "m1"], ["m1", "m2"], ["m2", "m3"], ["m3", "m4"],
  ["cbot", "f1"], ["f1", "f2"], ["f2", "f3"], ["f3", "f4"]
];

// Where people sit, stand or disappear to when using something.
//   pose: "stand", "sit" (at the desk: drawn from the waist up), or "away" (out of sight)
//   face: 1 looks right, -1 looks left
export const SPOTS = {
  desk: { node: "m2", at: [643, 441], pose: "sit", face: 1 },
  snack: { node: "cmid", at: [372, 546], pose: "stand", face: 1 },
  window: { node: "m4", at: [812, 372], pose: "stand", face: 1 },
  notices: { node: "ctop", at: [206, 208], pose: "stand", face: 1 },
  kitchen: { node: "ctop", at: [150, 232], pose: "away", face: -1 },
  toilets: { node: "ctop", at: [172, 150], pose: "away", face: -1 },
  meeting: { node: "cmid", at: [238, 560], pose: "away", face: -1 },
  out: { node: "cbot", at: [322, 736], pose: "away", face: 1 }
};

// Things you can click, with the area on the picture that counts as that thing.
// The order matters: smaller things over bigger things come first.
export const OBJECTS = [
  { id: "snacks", name: "Snacks", box: [430, 470, 520, 560] },
  { id: "notices", name: "Noticeboard", box: [200, 118, 335, 168] },
  { id: "kitchen", name: "Kitchen door", box: [116, 118, 158, 242] },
  { id: "toilets", name: "Toilets", box: [150, 88, 205, 150] },
  { id: "desk", name: "Josh's desk", box: [520, 395, 965, 600] },
  { id: "window", name: "Window", box: [790, 78, 1015, 420] },
  { id: "meeting", name: "Meeting rooms", box: [0, 380, 170, 737] },
  { id: "out", name: "Way out", box: [240, 682, 470, 737] }
];

// Where the bubble for someone out of sight appears
// The front of Josh's desk and its monitor: drawn again over him while he sits there, so the desk hides
// him from the waist down (an outline in office pixels, cut from the office picture)
export const FRONT = [[580, 456], [661, 440], [661, 423], [724, 408], [727, 427], [790, 414], [790, 520], [580, 520]];

export const AWAY_BUBBLE = { kitchen: [130, 120], toilets: [175, 80], meeting: [90, 560], out: [330, 680] };

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const LINKS = {};
for (const [a, b, kind] of EDGES) {
  (LINKS[a] ||= []).push({ to: b, portal: kind === "portal" });
  (LINKS[b] ||= []).push({ to: a, portal: kind === "portal" });
}

export function nearestNode(p) {
  let best = null, bd = Infinity;
  for (const [id, q] of Object.entries(NODES)) { const d = dist(p, q); if (d < bd) { bd = d; best = id; } }
  return best;
}

// The shortest way between two places: [{ id, portal }] where portal means "arrive through a doorway"
export function route(from, to) {
  if (from === to) return [];
  const best = { [from]: 0 }, prev = {}, open = new Set([from]);
  while (open.size) {
    let cur = null;
    for (const n of open) if (cur === null || best[n] < best[cur]) cur = n;
    open.delete(cur);
    if (cur === to) break;
    for (const { to: nxt, portal } of LINKS[cur] || []) {
      const d = best[cur] + (portal ? 60 : dist(NODES[cur], NODES[nxt]));
      if (best[nxt] === undefined || d < best[nxt]) { best[nxt] = d; prev[nxt] = { from: cur, portal }; open.add(nxt); }
    }
  }
  if (best[to] === undefined) return null;
  const steps = [];
  for (let n = to; n !== from; n = prev[n].from) steps.unshift({ id: n, portal: prev[n].portal });
  return steps;
}
