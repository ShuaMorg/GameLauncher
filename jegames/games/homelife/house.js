// The house: where people can walk, and what they can use. All positions are in pixels on the
// house picture (art/house.webp, 1168 x 680).

export const WIDTH = 1168, HEIGHT = 680;

// Places people walk between. Each is a spot of clear floor.
export const NODES = {
  // Living room
  lfire: [262, 296], ltree: [222, 302], lmid: [352, 318], lentry: [410, 334], ltread: [392, 266], lsofa: [470, 212],
  // Hallway
  hdoor: [612, 430], hlow: [652, 456], hmid: [704, 346], hup: [770, 240], hfront: [828, 208], hstairs: [866, 248],
  // Kitchen and dining room
  kentry: [645, 492], kcat: [585, 520], kfridge: [548, 576], kmid: [700, 585], ktea: [766, 566], kcook: [858, 592], ksink: [1032, 630],
  kfront: [760, 650], dtable: [560, 620], kpass: [628, 566]
};

// Which places connect. A "portal" is a doorway you walk through out of sight (the rooms are drawn apart).
export const EDGES = [
  ["lfire", "ltree"], ["lfire", "lmid"], ["lmid", "lentry"], ["lmid", "ltread"], ["ltread", "lsofa"], ["lentry", "lsofa"],
  ["lentry", "hdoor", "portal"],
  ["hdoor", "hlow"], ["hlow", "hmid"], ["hmid", "hup"], ["hup", "hfront"], ["hup", "hstairs"], ["hfront", "hstairs"],
  ["hlow", "kentry"], ["kentry", "kcat"], ["kcat", "kfridge"], ["kentry", "kpass"], ["kpass", "kmid"], ["kpass", "kfridge"], ["kfridge", "kmid"], ["kfridge", "dtable"],
  ["kmid", "ktea"], ["ktea", "kcook"], ["kcook", "ksink"], ["kmid", "kfront"], ["kfront", "ksink"], ["kmid", "dtable"]
];

// Where people sit, stand or disappear to when using something.
//   pose: "stand", "sit" (drawn from the waist up), "lie" (lying down), or "away" (out of sight)
//   face: 1 looks right, -1 looks left
//   hop: up off the floor (a shelf, the worktop): the elves walk to the node, then hop up in a twinkle
export const SPOTS = {
  fridge: { node: "kfridge", at: [536, 572], pose: "stand", face: -1 },
  cook: { node: "kcook", at: [856, 580], pose: "stand", face: 1 },
  tea: { node: "ktea", at: [764, 556], pose: "stand", face: 1 },
  sink: { node: "ksink", at: [1036, 618], pose: "stand", face: 1 },
  seat1: { node: "dtable", at: [468, 592], pose: "sit", face: 1 },
  seat2: { node: "dtable", at: [510, 596], pose: "sit", face: 1 },
  seat3: { node: "dtable", at: [532, 626], pose: "sit", face: -1 },
  sofa1: { node: "lsofa", at: [470, 196], pose: "sit", face: -1 },
  sofa2: { node: "lsofa", at: [418, 186], pose: "sit", face: -1 },
  chaise: { node: "lentry", at: [476, 312], pose: "sit", face: -1 },
  napspot: { node: "lsofa", at: [446, 196], pose: "lie", face: 1 }, // lying along the main sofa, over both of its seats
  tread: { node: "ltread", at: [392, 262], pose: "stand", face: -1 },
  fire: { node: "lfire", at: [262, 292], pose: "stand", face: -1 },
  tree: { node: "ltree", at: [222, 300], pose: "stand", face: -1 },
  dance: { node: "lentry", at: [402, 326], pose: "stand", face: 1 }, // Matt's dance floor: the open floor by the end of the treadmill
  upstairs: { node: "hstairs", at: [955, 70], pose: "away", face: 1, climb: [[900, 214], [955, 70]] },
  frontdoor: { node: "hfront", at: [828, 196], pose: "away", face: 1 },
  loo: { node: "hstairs", at: [850, 262], pose: "away", face: 1 },
  bowl: { node: "kcat", at: [606, 528], pose: "stand", face: 1 },
  cattower: { node: "kcat", at: [562, 502], pose: "stand", face: -1 },
  // The elves' places: sitting on the mantelpiece or the plate rack, peeking round the living room
  // door, dancing, and up on the worktop by the sink (to turn the tap on)
  mantel: { node: "lfire", at: [192, 200], pose: "sit", face: 1, hop: true },
  rack: { node: "kcook", at: [936, 398], pose: "sit", face: -1, hop: true },
  peek: { node: "hdoor", at: [626, 392], pose: "stand", face: 1 },
  edance1: { node: "kmid", at: [730, 612], pose: "stand", face: 1 },
  edance2: { node: "kfront", at: [806, 642], pose: "stand", face: -1 },
  edance3: { node: "lmid", at: [318, 352], pose: "stand", face: 1 },
  elfsink: { node: "ksink", at: [975, 528], pose: "stand", face: 1, hop: true },
  // The flood: turning the tap off, mopping up, and Edwyn splashing about
  tapspot: { node: "ksink", at: [1030, 624], pose: "stand", face: 1 },
  mop1: { node: "kmid", at: [688, 608], pose: "stand", face: -1 },
  mop2: { node: "hlow", at: [672, 432], pose: "stand", face: 1 },
  mop3: { node: "kfront", at: [870, 644], pose: "stand", face: 1 },
  puddle: { node: "kfront", at: [772, 640], pose: "stand", face: 1 }
};

// The floors you can see, as outlines on the picture (for the water when the house floods).
// Floor-level things (rugs, the treadmill, the coffee table) are inside them; tall furniture isn't.
export const FLOOR = [
  [[140, 408], [178, 392], [180, 322], [204, 300], [238, 280], [252, 205], [292, 172], [330, 186], [436, 252], [450, 300], [425, 330], [470, 352], [400, 395], [350, 415], [305, 440], [290, 462], [250, 440], [200, 420]],
  [[548, 505], [575, 452], [605, 420], [640, 330], [700, 282], [760, 240], [800, 212], [860, 212], [882, 250], [852, 282], [830, 300], [690, 442], [688, 476], [658, 478]],
  [[470, 680], [545, 610], [546, 566], [548, 505], [658, 478], [657, 545], [700, 562], [735, 575], [810, 545], [880, 558], [1000, 590], [1050, 606], [1100, 572], [1035, 680]]
];

// Things you can click, with the area on the picture that counts as that thing.
// The order matters: smaller things over bigger things come first.
export const OBJECTS = [
  { id: "guitar", name: "Guitar", box: [322, 0, 362, 96] },
  { id: "rack", name: "Plate rack", box: [896, 364, 1000, 446] },
  { id: "doorway", name: "Living room door", box: [590, 200, 630, 392] },
  { id: "books", name: "Bookshelf", box: [214, 0, 300, 110] },
  { id: "tv", name: "TV", box: [158, 60, 252, 196] },
  { id: "treadmill", name: "Treadmill", box: [272, 140, 440, 312] },
  { id: "fireplace", name: "Fireplace", box: [160, 196, 262, 296] },
  { id: "tree", name: "Christmas tree", box: [72, 212, 214, 402] },
  { id: "sofa", name: "Sofa", box: [300, 70, 540, 372] },
  { id: "frontdoor", name: "Front door", box: [790, 34, 876, 202] },
  { id: "stairs", name: "Stairs", box: [862, 0, 1026, 276] },
  { id: "loo", name: "Downstairs loo", box: [808, 262, 948, 330] },
  { id: "bowl", name: "Sally's bowl", box: [590, 514, 624, 540] },
  { id: "fridge", name: "Fridge", box: [474, 390, 546, 566] },
  { id: "cooker", name: "Cooker", box: [812, 330, 900, 562] },
  { id: "kettle", name: "Kettle", box: [700, 430, 812, 546] },
  { id: "sink", name: "Sink", box: [990, 470, 1096, 612] },
  { id: "table", name: "Dining table", box: [360, 540, 546, 680] }
];

// Where the bubble for someone out of sight appears
export const AWAY_BUBBLE = { upstairs: [960, 40], frontdoor: [830, 40], loo: [878, 300] };

/* ---------- Finding the way ---------- */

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
