// Bannerfall artwork. Everything is painted in code, so there are no image files to load.
// The battle is always drawn with your own keep at the bottom of the screen.
import { W, H, TILE, COLS, ROWS, LANES, KEEPS, BUILDINGS, LANE_LEN, canBuild } from "./sim.js";

export const TEAMS = [
  { name: "Blue", main: "#2f6bd0", light: "#86b4ff", dark: "#163675", horse: "#ece4d3" },
  { name: "Red", main: "#c3352c", light: "#ff8d7c", dark: "#651510", horse: "#6e472a" }
];
const OUT = "#22160c"; // dark outlines give the chunky, hand-painted look
const SCALE = 2;       // drawn at double resolution so it stays sharp on phones
const TROOP_SCALE = 1.4;
const TAU = Math.PI * 2;

/* ---------- Drawing helpers ---------- */

function prng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
function paint(g, fill, stroke = OUT, lw = 1.2) {
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); }
}
function rect(g, x, y, w, h, fill, stroke, lw) { g.beginPath(); g.rect(x, y, w, h); paint(g, fill, stroke, lw); }
function poly(g, pts, fill, stroke, lw) {
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.closePath();
  paint(g, fill, stroke, lw);
}
function circle(g, x, y, r, fill, stroke, lw) { g.beginPath(); g.arc(x, y, r, 0, TAU); paint(g, fill, stroke, lw); }
function oval(g, x, y, rx, ry, fill, stroke, lw) { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); paint(g, fill, stroke, lw); }
function line(g, x1, y1, x2, y2, colour, lw = 1.2) {
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2);
  g.strokeStyle = colour; g.lineWidth = lw; g.stroke();
}
const shadow = (g, x, y, rx, ry) => oval(g, x, y, rx, ry, "rgba(0,0,0,.28)", null);
function rounded(g, x, y, w, h, r, fill, stroke, lw) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h);
  paint(g, fill, stroke, lw);
}

/* ---------- The battlefield (painted once) ---------- */

function tree(g, x, y, kind) {
  if (kind < 0.35) {
    rect(g, x - 1.5, y - 4, 3, 6, "#5a3a1c", null);
    poly(g, [x - 10, y - 2, x + 10, y - 2, x, y - 16], "#2b5a24");
    poly(g, [x - 8, y - 9, x + 8, y - 9, x, y - 22], "#356b2b");
    poly(g, [x - 6, y - 15, x + 6, y - 15, x, y - 27], "#417d33");
  } else {
    rect(g, x - 2, y - 5, 4, 7, "#5a3a1c", null);
    circle(g, x, y - 13, 10, "#2f6224");
    circle(g, x - 4, y - 16, 7, "#3d7a2e", null);
    circle(g, x + 3, y - 18, 6, "#4f9038", null);
    circle(g, x - 2, y - 20, 3, "#6db04a", null);
  }
}

function paintTerrain() {
  const c = document.createElement("canvas");
  c.width = W * SCALE;
  c.height = H * SCALE;
  const g = c.getContext("2d");
  g.scale(SCALE, SCALE);
  const rnd = prng(1129);

  // Meadow with soft light and shade
  g.fillStyle = "#4e8c31";
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 80; i++) {
    const x = rnd() * W, y = rnd() * H, r = 18 + rnd() * 55;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const tone = rnd() < 0.5 ? "34,72,22" : "150,196,86";
    grad.addColorStop(0, `rgba(${tone},0.22)`);
    grad.addColorStop(1, `rgba(${tone},0)`);
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const blades = ["#3e7726", "#68a843", "#7bb950", "#457f2b", "#8cc55e", "#5c9a37"];
  for (let i = 0; i < 3800; i++) {
    g.fillStyle = blades[(rnd() * blades.length) | 0];
    g.fillRect(rnd() * W, rnd() * H, 1, 1.5 + rnd() * 2.5);
  }
  for (let i = 0; i < 110; i++) {
    g.fillStyle = ["#f6e27a", "#ffffff", "#ee9ad6", "#f4a55a", "#b9d7ff"][(rnd() * 5) | 0];
    const x = rnd() * W, y = rnd() * H;
    g.fillRect(x, y, 2, 2);
    g.fillRect(x + 3, y + 1, 1.5, 1.5);
  }

  // The river between the two kingdoms
  g.lineCap = "round";
  g.lineJoin = "round";
  const river = off => {
    g.beginPath();
    for (let x = -20; x <= W + 20; x += 8) {
      const y = 360 + Math.sin(x / 41) * 4 + Math.sin(x / 13) * 1.2 + off;
      if (x === -20) g.moveTo(x, y); else g.lineTo(x, y);
    }
  };
  for (const [w, colour, off] of [[52, "#d4c189", 0], [42, "#a8945f", 0], [34, "#245f93", 0], [22, "#2f78b6", -2], [6, "rgba(130,196,244,.35)", -5]]) {
    river(off);
    g.strokeStyle = colour;
    g.lineWidth = w;
    g.stroke();
  }
  g.lineWidth = 1.1;
  g.strokeStyle = "rgba(235,248,255,.55)";
  for (let i = 0; i < 34; i++) {
    const x = rnd() * W, y = 352 + rnd() * 16;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 4, y - 2, x + 8, y); g.stroke();
  }
  for (let i = 0; i < 70; i++) {
    const x = 44 + rnd() * (W - 88), y = rnd() < 0.5 ? 331 + rnd() * 5 : 384 + rnd() * 5;
    if (Math.abs(x - 180) < 26 || Math.abs(x - 300) < 26) continue; // keep the bridges clear
    if (rnd() < 0.6) {
      g.strokeStyle = rnd() < 0.5 ? "#3d6b22" : "#6b8f2e";
      g.lineWidth = 1.2;
      for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(x + k * 1.5, y + 4); g.lineTo(x + k * 2.2, y - 5 - rnd() * 4); g.stroke(); }
    } else oval(g, x, y, 3 + rnd() * 3, 2 + rnd() * 2, rnd() < 0.5 ? "#9a968c" : "#b7b2a5", "rgba(40,30,20,.5)", 0.8);
  }

  // Roads, and the yard in front of each keep
  const road = pts => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); };
  for (const [w, colour] of [[36, "#4f3a20"], [30, "#9b7845"], [16, "rgba(196,163,108,.6)"]]) {
    g.strokeStyle = colour;
    g.lineWidth = w;
    for (const lane of LANES) { road(lane.pts); g.stroke(); }
    for (const y of [620, 100]) { g.beginPath(); g.moveTo(176, y); g.lineTo(304, y); g.stroke(); }
  }
  for (const lane of LANES) {
    for (const seg of lane.segs) {
      const across = seg.y1 === seg.y2;
      g.strokeStyle = "rgba(70,50,28,.32)";
      g.lineWidth = 1.5;
      for (const off of [-7, 7]) {
        g.beginPath();
        g.moveTo(seg.x1 + (across ? 0 : off), seg.y1 + (across ? off : 0));
        g.lineTo(seg.x2 + (across ? 0 : off), seg.y2 + (across ? off : 0));
        g.stroke();
      }
      const n = Math.floor(seg.len / 7);
      for (let k = 0; k < n; k++) {
        if (rnd() > 0.45) continue;
        const f = k / n, wob = (rnd() - 0.5) * 24;
        const x = seg.x1 + (seg.x2 - seg.x1) * f + (across ? 0 : wob), y = seg.y1 + (seg.y2 - seg.y1) * f + (across ? wob : 0);
        oval(g, x, y, 1.2 + rnd() * 1.4, 1 + rnd(), rnd() < 0.5 ? "#7a6446" : "#c2a77a", null);
      }
    }
  }

  // Wooden bridges
  for (const bx of [180, 300]) {
    rect(g, bx - 20, 335, 40, 52, "rgba(0,0,0,.25)", null);
    rect(g, bx - 17, 331, 34, 56, "#8a5a2b");
    for (let y = 336; y < 386; y += 6) line(g, bx - 17, y, bx + 17, y, "rgba(60,35,15,.7)", 1);
    for (const sx of [-17, 17]) {
      rect(g, bx + sx - 2.5, 329, 5, 60, "#5e3a1a", OUT, 1);
      for (const py of [328, 355, 382]) rect(g, bx + sx - 3.5, py, 7, 7, "#4a2c12", OUT, 1);
    }
  }

  // Forest along both edges
  const trees = [];
  for (let y = -6; y < H + 24; y += 13) {
    if (y > 330 && y < 392) continue;
    for (const x of [5, 19, 31]) trees.push([x + (rnd() - 0.5) * 7, y + (rnd() - 0.5) * 8, rnd()]);
    for (const x of [W - 5, W - 19, W - 31]) trees.push([x + (rnd() - 0.5) * 7, y + (rnd() - 0.5) * 8, rnd()]);
  }
  trees.sort((a, b) => a[1] - b[1]);
  for (const [x, y, k] of trees) tree(g, x, y, k);
  return c;
}

/* ---------- Keeps ---------- */

function drawKeep(g, x, y, team, health, now) {
  shadow(g, x + 4, y + 1, 84, 10);
  const stone = "#a09b8f", lit = "#b9b4a7";
  rect(g, x - 64, y - 26, 128, 26, stone);
  g.strokeStyle = "rgba(45,35,25,.35)";
  g.lineWidth = 1;
  for (let row = 0; row < 3; row++) {
    const yy = y - 19 + row * 7;
    g.beginPath(); g.moveTo(x - 63, yy); g.lineTo(x + 63, yy); g.stroke();
    for (let xx = x - 60 + (row % 2) * 6; xx < x + 62; xx += 12) { g.beginPath(); g.moveTo(xx, yy - 7); g.lineTo(xx, yy); g.stroke(); }
  }
  for (let k = -63; k <= 57; k += 9) rect(g, x + k, y - 31, 6, 5, lit);

  for (const side of [-1, 1]) {
    const tx = x + side * 62;
    rect(g, tx - 12, y - 42, 24, 42, stone);
    poly(g, [tx - 15, y - 42, tx + 15, y - 42, tx, y - 60], team.main);
    poly(g, [tx, y - 60, tx + 15, y - 42, tx + 3, y - 42], "rgba(0,0,0,.22)", null);
    rect(g, tx - 2, y - 33, 4, 8, "#20150c", null);
  }

  rect(g, x - 24, y - 44, 48, 44, lit);
  g.strokeStyle = "rgba(45,35,25,.3)";
  for (let yy = y - 37; yy < y; yy += 7) { g.beginPath(); g.moveTo(x - 23, yy); g.lineTo(x + 23, yy); g.stroke(); }
  poly(g, [x - 29, y - 44, x + 29, y - 44, x, y - 66], team.main);
  poly(g, [x, y - 66, x + 29, y - 44, x + 5, y - 44], "rgba(0,0,0,.22)", null);

  // Banner with a crown
  poly(g, [x - 9, y - 41, x + 9, y - 41, x + 9, y - 27, x, y - 22, x - 9, y - 27], team.main);
  poly(g, [x - 5, y - 30, x - 5, y - 36, x - 2.5, y - 33, x, y - 37, x + 2.5, y - 33, x + 5, y - 36, x + 5, y - 30], "#e8c65a", "#7a5a12", 0.8);

  // Gate
  g.beginPath();
  g.moveTo(x - 10, y); g.lineTo(x - 10, y - 10); g.arc(x, y - 10, 10, Math.PI, 0); g.lineTo(x + 10, y); g.closePath();
  paint(g, "#2c1a0e");
  for (let k = -6; k <= 6; k += 4) line(g, x + k, y - 17, x + k, y, "rgba(170,170,170,.55)", 1);

  // Flag on top
  const wave = Math.sin(now / 260) * 2;
  line(g, x, y - 66, x, y - 79, "#3d2a16", 2);
  poly(g, [x, y - 79, x + 14, y - 77 + wave, x, y - 71], team.main, OUT, 1);

  // Battle damage
  if (health < 0.66) {
    g.strokeStyle = "rgba(25,15,8,.75)";
    g.lineWidth = 1.2;
    for (const [sx, sy] of [[-40, -20], [18, -36], [48, -12]]) {
      g.beginPath(); g.moveTo(x + sx, y + sy); g.lineTo(x + sx + 4, y + sy + 6); g.lineTo(x + sx + 1, y + sy + 11); g.lineTo(x + sx + 6, y + sy + 16); g.stroke();
    }
  }
  if (health < 0.4) {
    for (const [fx, fy] of [[-52, -36], [30, -48], [-14, -56]]) {
      const f = Math.sin(now / 90 + fx) * 0.5 + 0.5;
      oval(g, x + fx, y + fy - f * 3, 4 + f * 2, 7 + f * 3, "rgba(255,140,30,.85)", null);
      oval(g, x + fx, y + fy - f * 3 + 2, 2, 4, "rgba(255,230,120,.9)", null);
      circle(g, x + fx + Math.sin(now / 400 + fx) * 3, y + fy - 16 - ((now / 30 + fx * 7) % 18), 5, "rgba(60,55,50,.35)", null);
    }
  }
}

/* ---------- Buildings ---------- */

function pips(g, x, y, level) {
  for (let i = 0; i < level; i++) {
    const px = x - (level - 1) * 4.5 + i * 9;
    poly(g, [px, y - 3, px + 3, y, px, y + 3, px - 3, y], "#f0cf62", "#6b4c0e", 0.8);
  }
}

function archerTower(g, x, y, lvl, team) {
  const b = y + 14;
  shadow(g, x + 2, b, 14, 4);
  rect(g, x - 11, b - 8, 22, 8, "#8f8a7e");
  const top = b - (lvl === 3 ? 33 : 29);
  poly(g, [x - 9, b - 8, x + 9, b - 8, x + 7.5, top, x - 7.5, top], lvl === 1 ? "#8a5a2c" : "#a39e91");
  g.strokeStyle = lvl === 1 ? "rgba(50,28,10,.6)" : "rgba(50,40,30,.35)";
  g.lineWidth = 1;
  if (lvl === 1) for (const k of [-4, 0, 4]) { g.beginPath(); g.moveTo(x + k, b - 8); g.lineTo(x + k * 0.85, top); g.stroke(); }
  else for (let yy = b - 13; yy > top; yy -= 5) { g.beginPath(); g.moveTo(x - 8, yy); g.lineTo(x + 8, yy); g.stroke(); }
  rect(g, x - 12, top - 5, 24, 5, lvl === 1 ? "#6e4521" : "#8f8a7e");
  rect(g, x - 1.5, b - 22, 3, 7, "#20150c", null);
  const peak = top - (lvl === 3 ? 23 : 18);
  poly(g, [x - 13, top - 5, x + 13, top - 5, x, peak], team.main);
  poly(g, [x, peak, x + 13, top - 5, x + 3, top - 5], "rgba(0,0,0,.22)", null);
  if (lvl >= 2) line(g, x - 13, top - 5, x + 13, top - 5, "#e8c65a", 1.5);
  if (lvl === 3) {
    line(g, x, peak, x, peak - 9, "#3d2a16", 1.4);
    poly(g, [x, peak - 9, x + 8, peak - 7, x, peak - 5], team.light, OUT, 0.8);
  }
}

function cannonTower(g, x, y, lvl, team, aim) {
  const b = y + 14, r = lvl === 3 ? 16 : 15;
  shadow(g, x + 2, b, r + 1, 5);
  g.beginPath();
  g.moveTo(x - r, b - 17); g.lineTo(x - r, b - 3);
  g.ellipse(x, b - 3, r, 5, 0, Math.PI, 0, true);
  g.lineTo(x + r, b - 17); g.closePath();
  paint(g, "#8d887c");
  g.strokeStyle = "rgba(45,35,25,.35)";
  g.lineWidth = 1;
  for (let yy = b - 13; yy < b - 3; yy += 5) { g.beginPath(); g.moveTo(x - r + 1, yy); g.lineTo(x + r - 1, yy); g.stroke(); }
  rect(g, x - r, b - 10, r * 2, 3.5, team.main, OUT, 1);
  oval(g, x, b - 17, r, 6, lvl === 3 ? "#c4bfb2" : "#b1ac9f");
  if (lvl === 3) oval(g, x, b - 17, r, 6, null, "#e8c65a", 1.6);
  // The cannon turns to face its last target
  g.save();
  g.translate(x, b - 19);
  g.rotate(aim);
  const len = 13 + lvl * 2, wid = lvl >= 2 ? 7 : 6;
  rect(g, 0, -wid / 2, len, wid, "#2a2a2c", "#0e0e10", 1.1);
  rect(g, len - 2, -wid / 2 - 1, 3, wid + 2, "#3c3c40", "#0e0e10", 1);
  if (lvl >= 2) line(g, 5, -wid / 2, 5, wid / 2, "#8a7a4a", 1.4);
  g.restore();
  circle(g, x, b - 19, 4, "#4a3a26");
}

function mageTower(g, x, y, lvl, team, now) {
  const b = y + 14;
  shadow(g, x + 2, b, 12, 4);
  rect(g, x - 10, b - 7, 20, 7, "#7a7486");
  const top = b - (lvl === 3 ? 37 : 31);
  poly(g, [x - 8, b - 7, x + 8, b - 7, x + 5, top, x - 5, top], "#6c5c8f");
  if (lvl >= 2) {
    const glow = 0.5 + 0.5 * Math.sin(now / 250 + x);
    for (const yy of [b - 14, b - 22]) circle(g, x, yy, 1.6, `rgba(150,230,255,${0.4 + glow * 0.6})`, null);
  }
  poly(g, [x - 8, top, x + 8, top, x, top - 16], team.main);
  poly(g, [x, top - 16, x + 8, top, x + 2, top], "rgba(0,0,0,.22)", null);
  const pulse = 0.75 + 0.25 * Math.sin(now / 300 + y);
  const ox = x, oy = top - 22;
  const grad = g.createRadialGradient(ox, oy, 0, ox, oy, 10 * pulse);
  grad.addColorStop(0, "rgba(220,250,255,1)");
  grad.addColorStop(0.35, "rgba(140,210,255,.8)");
  grad.addColorStop(1, "rgba(120,90,255,0)");
  g.fillStyle = grad;
  g.beginPath(); g.arc(ox, oy, 10 * pulse, 0, TAU); g.fill();
  circle(g, ox, oy, 3, "#e9fbff", "#4c6fbf", 0.8);
  if (lvl === 3) {
    for (let k = 0; k < 2; k++) {
      const a = now / 600 + k * Math.PI;
      poly(g, [ox + Math.cos(a) * 11, oy + Math.sin(a) * 4 - 3, ox + Math.cos(a) * 11 + 2, oy + Math.sin(a) * 4, ox + Math.cos(a) * 11, oy + Math.sin(a) * 4 + 3, ox + Math.cos(a) * 11 - 2, oy + Math.sin(a) * 4], "#bfe8ff", "#3a5aa0", 0.7);
    }
  }
}

function barracks(g, x, y, lvl, team) {
  const b = y + 14;
  shadow(g, x + 2, b, 18, 5);
  rect(g, x - 15, b - 16, 30, 16, lvl === 3 ? "#b5ae9e" : "#dccb9f");
  if (lvl < 3) {
    for (const k of [-15, -5, 5, 15]) line(g, x + k, b - 16, x + k, b, "#5b3a1a", 1.6);
    line(g, x - 15, b - 8, x + 15, b - 8, "#5b3a1a", 1.2);
  } else {
    g.strokeStyle = "rgba(45,35,25,.35)";
    g.lineWidth = 1;
    for (let yy = b - 11; yy < b; yy += 5) { g.beginPath(); g.moveTo(x - 14, yy); g.lineTo(x + 14, yy); g.stroke(); }
  }
  poly(g, [x - 18, b - 16, x + 18, b - 16, x + 12, b - 28, x - 12, b - 28], team.main);
  poly(g, [x + 4, b - 28, x + 12, b - 28, x + 18, b - 16, x + 6, b - 16], "rgba(0,0,0,.2)", null);
  if (lvl >= 2) line(g, x - 18, b - 16, x + 18, b - 16, "#e8c65a", 1.4);
  // Door, and crossed swords over it
  g.beginPath(); g.moveTo(x - 4, b); g.lineTo(x - 4, b - 7); g.arc(x, b - 7, 4, Math.PI, 0); g.lineTo(x + 4, b); g.closePath();
  paint(g, "#3a2414");
  line(g, x - 10, b - 14, x - 4, b - 9, "#d8dde3", 1.6);
  line(g, x - 4, b - 14, x - 10, b - 9, "#d8dde3", 1.6);
  if (lvl >= 2) {
    line(g, x + 11, b - 28, x + 11, b - 40, "#3d2a16", 1.4);
    poly(g, [x + 11, b - 40, x + 19, b - 38, x + 11, b - 35], team.main, OUT, 0.8);
  }
  if (lvl === 3) {
    line(g, x - 11, b - 28, x - 11, b - 40, "#3d2a16", 1.4);
    poly(g, [x - 11, b - 40, x - 3, b - 38, x - 11, b - 35], team.main, OUT, 0.8);
  }
}

function stables(g, x, y, lvl, team) {
  const b = y + 14;
  shadow(g, x + 2, b, 18, 5);
  rect(g, x - 16, b - 15, 32, 15, lvl === 3 ? "#9b6a43" : "#8c4f2c");
  for (let k = -12; k <= 12; k += 4) line(g, x + k, b - 15, x + k, b, "rgba(40,20,8,.45)", 1);
  poly(g, [x - 19, b - 15, x + 19, b - 15, x + 14, b - 24, x + 6, b - 30, x - 6, b - 30, x - 14, b - 24], team.main);
  poly(g, [x + 6, b - 30, x + 14, b - 24, x + 19, b - 15, x + 8, b - 15], "rgba(0,0,0,.2)", null);
  if (lvl >= 2) line(g, x - 19, b - 15, x + 19, b - 15, "#e8c65a", 1.4);
  rect(g, x - 6, b - 11, 12, 11, "#5e3518");
  line(g, x - 6, b - 11, x + 6, b, "#d8c08a", 1.2);
  line(g, x + 6, b - 11, x - 6, b, "#d8c08a", 1.2);
  // Horseshoe on the gable
  g.beginPath(); g.arc(x, b - 21, 3.4, 0.15 * Math.PI, 0.85 * Math.PI, true);
  g.strokeStyle = "#e8c65a"; g.lineWidth = 1.8; g.stroke();
  rect(g, x + 11, b - 6, 9, 6, "#d9b84a", "#6b5110", 1);
  if (lvl === 3) rect(g, x - 20, b - 6, 8, 6, "#d9b84a", "#6b5110", 1);
}

export function drawBuilding(g, type, level, x, y, team, now = 0, aim = -Math.PI / 2, withPips = true) {
  if (type === "archer") archerTower(g, x, y, level, team);
  else if (type === "cannon") cannonTower(g, x, y, level, team, aim);
  else if (type === "mage") mageTower(g, x, y, level, team, now);
  else if (type === "barracks") barracks(g, x, y, level, team);
  else if (type === "stables") stables(g, x, y, level, team);
  if (withPips) pips(g, x, y + 19, level);
}

// Little pictures of each building for the menus, each scaled to fill its square
const ICON_FIT = { archer: [0.86, 0.86, 0.64], cannon: [1.05, 1.05, 1], mage: [0.7, 0.7, 0.64], barracks: [1.05, 0.95, 0.95], stables: [1, 1, 1] };
const iconCache = new Map();
export function buildingIcon(type, level, seat) {
  const key = `${type}${level}${seat}`;
  if (!iconCache.has(key)) {
    const c = document.createElement("canvas");
    c.width = 96; c.height = 96;
    const g = c.getContext("2d");
    const k = 2 * (ICON_FIT[type]?.[level - 1] || 0.8);
    g.setTransform(k, 0, 0, k, 2 * 24, 2 * 46);
    drawBuilding(g, type, level, 0, -14, TEAMS[seat], 1200, -Math.PI / 2, false);
    iconCache.set(key, c.toDataURL());
  }
  return iconCache.get(key);
}

/* ---------- Troops ---------- */

function swordsman(g, x, y, team, face, walk, swing, level, phase) {
  const bob = walk ? Math.abs(Math.sin(phase)) * 1.4 : 0;
  const stride = walk ? Math.sin(phase) * 2.2 : 0;
  shadow(g, x, y, 6, 2.2);
  line(g, x - 2, y - 5, x - 2 + stride, y, "#3a2a1a", 2);
  line(g, x + 2, y - 5, x + 2 - stride, y, "#3a2a1a", 2);
  const by = y - bob;
  rounded(g, x - 4, by - 12, 8, 8, 2, team.main, OUT, 1);
  line(g, x - 4, by - 6, x + 4, by - 6, "#5b3a1a", 1.2);
  circle(g, x, by - 15, 3.3, "#f0c9a0", OUT, 1);
  g.beginPath(); g.arc(x, by - 15.5, 3.6, Math.PI, 0); paint(g, level >= 2 ? "#e0c060" : "#b8bcc4", OUT, 1);
  if (level === 3) line(g, x, by - 19, x - face * 3, by - 21, team.light, 1.6);
  // Sword arm swings while fighting
  const a = swing ? Math.sin(phase * 1.6) * 0.9 : 0.2;
  const sx = x - face * 4, sy = by - 9;
  line(g, sx, sy, sx - face * Math.sin(a) * 7, sy - Math.cos(a) * 7, "#dfe4ea", 1.6);
  circle(g, x + face * 4.2, by - 8, 3.6, team.dark, "#d9c27a", 1);
}

function knight(g, x, y, team, face, walk, swing, level, phase) {
  const gallop = walk ? Math.sin(phase * 1.3) : 0;
  const bob = walk ? Math.abs(gallop) * 1.5 : 0;
  shadow(g, x, y, 10, 3);
  const by = y - bob;
  for (const [lx, k] of [[-6, 1], [-3, -1], [4, 1], [7, -1]]) line(g, x + lx * face, by - 7, x + lx * face + gallop * 2.5 * k, y, "#3a2618", 1.8);
  line(g, x - face * 9, by - 10, x - face * 13, by - 5, "#2b1b10", 2);
  oval(g, x, by - 10, 9, 4.5, team.horse, OUT, 1);
  oval(g, x + face * 9, by - 14, 3.8, 2.6, team.horse, OUT, 1);
  line(g, x + face * 7, by - 12, x + face * 9, by - 17, OUT, 1);
  rect(g, x - 5, by - 13, 10, 6, team.main, OUT, 0.9);
  rounded(g, x - 3, by - 21, 6, 8, 2, team.main, OUT, 1);
  circle(g, x, by - 23.5, 3.1, "#f0c9a0", OUT, 1);
  g.beginPath(); g.arc(x, by - 24, 3.4, Math.PI, 0); paint(g, level >= 2 ? "#e0c060" : "#c7cbd2", OUT, 1);
  line(g, x, by - 27, x - face * 3, by - 30, team.light, 2);
  const tilt = swing ? Math.sin(phase * 1.4) * 4 : 0;
  line(g, x + face * 2, by - 17, x + face * 17, by - 23 + tilt, "#8a6a3a", 1.6);
  poly(g, [x + face * 15, by - 23 + tilt, x + face * 11, by - 26 + tilt, x + face * 11, by - 21 + tilt], team.main, OUT, 0.6);
}

/* ---------- The renderer ---------- */

// The road under a troop: its position, and whether that stretch of road runs across the map
function roadAt(lane, s) {
  const { segs } = LANES[lane];
  let seg = segs[segs.length - 1];
  for (const g of segs) if (s <= g.s0 + g.len) { seg = g; break; }
  const f = Math.max(0, Math.min(1, (s - seg.s0) / seg.len));
  return { x: seg.x1 + (seg.x2 - seg.x1) * f, y: seg.y1 + (seg.y2 - seg.y1) * f, across: seg.y1 === seg.y2, dir: Math.sign(seg.x2 - seg.x1) };
}

export function createRenderer(canvas, viewerSeat) {
  const flip = viewerSeat === 1;
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const g = canvas.getContext("2d");
  const terrain = paintTerrain();
  const toScreen = (x, y) => (flip ? [W - x, H - y] : [x, y]);
  const facing = new Map(), aims = new Map();
  const shots = [], sparks = [], rings = [], popups = [];
  let lastNow = performance.now();

  function burst(x, y, colours, n, speed = 120, life = 0.5, size = 3) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * TAU, v = speed * (0.3 + Math.random() * 0.7);
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, life: life * (0.6 + Math.random() * 0.6), max: life, colour: colours[k % colours.length], size });
    }
  }

  // Turn battle events into arrows, explosions and gold pop-ups
  function feed(events, live, sounds) {
    if (!live) return;
    const now = performance.now();
    for (const e of events) {
      if (e.k === "shot") {
        let [x1, y1] = toScreen(e.x, e.y);
        const [x2, y2] = toScreen(e.tx, e.ty);
        if (e.type === "keep") { const near = (e.seat === 1) === flip; x1 = 240 + (x2 < 240 ? -40 : 40); y1 = near ? 676 : 44; }
        const lift = e.type === "keep" ? 0 : e.type === "mage" ? 44 : e.type === "cannon" ? 20 : 30;
        const dur = e.type === "cannon" ? 450 : e.type === "mage" ? 300 : 220;
        shots.push({ type: e.type, x1, y1: y1 - lift, x2, y2: y2 - 13, t0: now, dur, seat: e.seat });
        if (e.type === "cannon") aims.set(e.id, Math.atan2(y2 - (y1 + 14 - 19), x2 - x1));
        sounds?.shot(e.type, e.seat);
      } else if (e.k === "death") {
        const [x, y] = toScreen(e.x, e.y);
        burst(x, y - 11, ["#d8d2c4", "#9a948a", TEAMS[e.seat].main], 12, 75, 0.55, 2.8);
        if (e.to === viewerSeat) { popups.push({ x, y: y - 22, text: `+${e.bounty}`, t0: now, colour: "#ffd65a" }); sounds?.coin(); }
        else sounds?.fall();
      } else if (e.k === "build" || e.k === "upgrade") {
        const [x, y] = toScreen(e.x, e.y);
        burst(x, y + 10, e.k === "upgrade" ? ["#ffe27a", "#fff3c4"] : ["#c8b28a", "#9b8662"], 14, e.k === "upgrade" ? 90 : 60, 0.6, 2.5);
        rings.push({ x, y: y + 8, r0: 6, r1: 26, t0: now, dur: 500, colour: e.k === "upgrade" ? "255,226,122" : "210,190,150" });
        sounds?.build(e.k);
      } else if (e.k === "sell") {
        const [x, y] = toScreen(e.x, e.y);
        burst(x, y, ["#c8b28a", "#9b8662"], 16, 80, 0.6, 3);
        if (e.seat === viewerSeat) popups.push({ x, y: y - 16, text: `+${e.amount}`, t0: now, colour: "#ffd65a" });
      } else if (e.k === "siege") {
        const k = KEEPS[e.seat];
        const [x, y] = toScreen(k.x + (e.lane === 0 ? -60 : 60), k.y + (e.seat === 0 ? -40 : 40));
        if (Math.random() < 0.5) burst(x, y, ["#ffcf6a", "#ff8a3a", "#ffffff"], 5, 90, 0.35, 2);
      }
    }
  }

  function impact(s) {
    if (s.type === "cannon") {
      burst(s.x2, s.y2 + 6, ["#ffb347", "#ff7a2a", "#5a5048", "#3a332e"], 18, 110, 0.6, 3);
      rings.push({ x: s.x2, y: s.y2 + 6, r0: 4, r1: 34, t0: performance.now(), dur: 380, colour: "255,170,80" });
    } else if (s.type === "mage") {
      burst(s.x2, s.y2, ["#bfefff", "#8fb0ff", "#ffffff"], 10, 70, 0.45, 2.2);
      rings.push({ x: s.x2, y: s.y2 + 8, r0: 3, r1: 14, t0: performance.now(), dur: 300, colour: "150,220,255" });
    } else burst(s.x2, s.y2, ["#f4e2b8"], 3, 40, 0.25, 1.6);
  }

  function drawShot(s, f) {
    const x = s.x1 + (s.x2 - s.x1) * f, y = s.y1 + (s.y2 - s.y1) * f;
    if (s.type === "cannon") {
      const arc = Math.sin(f * Math.PI) * 26;
      circle(g, x, y - arc, 3.2, "#26262a", "#000", 0.8);
      return;
    }
    if (s.type === "mage") {
      for (let k = 3; k >= 1; k--) {
        const tf = Math.max(0, f - k * 0.06);
        circle(g, s.x1 + (s.x2 - s.x1) * tf, s.y1 + (s.y2 - s.y1) * tf, 2.6 - k * 0.5, `rgba(150,200,255,${0.5 - k * 0.12})`, null);
      }
      const grad = g.createRadialGradient(x, y, 0, x, y, 7);
      grad.addColorStop(0, "rgba(240,252,255,1)");
      grad.addColorStop(1, "rgba(120,140,255,0)");
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, 7, 0, TAU); g.fill();
      return;
    }
    const arc = Math.sin(f * Math.PI) * 10;
    const ang = Math.atan2(s.y2 - s.y1 - Math.cos(f * Math.PI) * Math.PI * 10, s.x2 - s.x1);
    const dx = Math.cos(ang) * 4.5, dy = Math.sin(ang) * 4.5;
    line(g, x - dx, y - arc - dy, x + dx, y - arc + dy, "#3b2a18", 1.3);
    line(g, x + dx * 0.6, y - arc + dy * 0.6, x + dx, y - arc + dy, "#cfd6dc", 1.6);
  }

  function draw(st, alpha, ui) {
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastNow) / 1000);
    lastNow = now;
    g.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    g.drawImage(terrain, 0, 0, W, H);

    // Where I can build, and what I've selected
    if (ui.mySeat >= 0 && ui.showZone) {
      g.strokeStyle = "rgba(255,255,255,.09)";
      g.lineWidth = 1;
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        if (!canBuild(ui.mySeat, c, r) || ui.occupied.has(c + "," + r)) continue;
        const [x, y] = toScreen(c * TILE + TILE / 2, r * TILE + TILE / 2);
        g.strokeRect(x - TILE / 2 + 2, y - TILE / 2 + 2, TILE - 4, TILE - 4);
      }
    }
    if (ui.hover) {
      const [x, y] = toScreen(ui.hover.c * TILE + TILE / 2, ui.hover.r * TILE + TILE / 2);
      g.fillStyle = "rgba(255,240,190,.16)";
      g.fillRect(x - TILE / 2 + 2, y - TILE / 2 + 2, TILE - 4, TILE - 4);
    }
    if (ui.range) {
      const [x, y] = toScreen(ui.range.x, ui.range.y);
      g.beginPath(); g.arc(x, y, ui.range.r, 0, TAU);
      g.fillStyle = "rgba(255,240,190,.10)"; g.fill();
      g.setLineDash([5, 5]); g.strokeStyle = "rgba(255,240,190,.75)"; g.lineWidth = 1.4; g.stroke(); g.setLineDash([]);
    }
    if (ui.selectedTile) {
      const [x, y] = toScreen(ui.selectedTile.c * TILE + TILE / 2, ui.selectedTile.r * TILE + TILE / 2);
      const p = 0.55 + 0.45 * Math.sin(now / 180);
      g.strokeStyle = `rgba(255,215,90,${p})`;
      g.lineWidth = 2.4;
      g.strokeRect(x - TILE / 2 + 2, y - TILE / 2 + 2, TILE - 4, TILE - 4);
    }

    // Everything standing on the field, drawn back to front
    const items = [];
    for (let seat = 0; seat < 2; seat++) {
      const k = KEEPS[seat], [x] = toScreen(k.x, k.y);
      const near = (seat === 1) === flip;
      items.push({ y: near ? 714 : 80, fn: () => drawKeep(g, x, near ? 714 : 80, TEAMS[seat], st.keep[seat] / ui.keepHp, now) });
    }
    for (const b of st.buildings) {
      const [x, y] = toScreen(b.x, b.y);
      const selected = ui.selectedBuilding === b.id;
      items.push({
        y: y + 14, fn: () => {
          if (selected) oval(g, x, y + 14, 19, 6, null, "rgba(255,215,90,.95)", 2);
          drawBuilding(g, b.type, b.level, x, y, TEAMS[b.seat], now, aims.get(b.id) ?? (((b.seat === 1) !== flip) ? Math.PI / 2 : -Math.PI / 2));
          const def = BUILDINGS[b.type];
          if (def.kind === "spawner") {
            const every = def.every[b.level - 1], f = 1 - Math.max(0, Math.min(1, b.cd / every));
            rect(g, x - 12, y + 24, 24, 3, "rgba(0,0,0,.45)", null);
            rect(g, x - 12, y + 24, 24 * f, 3, TEAMS[b.seat].light, null);
          }
        }
      });
    }
    for (const gh of ui.ghosts) {
      const [x, y] = toScreen(gh.c * TILE + TILE / 2, gh.r * TILE + TILE / 2);
      items.push({ y: y + 14, fn: () => { g.globalAlpha = 0.5; drawBuilding(g, gh.type, 1, x, y, TEAMS[gh.seat], now); g.globalAlpha = 1; } });
    }
    for (const t of st.troops) {
      const d = t.pd + (t.d - t.pd) * alpha;
      const s = t.seat === 0 ? d : LANE_LEN - d;
      const p = roadAt(t.lane, s);
      const spread = ((t.id % 3) - 1) * 5;
      const [x, y] = toScreen(p.x + (p.across ? 0 : spread), p.y + (p.across ? spread : 0));
      let face = facing.get(t.id) || (t.seat === 0 ? 1 : -1);
      if (p.across) {
        const worldDir = p.dir * (t.seat === 0 ? 1 : -1);
        face = flip ? -worldDir : worldDir;
        facing.set(t.id, face);
      }
      const walking = t.fight === 0;
      const phase = now / 95 + t.id * 1.7;
      items.push({
        y, fn: () => {
          g.save();
          g.translate(x, y);
          g.scale(TROOP_SCALE, TROOP_SCALE);
          if (t.slow > 0) oval(g, 0, 0, 8, 3, "rgba(150,220,255,.55)", null);
          if (t.unit === "knight") knight(g, 0, 0, TEAMS[t.seat], face, walking, t.fight > 0, t.level, phase);
          else swordsman(g, 0, 0, TEAMS[t.seat], face, walking, t.fight > 0, t.level, phase);
          if (t.hp < t.max) {
            const top = t.unit === "knight" ? 33 : 24, f = Math.max(0, t.hp / t.max);
            rect(g, -7, -top, 14, 2.6, "rgba(0,0,0,.6)", null);
            rect(g, -7, -top, 14 * f, 2.6, f > 0.5 ? "#6fe06a" : f > 0.25 ? "#f2c84b" : "#ef5a4a", null);
          }
          g.restore();
        }
      });
    }
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.fn();

    // Arrows, cannonballs and magic in flight
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i], f = (now - s.t0) / s.dur;
      if (f >= 1) { impact(s); shots.splice(i, 1); continue; }
      drawShot(s, Math.max(0, f));
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i], f = (now - r.t0) / r.dur;
      if (f >= 1) { rings.splice(i, 1); continue; }
      g.beginPath(); g.ellipse(r.x, r.y, r.r0 + (r.r1 - r.r0) * f, (r.r0 + (r.r1 - r.r0) * f) * 0.45, 0, 0, TAU);
      g.strokeStyle = `rgba(${r.colour},${1 - f})`; g.lineWidth = 2; g.stroke();
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.life -= dt;
      if (p.life <= 0) { sparks.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 220 * dt;
      g.globalAlpha = Math.min(1, p.life / p.max * 1.6);
      g.fillStyle = p.colour;
      g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    g.globalAlpha = 1;
    g.textAlign = "center";
    g.font = "700 12px 'Cinzel', Georgia, serif";
    for (let i = popups.length - 1; i >= 0; i--) {
      const p = popups[i], f = (now - p.t0) / 900;
      if (f >= 1) { popups.splice(i, 1); continue; }
      g.globalAlpha = 1 - f;
      g.lineWidth = 3; g.strokeStyle = "rgba(40,25,5,.85)";
      g.strokeText(p.text, p.x, p.y - f * 18);
      g.fillStyle = p.colour;
      g.fillText(p.text, p.x, p.y - f * 18);
    }
    g.globalAlpha = 1;
    if (facing.size > 600) facing.clear();
  }

  return {
    draw,
    feed,
    toWorld: (sx, sy) => (flip ? [W - sx, H - sy] : [sx, sy])
  };
}
