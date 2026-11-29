// Starfront's 3D view and heads-up display, drawn with plain canvas shapes.
import { STAR, MESHES, MESH_COLOURS, add, sub, scale, dot, cross, norm, len, qConj, qRotate } from "./world.js";

const NEAR = 2;

// Face normals for each shape, worked out once
const NORMALS = {};
for (const [k, m] of Object.entries(MESHES)) {
  NORMALS[k] = m.f.map(([a, b, c]) => norm(cross(sub(m.v[b], m.v[a]), sub(m.v[c], m.v[a]))));
}

const rgbCache = new Map();
function shade(hex, k) {
  let c = rgbCache.get(hex);
  if (!c) { c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); rgbCache.set(hex, c); }
  return `rgb(${Math.round(c[0] * k)},${Math.round(c[1] * k)},${Math.round(c[2] * k)})`;
}

export function createRenderer(canvas) {
  const g = canvas.getContext("2d");
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const stars = [];
  for (let i = 0; i < 900; i++) {
    const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z);
    stars.push({ d: [r * Math.cos(a), z, r * Math.sin(a)], b: 0.25 + rnd() * 0.75, s: rnd() < 0.08 ? 1.8 : 1.1 });
  }

  let W = 1, H = 1, F = 1, cx = 0, cy = 0, camPos = [0, 0, 0], camInv = [0, 0, 0, 1];
  const toCam = p => qRotate(camInv, sub(p, camPos));
  const proj = c => [cx + (F * c[0]) / c[2], cy - (F * c[1]) / c[2]];
  // Screen position of a point in the world, or null if it's behind us
  function project(p) {
    const c = toCam(p);
    if (c[2] < NEAR) return null;
    const [x, y] = proj(c);
    return { x, y, z: c[2], on: x >= 0 && x <= W && y >= 0 && y <= H };
  }

  function drawSun(c) {
    const [x, y] = proj(c), r = (F * STAR.radius) / c[2];
    const glow = g.createRadialGradient(x, y, r * 0.5, x, y, r * 3.2);
    glow.addColorStop(0, "rgba(255,214,130,.55)");
    glow.addColorStop(1, "rgba(255,180,90,0)");
    g.fillStyle = glow;
    g.beginPath(); g.arc(x, y, r * 3.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#fff1c2";
    g.beginPath(); g.arc(x, y, Math.max(1.5, r), 0, Math.PI * 2); g.fill();
  }

  function drawPlanet(pl, c) {
    const [x, y] = proj(c), r = (F * pl.r) / c[2];
    const colour = pl.alive ? pl.colour : "#3b3531";
    if (r < 1.2) { g.fillStyle = colour; g.fillRect(x - 1, y - 1, 2, 2); return; }
    const sun = toCam([0, 0, 0]), L = norm(sub(sun, c));
    const gx = x + L[0] * r * 0.55, gy = y - L[1] * r * 0.55;
    const grad = g.createRadialGradient(gx, gy, r * 0.1, x, y, r * 1.05);
    grad.addColorStop(0, shade(colour, 1.35));
    grad.addColorStop(0.55, colour);
    grad.addColorStop(1, shade(colour, 0.18));
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    if (!pl.alive) {
      g.strokeStyle = "rgba(255,110,60,.55)";
      g.lineWidth = Math.max(1, r * 0.03);
      for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(x - r * 0.6 + k * r * 0.3, y - r * 0.5); g.lineTo(x - r * 0.3 + k * r * 0.25, y + r * 0.4); g.stroke(); }
    }
  }

  function drawRing(centre, radius, normal, colour, width) {
    const n = norm(normal);
    let u = cross(n, [0, 1, 0]);
    if (len(u) < 1e-3) u = cross(n, [1, 0, 0]);
    u = norm(u);
    const v = cross(n, u);
    g.beginPath();
    let started = false;
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const c = toCam(add(centre, add(scale(u, Math.cos(a) * radius), scale(v, Math.sin(a) * radius))));
      if (c[2] < NEAR) { started = false; continue; }
      const [x, y] = proj(c);
      if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y);
    }
    g.strokeStyle = colour;
    g.lineWidth = width;
    g.stroke();
  }

  function drawMesh(m, c0) {
    const mesh = MESHES[m.kind], base = m.colour || MESH_COLOURS[m.kind], s = m.scale || 1;
    const size = (F * (m.r || 20)) / c0[2];
    if (size < 2.4) {
      const [x, y] = proj(c0);
      g.fillStyle = base;
      g.fillRect(x - 1.2, y - 1.2, 2.4, 2.4);
      return;
    }
    const pts = mesh.v.map(v => toCam(add(m.p, qRotate(m.q, scale(v, s)))));
    const toSun = norm(scale(m.p, -1));
    const faces = [];
    mesh.f.forEach((f, i) => {
      const a = pts[f[0]], b = pts[f[1]], c = pts[f[2]];
      if (a[2] < NEAR || b[2] < NEAR || c[2] < NEAR) return;
      const light = 0.32 + 0.68 * Math.abs(dot(qRotate(m.q, NORMALS[m.kind][i]), toSun));
      faces.push({ z: (a[2] + b[2] + c[2]) / 3, a: proj(a), b: proj(b), c: proj(c), light });
    });
    faces.sort((x, y) => y.z - x.z);
    for (const f of faces) {
      g.beginPath();
      g.moveTo(f.a[0], f.a[1]); g.lineTo(f.b[0], f.b[1]); g.lineTo(f.c[0], f.c[1]); g.closePath();
      g.fillStyle = m.flash ? "#ffffff" : shade(base, f.light);
      g.fill();
      g.strokeStyle = "rgba(0,0,0,.35)";
      g.lineWidth = 0.6;
      g.stroke();
    }
    if (m.engine) {
      const e = toCam(add(m.p, qRotate(m.q, [0, 0, -12 * s])));
      if (e[2] > NEAR) {
        const [x, y] = proj(e), r = Math.max(1.2, (F * 1.6 * s * m.engine) / e[2]);
        g.fillStyle = m.engineColour || "rgba(140,200,255,.75)";
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
    }
  }

  function drawBolt(b) {
    const a = toCam(b.a), h = toCam(b.b);
    if (a[2] < NEAR || h[2] < NEAR) return;
    const [x1, y1] = proj(a), [x2, y2] = proj(h);
    const w = Math.min(5, Math.max(1.2, (F * 2.2) / h[2]));
    g.lineCap = "round";
    g.strokeStyle = b.colour;
    g.globalAlpha = 0.35;
    g.lineWidth = w * 2.6;
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    g.globalAlpha = 1;
    g.strokeStyle = "#ffffff";
    g.lineWidth = Math.max(0.8, w * 0.6);
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  }

  function draw(scene) {
    const dpr = scene.dpr || 1;
    W = scene.w; H = scene.h; cx = W / 2; cy = H / 2;
    F = (H / 2) / Math.tan((scene.fov * Math.PI) / 360);
    camPos = scene.cam.p;
    camInv = qConj(scene.cam.q);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#03040b";
    g.fillRect(0, 0, W, H);

    for (const st of stars) {
      const c = qRotate(camInv, st.d);
      if (c[2] <= 0.02) continue;
      const x = cx + (F * c[0]) / c[2], y = cy - (F * c[1]) / c[2];
      if (x < 0 || y < 0 || x > W || y > H) continue;
      g.globalAlpha = st.b;
      g.fillStyle = "#ffffff";
      g.fillRect(x, y, st.s, st.s);
    }
    g.globalAlpha = 1;

    const items = [];
    const sunC = toCam([0, 0, 0]);
    if (sunC[2] > NEAR) items.push({ z: sunC[2], fn: () => drawSun(sunC) });
    for (const pl of scene.planets) {
      const c = toCam(pl.p);
      if (c[2] > NEAR) items.push({ z: c[2], fn: () => drawPlanet(pl, c) });
    }
    if (scene.gate) {
      const c = toCam(scene.gate.p);
      items.push({ z: Math.max(NEAR, c[2]), fn: () => {
        drawRing(scene.gate.p, scene.gate.r, scene.gate.p, "rgba(190,120,255,.8)", 2.5);
        drawRing(scene.gate.p, scene.gate.r * 0.8, scene.gate.p, "rgba(140,90,220,.45)", 1.5);
      } });
    }
    for (const m of scene.meshes) {
      const c = toCam(m.p);
      if (c[2] > NEAR) items.push({ z: c[2], fn: () => drawMesh(m, c) });
    }
    for (const b of scene.bolts) {
      const c = toCam(b.b);
      if (c[2] > NEAR) items.push({ z: c[2], fn: () => drawBolt(b) });
    }
    for (const p of scene.particles) {
      const c = toCam(p.p);
      if (c[2] <= NEAR) continue;
      items.push({ z: c[2], fn: () => {
        const [x, y] = proj(c), s = Math.min(36, Math.max(1, (F * p.size) / c[2])); // even close up, keep sparks small
        g.globalAlpha = Math.max(0, Math.min(1, p.alpha));
        g.fillStyle = p.colour;
        g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill();
        g.globalAlpha = 1;
      } });
    }
    items.sort((a, b) => b.z - a.z);
    for (const it of items) it.fn();

    if (scene.hud) drawHud(scene.hud);
  }

  /* ---------- Heads-up display ---------- */

  function text(str, x, y, colour = "#dff3ff", size = 12, align = "left", weight = 600) {
    g.font = `${weight} ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
    g.textAlign = align;
    g.textBaseline = "middle";
    g.fillStyle = "rgba(0,0,0,.55)";
    g.fillText(str, x + 1, y + 1);
    g.fillStyle = colour;
    g.fillText(str, x, y);
  }

  function brackets(x, y, s, colour, lw = 1.4) {
    const k = Math.max(4, s * 0.35);
    g.strokeStyle = colour;
    g.lineWidth = lw;
    g.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const ex = x + sx * s, ey = y + sy * s;
      g.moveTo(ex - sx * k, ey); g.lineTo(ex, ey); g.lineTo(ex, ey - sy * k);
    }
    g.stroke();
  }

  function bar(x, y, w, h, frac, colour, label) {
    g.fillStyle = "rgba(0,0,0,.5)";
    g.fillRect(x, y, w, h);
    g.fillStyle = colour;
    g.fillRect(x, y, w * Math.max(0, Math.min(1, frac)), h);
    g.strokeStyle = "rgba(255,255,255,.25)";
    g.lineWidth = 1;
    g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    if (label) text(label, x, y - 8, "#b9d9ea", 11);
  }

  function drawHud(h) {
    // Planet names and health
    for (const pl of h.planets || []) {
      const s = project(pl.p);
      if (!s || !s.on) continue;
      const r = (F * pl.r) / s.z;
      text(`${pl.name} ${pl.alive ? Math.round(pl.hp * 100) + "%" : "fallen"}`, s.x, s.y - r - 12, pl.alive ? "#cfe8ff" : "#ff8a6a", 11, "center");
    }
    // Brackets on ships, enemies and towers
    for (const b of h.brackets || []) {
      const s = project(b.p);
      if (!s || !s.on || b.selected) continue;
      brackets(s.x, s.y, Math.max(7, (F * b.r) / s.z), b.colour);
      if (b.label) text(b.label, s.x, s.y + Math.max(7, (F * b.r) / s.z) + 9, b.colour, 10, "center", 500);
    }
    // The selected target: brackets, lead indicator, or an arrow if it's off screen
    if (h.target) {
      const t = h.target, s = project(t.p);
      if (s && s.on) {
        const size = Math.max(11, (F * t.r) / s.z) + 4;
        brackets(s.x, s.y, size, "#ffe066", 2);
        text(t.name, s.x, s.y + size + 10, "#ffe066", 11, "center");
        if (h.lead) {
          const l = project(h.lead);
          if (l && l.on) {
            g.strokeStyle = "#ffe066";
            g.lineWidth = 1.4;
            g.beginPath(); g.arc(l.x, l.y, 6, 0, Math.PI * 2); g.stroke();
            g.setLineDash([3, 4]);
            g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(l.x, l.y); g.stroke();
            g.setLineDash([]);
          }
        }
      } else {
        const c = toCam(t.p);
        let ax = c[0], ay = -c[1];
        if (c[2] < 0) { ax = -ax; ay = -ay; }
        const a = Math.atan2(ay, ax), R = Math.min(W, H) * 0.42;
        const x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R;
        g.fillStyle = "#ffe066";
        g.beginPath();
        g.moveTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14);
        g.lineTo(x + Math.cos(a + 2.5) * 10, y + Math.sin(a + 2.5) * 10);
        g.lineTo(x + Math.cos(a - 2.5) * 10, y + Math.sin(a - 2.5) * 10);
        g.closePath(); g.fill();
      }
      // Target panel
      const px = W - 190, py = h.narrow ? 12 : 70;
      g.fillStyle = "rgba(5,12,24,.65)";
      g.fillRect(px, py, 176, 58);
      text("TARGET", px + 10, py + 12, "#ffe066", 10, "left", 700);
      text(t.name, px + 10, py + 28, "#ffffff", 13);
      text(t.dist >= 1000 ? `${(t.dist / 1000).toFixed(1)} km` : `${Math.round(t.dist)} m`, px + 166, py + 28, "#b9d9ea", 11, "right");
      bar(px + 10, py + 42, 156, 6, t.hp, t.hp > 0.5 ? "#6fe06a" : t.hp > 0.25 ? "#f2c84b" : "#ef5a4a");
    }
    // Crosshair: where your guns are pointing (a point in the world, or the middle of the screen)
    const aim = Array.isArray(h.crosshair) ? project(h.crosshair) : h.crosshair ? { x: cx, y: cy } : null;
    if (aim) {
      g.strokeStyle = "rgba(160,240,255,.9)";
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(aim.x, aim.y, 9, 0, Math.PI * 2);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(aim.x + dx * 14, aim.y + dy * 14); g.lineTo(aim.x + dx * 22, aim.y + dy * 22); }
      g.stroke();
    }
    // Radar: what's around us, seen from above, with forward at the top
    if (h.radar) {
      const R = Math.min(78, Math.max(56, Math.min(W, H) * 0.12)), rx = 18 + R, ry = H - 18 - R;
      g.fillStyle = "rgba(4,14,26,.72)";
      g.beginPath(); g.arc(rx, ry, R, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(120,200,255,.35)";
      g.lineWidth = 1;
      g.beginPath(); g.arc(rx, ry, R, 0, Math.PI * 2); g.moveTo(rx - R, ry); g.lineTo(rx + R, ry); g.moveTo(rx, ry - R); g.lineTo(rx, ry + R); g.stroke();
      g.beginPath(); g.arc(rx, ry, R / 2, 0, Math.PI * 2); g.stroke();
      const inv = qConj(h.radar.q);
      for (const it of h.radar.items) {
        const l = qRotate(inv, sub(it.p, h.radar.p));
        let dx = l[0] / h.radar.range, dy = -l[2] / h.radar.range;
        const d = Math.hypot(dx, dy);
        if (d > 1) { dx /= d; dy /= d; }
        const x = rx + dx * (R - 3), y = ry + dy * (R - 3);
        const above = l[1] > 40 ? 1 : l[1] < -40 ? -1 : 0;
        g.fillStyle = it.colour;
        g.globalAlpha = d > 1 ? 0.55 : 1;
        const s = it.size || 2.5;
        if (above > 0) { g.beginPath(); g.moveTo(x, y - s - 1); g.lineTo(x + s + 1, y + s); g.lineTo(x - s - 1, y + s); g.closePath(); g.fill(); }
        else if (above < 0) { g.beginPath(); g.moveTo(x, y + s + 1); g.lineTo(x + s + 1, y - s); g.lineTo(x - s - 1, y - s); g.closePath(); g.fill(); }
        else { g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill(); }
      }
      g.globalAlpha = 1;
      text(`${(h.radar.range / 1000).toFixed(0)} km`, rx + R - 2, ry + R - 6, "#8fb8cc", 9, "right", 500);
    }
    // Ship status
    if (h.ship) {
      const s = h.ship, R = Math.min(78, Math.max(56, Math.min(W, H) * 0.12));
      const bw = h.barsLeft ? Math.min(170, W * 0.44) : Math.min(220, W * 0.36);
      const bx = h.barsLeft ? 18 : cx - bw / 2, by = h.barsLeft ? H - 2 * R - 74 : H - 52;
      bar(bx, by, bw, 7, s.hull, s.hull > 0.5 ? "#6fe06a" : s.hull > 0.25 ? "#f2c84b" : "#ef5a4a", "HULL");
      bar(bx, by + 22, bw * 0.48, 6, s.shield, "#5fb6ff", "SHIELD");
      bar(bx + bw * 0.52, by + 22, bw * 0.48, 6, s.boost, "#ffd166", "BOOST");
      if (h.narrow) text(`${Math.round(s.speed)} m/s · throttle ${Math.round(s.throttle * 100)}%`, bx + bw / 2, by - 24, "#dff3ff", 11, "center", 600);
      else {
        text(`${Math.round(s.speed)} m/s`, bx + bw + 12, by + 4, "#dff3ff", 13, "left", 700);
        text(`throttle ${Math.round(s.throttle * 100)}%`, bx + bw + 12, by + 22, "#9fc4d6", 11);
      }
    }
    // Top left: who you are, credits and the battle
    let ty = 22;
    for (const line of h.lines || []) { text(line.text, 14, ty, line.colour || "#dff3ff", line.size || 12, "left", line.weight || 600); ty += (line.size || 12) + 7; }
    // Kill feed
    let fy = h.feedY || 24;
    for (const f of h.feed || []) { g.globalAlpha = f.alpha; text(f.text, cx, fy, f.colour || "#ffffff", h.narrow ? 11 : 12, "center"); fy += 18; }
    g.globalAlpha = 1;
    if (h.centre) text(h.centre, cx, cy - 70, h.centreColour || "#ffffff", h.narrow ? 17 : 22, "center", 800);
    if (h.centreSub) text(h.centreSub, cx, cy - 44, "#b9d9ea", 14, "center", 500);
    // A red flash round the edges when you're hit
    if (h.hurt) {
      const grad = g.createRadialGradient(cx, cy, Math.min(W, H) * 0.3, cx, cy, Math.max(W, H) * 0.7);
      grad.addColorStop(0, "rgba(255,40,30,0)");
      grad.addColorStop(1, `rgba(255,40,30,${0.45 * h.hurt})`);
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
    }
  }

  return { draw, project };
}
