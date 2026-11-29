// The painting engine for Colour Together.
//
// - The colours live on their own layer, at twice the picture's resolution so fine detail
//   still looks smooth when zoomed in. The line art is laid over the top.
// - "Stay inside the lines": each picture comes with a map of its outlines (walls.png). When a
//   stroke starts, we find the area it started in and clip the stroke to that area, so colour
//   never spills over a line into the next area.
// - Everyone receives the same strokes and the same outline map, so everyone's picture matches.

export const PAINT_SCALE = 2;
const MASK_CACHE = 40;

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't load " + url));
    img.src = url;
  });
}

// Load a picture's line art and its outline map
export async function loadPicture(pic) {
  const [art, wallsImg] = await Promise.all([loadImage(pic.art), loadImage(pic.walls)]);
  const w = wallsImg.naturalWidth, h = wallsImg.naturalHeight;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(wallsImg, 0, 0);
  const data = g.getImageData(0, 0, w, h).data;
  const walls = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) walls[i] = data[i * 4] < 128 ? 1 : 0;
  return { ...pic, w, h, artImg: art, walls };
}

export function createPainter({ w, h, walls }) {
  const layer = document.createElement("canvas");
  layer.width = w * PAINT_SCALE;
  layer.height = h * PAINT_SCALE;
  const lg = layer.getContext("2d");
  const scratch = document.createElement("canvas");
  scratch.width = scratch.height = 64;
  let sg = scratch.getContext("2d");

  const labels = new Int32Array(w * h); // which area each pixel belongs to (0 = not worked out yet)
  const areas = [null];
  const stack = new Int32Array(w * h);
  const masks = new Map();

  // Which area is at this point of the picture? Areas are worked out the first time they're needed.
  function areaAt(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return 0;
    let idx = iy * w + ix;
    if (walls[idx]) {
      // Started right on a line: use the nearest open area
      let best = -1, bestD = Infinity;
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const x2 = ix + dx, y2 = iy + dy;
          if (x2 < 0 || y2 < 0 || x2 >= w || y2 >= h) continue;
          const j = y2 * w + x2, d = dx * dx + dy * dy;
          if (!walls[j] && d < bestD) { bestD = d; best = j; }
        }
      }
      if (best < 0) return 0;
      idx = best;
    }
    return labels[idx] || flood(idx);
  }

  function flood(start) {
    const id = areas.length;
    let top = 0, minX = w, minY = h, maxX = 0, maxY = 0;
    stack[top++] = start;
    labels[start] = id;
    while (top) {
      const i = stack[--top], x = i % w, y = (i - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0 && !labels[i - 1] && !walls[i - 1]) { labels[i - 1] = id; stack[top++] = i - 1; }
      if (x < w - 1 && !labels[i + 1] && !walls[i + 1]) { labels[i + 1] = id; stack[top++] = i + 1; }
      if (y > 0 && !labels[i - w] && !walls[i - w]) { labels[i - w] = id; stack[top++] = i - w; }
      if (y < h - 1 && !labels[i + w] && !walls[i + w]) { labels[i + w] = id; stack[top++] = i + w; }
    }
    areas.push({ minX, minY, maxX, maxY });
    return id;
  }

  // A stencil of one area, reaching 2 pixels under its outline so colour tucks neatly under the lines
  function maskFor(id) {
    const hit = masks.get(id);
    if (hit) { masks.delete(id); masks.set(id, hit); return hit; }
    const A = areas[id], m = 2;
    const x0 = Math.max(0, A.minX - m), y0 = Math.max(0, A.minY - m);
    const x1 = Math.min(w - 1, A.maxX + m), y1 = Math.min(h - 1, A.maxY + m);
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const inside = new Uint8Array(bw * bh);
    for (let y = y0; y <= y1; y++) {
      const row = y * w, out = (y - y0) * bw - x0;
      for (let x = x0; x <= x1; x++) if (labels[row + x] === id) inside[out + x] = 1;
    }
    const across = new Uint8Array(bw * bh), grown = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        let v = 0;
        for (let k = -m; k <= m && !v; k++) { const xx = x + k; if (xx >= 0 && xx < bw) v = inside[y * bw + xx]; }
        across[y * bw + x] = v;
      }
    }
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        let v = 0;
        for (let k = -m; k <= m && !v; k++) { const yy = y + k; if (yy >= 0 && yy < bh) v = across[yy * bw + x]; }
        grown[y * bw + x] = v;
      }
    }
    const img = new ImageData(bw, bh);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const i = y * bw + x;
        if (inside[i] || (grown[i] && walls[(y + y0) * w + x + x0])) img.data[i * 4 + 3] = 255;
      }
    }
    const canvas = document.createElement("canvas");
    canvas.width = bw;
    canvas.height = bh;
    canvas.getContext("2d").putImageData(img, 0, 0);
    const mask = { canvas, x0, y0, bw, bh };
    masks.set(id, mask);
    if (masks.size > MASK_CACHE) masks.delete(masks.keys().next().value);
    return mask;
  }

  function trace(g, pts, size, ox, oy) {
    const S = PAINT_SCALE;
    g.beginPath();
    let moved = false;
    for (let i = 2; i < pts.length; i += 2) if (pts[i] !== pts[0] || pts[i + 1] !== pts[1]) moved = true;
    if (!moved) {
      g.arc(pts[0] * S - ox, pts[1] * S - oy, (size * S) / 2, 0, Math.PI * 2);
      g.fill();
      return;
    }
    g.moveTo(pts[0] * S - ox, pts[1] * S - oy);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i] * S - ox, pts[i + 1] * S - oy);
    g.lineWidth = size * S;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.stroke();
  }

  // Draw one piece of a stroke: { pts: [x, y, x, y, ...] in picture pixels, size, colour, rubber, area }
  function draw(seg) {
    const pts = seg.pts;
    if (!pts || pts.length < 2) return;
    const S = PAINT_SCALE, r = seg.size / 2 + 2;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      if (pts[i] < minX) minX = pts[i];
      if (pts[i] > maxX) maxX = pts[i];
      if (pts[i + 1] < minY) minY = pts[i + 1];
      if (pts[i + 1] > maxY) maxY = pts[i + 1];
    }
    let bx = Math.max(0, Math.floor((minX - r) * S)), by = Math.max(0, Math.floor((minY - r) * S));
    let bx2 = Math.min(layer.width, Math.ceil((maxX + r) * S)), by2 = Math.min(layer.height, Math.ceil((maxY + r) * S));
    const colour = seg.rubber ? "#000" : seg.colour;

    if (!seg.area) {
      lg.save();
      lg.globalCompositeOperation = seg.rubber ? "destination-out" : "source-over";
      lg.strokeStyle = lg.fillStyle = colour;
      trace(lg, pts, seg.size, 0, 0);
      lg.restore();
      return;
    }

    const mask = maskFor(seg.area);
    bx = Math.max(bx, mask.x0 * S);
    by = Math.max(by, mask.y0 * S);
    bx2 = Math.min(bx2, (mask.x0 + mask.bw) * S);
    by2 = Math.min(by2, (mask.y0 + mask.bh) * S);
    const bw = bx2 - bx, bh = by2 - by;
    if (bw <= 0 || bh <= 0) return;
    if (scratch.width < bw || scratch.height < bh) {
      scratch.width = Math.max(scratch.width, bw);
      scratch.height = Math.max(scratch.height, bh);
      sg = scratch.getContext("2d");
    }
    sg.globalCompositeOperation = "source-over";
    sg.clearRect(0, 0, bw, bh);
    sg.strokeStyle = sg.fillStyle = colour;
    trace(sg, pts, seg.size, bx, by);
    sg.globalCompositeOperation = "destination-in";
    sg.imageSmoothingEnabled = true;
    sg.drawImage(mask.canvas, mask.x0 * S - bx, mask.y0 * S - by, mask.bw * S, mask.bh * S);
    sg.globalCompositeOperation = "source-over";
    lg.save();
    lg.globalCompositeOperation = seg.rubber ? "destination-out" : "source-over";
    lg.drawImage(scratch, 0, 0, bw, bh, bx, by, bw, bh);
    lg.restore();
  }

  return {
    layer,
    areaAt,
    draw,
    clear: () => lg.clearRect(0, 0, layer.width, layer.height)
  };
}
