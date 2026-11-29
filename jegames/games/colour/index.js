// Colour Together: a calm, shared colouring page.
//
// Everyone in the room colours the same picture. Each stroke is saved to the database in small
// pieces as it's drawn, so others see it appear almost straight away, and the picture is still
// there when you come back. Each room has its own copy of each picture, so a new room starts with
// a fresh one, and the public room keeps one picture everyone shares.
//
// Database layout, under rooms/<CODE>/colour/<picture>:
//   strokes  { <key>: { u: who, g: stroke id, c: colour, s: size, e: rubber, a: area start, p: points } }
//   cursors  { <person>: { x, y, c, n, at } }  where everyone is colouring right now
import { child, push, set, update, remove, onValue, onChildAdded, onChildRemoved, onDisconnect, serverTimestamp } from "../../firebase.js";
import { randomId, cleanName, safeColour } from "../../util.js";
import { loadPicture, createPainter, PAINT_SCALE } from "./painter.js";

const PICTURES = [
  {
    id: "family",
    name: "Family in the garden",
    art: new URL("./pictures/family/art.png", import.meta.url).href,
    walls: new URL("./pictures/family/walls.png", import.meta.url).href
  }
];

const PALETTE = [
  // skin
  "#f8dcc8", "#f0c4a4", "#dda27c", "#bd7f58", "#8f5c3c", "#5f3c27",
  // hair
  "#f2dc9c", "#cf9a5e", "#7c4c2c", "#3e2b1f", "#a9a39a", "#262422",
  // garden
  "#dcebbd", "#a9d080", "#6aad57", "#3f803c", "#2a5a2f", "#9bb59a",
  // sky and water
  "#dff0fb", "#a8d5f2", "#6aa8da", "#3d70b2", "#253f7a", "#b9c7e8",
  // warm
  "#fff0a6", "#ffd166", "#f7a35c", "#ee7656", "#d14f50", "#a63a4a",
  // soft and earthy
  "#f6b8cc", "#d9a8e0", "#9b7ac0", "#e8d6b6", "#a98563", "#6c5444"
];

const ICON = [
  "...###...",
  "..#####..",
  ".###.###.",
  ".##...##.",
  ".###.###.",
  "..#####..",
  "...###...",
  "....#...."
];

const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONS = {
  brush: svg('<path d="M19.5 3.5 10 13"/><path d="M9 12c-2.8 0-4 1.8-4 3.8 0 1.2-.8 2.2-2 2.7 2.6 1.3 6.5.9 8-.8 1.4-1.6 1-3.9-2-5.7z" fill="currentColor"/>'),
  rubber: svg('<path d="M3.5 14.5 13 5l6 6-9.5 9.5H6.5z"/><path d="M9 9l6 6"/><path d="M11 20.5h9"/>'),
  move: svg('<path d="M12 3v18M3 12h18"/><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>'),
  undo: svg('<path d="M8 6 3 11l5 5"/><path d="M3 11h11a6 6 0 0 1 0 12h-2"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  minus: svg('<path d="M5 12h14"/>'),
  save: svg('<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/>'),
  share: svg('<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>')
};

export default {
  id: "colour",
  name: "Colour Together",
  players: "Any number of people",
  blurb: "A calm, shared colouring page. Colour side by side in real time, and pick up where you left off.",
  icon: ICON,
  accent: "#f6b8cc",
  inviteText: "You've been invited to colour a picture together.",
  persistent: true, // the picture is kept for good: people drop in and out
  startLabel: "Start colouring",
  lobbyLine: (info, people, list) => `Colouring now: ${list(people)}`,
  sound: false,
  newState: () => ({ picture: PICTURES[0].id }),
  start
};

const TEMPLATE = `
  <div class="ct">
    <div class="ct-stage">
      <canvas aria-label="The picture. Draw on it to colour it in."></canvas>
      <div class="ct-loading">Getting the picture ready...</div>
      <div class="ct-zoom">
        <button type="button" class="ct-zbtn" data-zoom="out" aria-label="Zoom out">${ICONS.minus}</button>
        <button type="button" class="ct-zbtn ct-zfit" data-zoom="fit" aria-label="Fit the picture">100%</button>
        <button type="button" class="ct-zbtn" data-zoom="in" aria-label="Zoom in">${ICONS.plus}</button>
      </div>
    </div>
    <aside class="ct-side">
      <div class="ct-tools" role="toolbar" aria-label="Tools">
        <button type="button" class="ct-tool" data-tool="brush" aria-pressed="true">${ICONS.brush}<span>Brush</span></button>
        <button type="button" class="ct-tool" data-tool="rubber" aria-pressed="false">${ICONS.rubber}<span>Rubber</span></button>
        <button type="button" class="ct-tool" data-tool="move" aria-pressed="false">${ICONS.move}<span>Move</span></button>
        <button type="button" class="ct-tool ct-undo" disabled>${ICONS.undo}<span>Undo</span></button>
      </div>
      <div class="ct-size">
        <label for="ct-size">Size</label>
        <input id="ct-size" type="range" min="2" max="60" step="1" value="14">
        <span class="ct-preview"><i></i></span>
      </div>
      <label class="ct-switch"><input type="checkbox"><span class="ct-track"><i></i></span><span>Stay inside the lines</span></label>
      <div class="ct-palette" role="radiogroup" aria-label="Colours"></div>
      <label class="ct-more">More colours <input type="color" value="#7fb8a4"></label>
      <div class="ct-people"></div>
      <button type="button" class="ct-share">${ICONS.share}<span>Invite someone</span></button>
      <input class="ct-link" type="text" readonly hidden aria-label="Link to this picture">
      <p class="ct-hint">Pinch or scroll to zoom in for the fine detail. Drag with two fingers, or use Move, to look around.</p>
      <button type="button" class="ct-save">${ICONS.save}<span>Save a copy</span></button>
    </aside>
  </div>`;

function start({ gameRef, roomRef, me, serverNow, getMembers, mount, inviteLink }) {
  mount.innerHTML = TEMPLATE;
  const q = s => mount.querySelector(s);
  const stage = q(".ct-stage"), canvas = q("canvas"), g = canvas.getContext("2d");

  let pic = null, painter = null, ready = false, stopped = false;
  let strokesRef = null, cursorsRef = null, myCursorRef = null;
  const unsubs = [];

  // Brush settings, remembered on this device
  const saved = (() => { try { return JSON.parse(localStorage.getItem("ct-brush") || "{}"); } catch { return {}; } })();
  let tool = "brush";
  let colour = /^#[0-9a-f]{6}$/i.test(saved.colour || "") ? saved.colour : "#f6b8cc";
  let brush = Math.min(60, Math.max(2, Number(saved.size) || 14));
  let stayInside = (() => { try { return localStorage.getItem("ct-inside") === "on"; } catch { return false; } })();
  const remember = () => { try { localStorage.setItem("ct-brush", JSON.stringify({ colour, size: brush })); } catch { /* fine */ } };

  // Strokes
  const segments = [];        // every saved piece of every stroke, in order: { key, seg }
  const known = new Set();    // keys already drawn
  const mine = new Set();     // keys I drew this visit
  const undoStack = [];       // my strokes, newest last: [keys]
  let stroke = null;          // the stroke I'm drawing right now
  let needRedraw = false, dirty = true;
  let cursors = {};

  /* ---------- View: zoom and pan ---------- */

  const view = { z: 1, ox: 0, oy: 0, fitted: true };
  let cw = 300, ch = 300;
  const fitZoom = () => (pic ? Math.min((cw - 24) / pic.w, (ch - 24) / pic.h) : 1);

  function fit() {
    if (!pic) return;
    view.z = fitZoom();
    view.ox = (cw - pic.w * view.z) / 2;
    view.oy = (ch - pic.h * view.z) / 2;
    view.fitted = true;
    showZoom();
    dirty = true;
  }
  function keepInView() {
    const pw = pic.w * view.z, ph = pic.h * view.z, keep = 80;
    view.ox = Math.min(cw - keep, Math.max(keep - pw, view.ox));
    view.oy = Math.min(ch - keep, Math.max(keep - ph, view.oy));
  }
  function zoomAt(sx, sy, z) {
    if (!pic) return;
    z = Math.min(12, Math.max(fitZoom() * 0.6, z));
    const ix = (sx - view.ox) / view.z, iy = (sy - view.oy) / view.z;
    view.z = z;
    view.ox = sx - ix * z;
    view.oy = sy - iy * z;
    view.fitted = false;
    keepInView();
    showZoom();
    dirty = true;
  }
  function showZoom() {
    const label = q(".ct-zfit");
    if (label) label.textContent = `${Math.round((view.z / fitZoom()) * 100)}%`;
  }
  const toPicture = (sx, sy) => [(sx - view.ox) / view.z, (sy - view.oy) / view.z];

  const resizer = new ResizeObserver(() => {
    if (stopped) return;
    const r = stage.getBoundingClientRect();
    cw = Math.max(1, r.width);
    ch = Math.max(1, r.height);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    if (view.fitted) fit(); else if (pic) { keepInView(); showZoom(); }
    dirty = true;
  });
  resizer.observe(stage);

  q(".ct-zoom").addEventListener("click", e => {
    const b = e.target.closest("[data-zoom]");
    if (!b) return;
    if (b.dataset.zoom === "fit") fit();
    else zoomAt(cw / 2, ch / 2, view.z * (b.dataset.zoom === "in" ? 1.5 : 1 / 1.5));
  });

  /* ---------- Load the picture and the saved colouring ---------- */

  let opening = false;
  unsubs.push(onValue(child(gameRef, "picture"), snap => {
    const id = snap.val();
    if (!id || opening) return; // only ever open one picture per visit
    opening = true;
    openPicture(PICTURES.find(p => p.id === id) || PICTURES[0]);
  }));

  async function openPicture(def) {
    try {
      pic = await loadPicture(def);
    } catch (err) {
      q(".ct-loading").textContent = "Sorry, the picture couldn't be loaded. Check your connection and try again.";
      console.error(err);
      return;
    }
    if (stopped) return;
    painter = createPainter(pic);
    fit();
    const base = child(roomRef, `colour/${pic.id}`);
    strokesRef = child(base, "strokes");
    cursorsRef = child(base, "cursors");
    myCursorRef = child(cursorsRef, me.id);
    onDisconnect(myCursorRef).remove();
    unsubs.push(onChildAdded(strokesRef, snap => {
      const key = snap.key;
      if (known.has(key)) return;
      known.add(key);
      const seg = decode(snap.val());
      if (!seg) return;
      addSegment(key, seg);
      painter.draw(seg);
      dirty = true;
    }));
    unsubs.push(onChildRemoved(strokesRef, snap => {
      if (removeSegment(snap.key)) { known.delete(snap.key); needRedraw = true; }
    }));
    unsubs.push(onValue(cursorsRef, snap => { cursors = snap.val() || {}; dirty = true; }));
    ready = true;
    q(".ct-loading").hidden = true;
  }

  // Points are stored in half-pixels, each one relative to the last, to keep them small
  const snapHalf = v => Math.round(v * 2) / 2;
  function encodePoints(pts) {
    let px = 0, py = 0;
    const out = [];
    for (let i = 0; i < pts.length; i += 2) {
      const x = Math.round(pts[i] * 2), y = Math.round(pts[i + 1] * 2);
      out.push(x - px, y - py);
      px = x;
      py = y;
    }
    return out.join(",");
  }
  function decode(v) {
    if (!v || typeof v.p !== "string" || !painter) return null;
    const nums = v.p.split(",", 4000).map(Number);
    if (nums.length < 2 || nums.some(n => !Number.isFinite(n))) return null;
    const pts = [];
    let x = 0, y = 0;
    for (let i = 0; i + 1 < nums.length; i += 2) {
      x += nums[i];
      y += nums[i + 1];
      pts.push(x / 2, y / 2);
    }
    let area = 0;
    if (typeof v.a === "string") {
      const [ax, ay] = v.a.split(",").map(Number);
      if (Number.isFinite(ax) && Number.isFinite(ay)) area = painter.areaAt(ax / 2, ay / 2);
    }
    return { pts, size: Math.min(150, Math.max(0.3, Number(v.s) || 4)), colour: safeColour(v.c), rubber: !!v.e, area };
  }

  function addSegment(key, seg) {
    if (!segments.length || segments[segments.length - 1].key < key) { segments.push({ key, seg }); return; }
    let lo = 0, hi = segments.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (segments[mid].key < key) lo = mid + 1; else hi = mid; }
    segments.splice(lo, 0, { key, seg });
  }
  function removeSegment(key) {
    const i = segments.findIndex(s => s.key === key);
    if (i < 0) return false;
    segments.splice(i, 1);
    return true;
  }
  function redrawAll() {
    painter.clear();
    for (const s of segments) painter.draw(s.seg);
    if (stroke) painter.draw({ ...strokeStyle(stroke), pts: stroke.pts.slice(Math.max(0, stroke.sent - 1) * 2) });
    dirty = true;
  }

  /* ---------- Drawing my strokes ---------- */

  const strokeStyle = s => ({ size: s.size, colour: s.colour, rubber: s.rubber, area: s.area });

  function beginStroke(ix, iy) {
    ix = snapHalf(ix);
    iy = snapHalf(iy);
    const area = stayInside ? painter.areaAt(ix, iy) : 0;
    stroke = {
      id: randomId(8), colour, rubber: tool === "rubber", area,
      size: Math.round(Math.min(140, Math.max(0.4, brush / view.z)) * 10) / 10,
      seed: area ? `${ix * 2},${iy * 2}` : null,
      pts: [ix, iy], sent: 0, keys: [], lastSend: performance.now()
    };
    painter.draw({ ...strokeStyle(stroke), pts: [ix, iy] });
    dirty = true;
  }

  function extendStroke(ix, iy) {
    ix = snapHalf(ix);
    iy = snapHalf(iy);
    const n = stroke.pts.length, lx = stroke.pts[n - 2], ly = stroke.pts[n - 1];
    if (Math.hypot(ix - lx, iy - ly) * view.z < 1.5) return;
    stroke.pts.push(ix, iy);
    painter.draw({ ...strokeStyle(stroke), pts: [lx, ly, ix, iy] });
    dirty = true;
    if (performance.now() - stroke.lastSend > 110 || stroke.pts.length / 2 - stroke.sent > 40) sendStroke();
  }

  // Save the newest part of my stroke, starting from the last saved point so the pieces join up
  function sendStroke() {
    const from = Math.max(0, stroke.sent - 1);
    const pts = stroke.pts.slice(from * 2);
    if (stroke.sent > 0 && pts.length < 4) return;
    const ref = push(strokesRef);
    const data = { u: me.id, g: stroke.id, c: stroke.colour, s: stroke.size, p: encodePoints(pts) };
    if (stroke.rubber) data.e = 1;
    if (stroke.seed) data.a = stroke.seed;
    known.add(ref.key);
    mine.add(ref.key);
    addSegment(ref.key, { ...strokeStyle(stroke), pts });
    stroke.keys.push(ref.key);
    set(ref, data).catch(err => console.error(err));
    stroke.sent = stroke.pts.length / 2;
    stroke.lastSend = performance.now();
  }

  function endStroke() {
    if (!stroke) return;
    sendStroke();
    if (stroke.keys.length) undoStack.push(stroke.keys);
    if (undoStack.length > 60) undoStack.shift();
    stroke = null;
    q(".ct-undo").disabled = !undoStack.length;
  }

  function undo() {
    if (stroke || !undoStack.length) return;
    const keys = undoStack.pop();
    const changes = {};
    for (const k of keys) { changes[k] = null; removeSegment(k); }
    needRedraw = true;
    update(strokesRef, changes).catch(err => console.error(err));
    q(".ct-undo").disabled = !undoStack.length;
  }

  /* ---------- Where everyone is colouring ---------- */

  let lastCursor = 0;
  function shareCursor(ix, iy) {
    if (!myCursorRef) return;
    const now = performance.now();
    if (now - lastCursor < 120) return;
    lastCursor = now;
    set(myCursorRef, { x: Math.round(ix), y: Math.round(iy), c: tool === "rubber" ? "#ffffff" : colour, n: cleanName(me.name), at: serverTimestamp() });
  }

  /* ---------- Pointer, touch and wheel ---------- */

  const pointers = new Map();
  let mode = null; // "draw", "wait" (a finger just landed: stroke or pinch?), "pan", "pinch", "rest"
  let waiting = null, panFrom = null, pinchFrom = null, spaceHeld = false, hover = null;
  const at = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  function startPinch() {
    const [a, b] = [...pointers.values()];
    mode = "pinch";
    pinchFrom = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, z: view.z, ox: view.ox, oy: view.oy };
  }
  function movePinch() {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const z = Math.min(12, Math.max(fitZoom() * 0.6, pinchFrom.z * d / pinchFrom.d));
    const ix = (pinchFrom.cx - pinchFrom.ox) / pinchFrom.z, iy = (pinchFrom.cy - pinchFrom.oy) / pinchFrom.z;
    view.z = z;
    view.ox = cx - ix * z;
    view.oy = cy - iy * z;
    view.fitted = false;
    keepInView();
    showZoom();
    dirty = true;
  }
  function commitTouch() {
    if (mode !== "wait" || !waiting) return;
    mode = "draw";
    const [first, ...rest] = waiting;
    waiting = null;
    beginStroke(...toPicture(first.x, first.y));
    for (const p of rest) extendStroke(...toPicture(p.x, p.y));
  }

  canvas.addEventListener("pointerdown", e => {
    if (!ready) return;
    const p = at(e);
    pointers.set(e.pointerId, p);
    try { canvas.setPointerCapture(e.pointerId); } catch { /* not every pointer can be captured */ }
    if (pointers.size === 2) {
      if (mode === "draw") endStroke();   // keep what was drawn, then zoom
      waiting = null;                      // it was the start of a pinch, not a stroke
      startPinch();
      return;
    }
    if (pointers.size > 2) return;
    if (tool === "move" || spaceHeld || e.button === 1 || e.button === 2) {
      mode = "pan";
      panFrom = { x: p.x, y: p.y, ox: view.ox, oy: view.oy };
      return;
    }
    if (e.button !== 0) return;
    if (e.pointerType === "mouse") hover = p;
    if (e.pointerType === "touch") {
      mode = "wait";
      waiting = [p];
      setTimeout(commitTouch, 90);
      return;
    }
    mode = "draw";
    beginStroke(...toPicture(p.x, p.y));
    shareCursor(...toPicture(p.x, p.y));
  });

  canvas.addEventListener("pointermove", e => {
    if (!ready) return;
    const p = at(e);
    if (!pointers.has(e.pointerId)) {
      if (e.pointerType === "mouse") { hover = p; dirty = true; shareCursor(...toPicture(p.x, p.y)); }
      return;
    }
    pointers.set(e.pointerId, p);
    if (mode === "pinch" && pointers.size >= 2) movePinch();
    else if (mode === "pan") {
      view.ox = panFrom.ox + p.x - panFrom.x;
      view.oy = panFrom.oy + p.y - panFrom.y;
      view.fitted = false;
      keepInView();
      dirty = true;
    } else if (mode === "wait") {
      waiting.push(p);
      if (Math.hypot(p.x - waiting[0].x, p.y - waiting[0].y) > 10) commitTouch();
    } else if (mode === "draw" && stroke) {
      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ce of events.length ? events : [e]) { const pt = at(ce); extendStroke(...toPicture(pt.x, pt.y)); }
      shareCursor(...toPicture(p.x, p.y));
    }
    if (e.pointerType === "mouse") hover = p;
  });

  const lift = e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (mode === "wait") { commitTouch(); endStroke(); }
    else if (mode === "draw") endStroke();
    if (pointers.size === 0) mode = null;
    else if (mode === "pinch") mode = "rest"; // the other finger is still down: don't start drawing
  };
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);
  canvas.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") { hover = null; dirty = true; } });
  canvas.addEventListener("contextmenu", e => e.preventDefault());

  canvas.addEventListener("wheel", e => {
    if (!ready) return;
    e.preventDefault();
    const p = at(e);
    const trackpadScroll = !e.ctrlKey && e.deltaMode === 0 && (Math.abs(e.deltaX) > 0.5 || Math.abs(e.deltaY) < 30);
    if (trackpadScroll) {
      view.ox -= e.deltaX;
      view.oy -= e.deltaY;
      view.fitted = false;
      keepInView();
      dirty = true;
      return;
    }
    const step = e.deltaY * (e.deltaMode === 1 ? 33 : 1) * (e.ctrlKey ? 0.01 : 0.0015);
    zoomAt(p.x, p.y, view.z * Math.exp(-step));
  }, { passive: false });

  const onKey = e => {
    if (e.target?.closest?.("input, textarea")) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); undo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === "b") setTool("brush");
    else if (k === "e") setTool("rubber");
    else if (k === "m" || k === "h") setTool("move");
    else if (k === "+" || k === "=") zoomAt(cw / 2, ch / 2, view.z * 1.5);
    else if (k === "-") zoomAt(cw / 2, ch / 2, view.z / 1.5);
    else if (k === "0") fit();
    else if (k === "[") setSize(brush - 2);
    else if (k === "]") setSize(brush + 2);
    else if (k === " ") { spaceHeld = true; e.preventDefault(); }
  };
  const onKeyUp = e => { if (e.key === " ") spaceHeld = false; };
  addEventListener("keydown", onKey);
  addEventListener("keyup", onKeyUp);

  /* ---------- Tools and palette ---------- */

  function setTool(t) {
    tool = t;
    for (const b of mount.querySelectorAll("[data-tool]")) b.setAttribute("aria-pressed", String(b.dataset.tool === t));
    canvas.style.cursor = t === "move" ? "grab" : "none";
    dirty = true;
  }
  function setColour(c) {
    colour = c;
    if (tool !== "brush") setTool("brush");
    for (const b of mount.querySelectorAll(".ct-swatch")) b.setAttribute("aria-checked", String(b.dataset.colour === c));
    q(".ct-more input").value = c;
    showPreview();
    remember();
  }
  function setSize(v) {
    brush = Math.min(60, Math.max(2, Math.round(v)));
    q("#ct-size").value = String(brush);
    showPreview();
    remember();
    dirty = true;
  }
  function showPreview() {
    const dot = q(".ct-preview i");
    dot.style.width = dot.style.height = `${Math.max(4, Math.min(30, brush))}px`;
    dot.style.background = colour;
  }

  for (const b of mount.querySelectorAll("[data-tool]")) b.onclick = () => setTool(b.dataset.tool);
  q(".ct-undo").onclick = undo;
  q("#ct-size").oninput = e => setSize(Number(e.target.value));
  const insideBox = q(".ct-switch input");
  insideBox.checked = stayInside;
  insideBox.onchange = () => {
    stayInside = insideBox.checked;
    try { localStorage.setItem("ct-inside", stayInside ? "on" : "off"); } catch { /* fine */ }
  };
  q(".ct-more input").oninput = e => setColour(e.target.value);
  q(".ct-palette").append(...PALETTE.map(c => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ct-swatch";
    b.dataset.colour = c;
    b.style.background = c;
    b.setAttribute("role", "radio");
    b.setAttribute("aria-label", "Colour " + c);
    b.onclick = () => setColour(c);
    return b;
  }));
  setColour(colour);
  setSize(brush);
  setTool("brush");

  q(".ct-save").onclick = () => {
    if (!painter) return;
    const c = document.createElement("canvas");
    c.width = pic.w * PAINT_SCALE;
    c.height = pic.h * PAINT_SCALE;
    const x = c.getContext("2d");
    x.fillStyle = "#ffffff";
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(painter.layer, 0, 0);
    x.globalCompositeOperation = "multiply";
    x.drawImage(pic.artImg, 0, 0, c.width, c.height);
    c.toBlob(blob => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `colour-together-${pic.id}.png`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, "image/png");
  };

  // Share a link that brings someone straight into this picture
  q(".ct-share").onclick = async () => {
    const url = inviteLink ? inviteLink() : location.href;
    const label = q(".ct-share span"), field = q(".ct-link");
    const reset = () => setTimeout(() => { if (label.isConnected) label.textContent = "Invite someone"; }, 2500);
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: "Colour Together", text: "Come and colour this picture with me.", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      label.textContent = "Link copied";
      reset();
    } catch (err) {
      if (err?.name === "AbortError") return; // they closed the share sheet
      field.hidden = false;
      field.value = url;
      field.focus();
      field.select();
      label.textContent = "Copy this link";
      reset();
    }
  };

  // Who's here, with the colour they're using
  let peopleKey = "";
  function renderPeople() {
    const members = getMembers(), now = serverNow();
    const list = Object.keys(members).map(id => {
      const cur = cursors[id];
      const active = cur && now - (Number(cur.at) || 0) < 8000;
      return { id, name: cleanName(members[id].name), colour: safeColour(cur?.c || members[id].colour), active };
    });
    const key = JSON.stringify(list);
    if (key === peopleKey) return;
    peopleKey = key;
    const box = q(".ct-people");
    box.replaceChildren();
    const title = document.createElement("p");
    title.className = "ct-label";
    title.textContent = list.length > 1 ? "Colouring together" : "Colouring";
    box.append(title);
    for (const p of list) {
      const chip = document.createElement("span");
      chip.className = "ct-person" + (p.active ? " is-active" : "");
      const dot = document.createElement("i");
      dot.style.background = p.colour;
      chip.append(dot, p.name + (p.id === me.id ? " (you)" : ""));
      box.append(chip);
    }
  }

  /* ---------- Drawing the screen ---------- */

  function render() {
    if (needRedraw && painter) { needRedraw = false; redrawAll(); }
    renderPeople();
    if (!dirty) return;
    dirty = false;
    const dpr = canvas.width / cw;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#ebe4d8";
    g.fillRect(0, 0, cw, ch);
    if (!pic) return;
    const pw = pic.w * view.z, ph = pic.h * view.z;
    g.save();
    g.shadowColor = "rgba(70, 50, 30, .18)";
    g.shadowBlur = 24;
    g.shadowOffsetY = 6;
    g.fillStyle = "#ffffff";
    g.fillRect(view.ox, view.oy, pw, ph);
    g.restore();
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.drawImage(painter.layer, view.ox, view.oy, pw, ph);
    g.globalCompositeOperation = "multiply";
    g.drawImage(pic.artImg, view.ox, view.oy, pw, ph);
    g.globalCompositeOperation = "source-over";

    // Everyone else's brush, with their name
    const now = serverNow();
    g.font = "600 12px Nunito, system-ui, sans-serif";
    g.textBaseline = "middle";
    for (const [id, cur] of Object.entries(cursors)) {
      if (id === me.id || !cur || now - (Number(cur.at) || 0) > 8000) continue;
      const x = view.ox + Number(cur.x) * view.z, y = view.oy + Number(cur.y) * view.z;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      g.beginPath();
      g.arc(x, y, 7, 0, Math.PI * 2);
      g.fillStyle = safeColour(cur.c);
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = "#ffffff";
      g.stroke();
      g.lineWidth = 1;
      g.strokeStyle = "rgba(60,50,40,.5)";
      g.stroke();
      const name = cleanName(cur.n), tw = g.measureText(name).width;
      g.fillStyle = "rgba(60, 52, 44, .82)";
      g.beginPath();
      if (g.roundRect) g.roundRect(x + 11, y - 10, tw + 14, 20, 10); else g.rect(x + 11, y - 10, tw + 14, 20);
      g.fill();
      g.fillStyle = "#ffffff";
      g.fillText(name, x + 18, y + 0.5);
    }

    // My brush outline, so I can see exactly where I'll colour
    if (hover && tool !== "move") {
      g.beginPath();
      g.arc(hover.x, hover.y, Math.max(1.5, brush / 2), 0, Math.PI * 2);
      g.lineWidth = 1.5;
      g.strokeStyle = "rgba(255,255,255,.95)";
      g.stroke();
      g.lineWidth = 1;
      g.strokeStyle = "rgba(40,30,20,.8)";
      g.stroke();
    }
  }

  // For checking and debugging: how much has been coloured, and a fingerprint of the colours
  const debug = {
    view: () => ({ ...view, cw, ch }),
    segments: () => segments.length,
    painted() {
      if (!painter) return { count: 0, hash: "" };
      const d = painter.layer.getContext("2d").getImageData(0, 0, painter.layer.width, painter.layer.height).data;
      let count = 0, h = 2166136261;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 0) count++;
        h = Math.imul(h ^ d[i] ^ (d[i + 1] << 8) ^ (d[i + 2] << 16) ^ (d[i + 3] << 24), 16777619);
      }
      return { count, hash: (h >>> 0).toString(16) };
    }
  };
  window.__ct = debug;

  let raf = requestAnimationFrame(function loop() {
    render();
    raf = requestAnimationFrame(loop);
  });
  // Cursors fade out after a few seconds without needing new data
  const fadeTimer = setInterval(() => { dirty = true; }, 1000);

  return {
    stop() {
      endStroke();
      stopped = true;
      resizer.disconnect();
      cancelAnimationFrame(raf);
      clearInterval(fadeTimer);
      unsubs.forEach(unsub => unsub());
      removeEventListener("keydown", onKey);
      removeEventListener("keyup", onKeyUp);
      if (myCursorRef) {
        onDisconnect(myCursorRef).cancel().catch(() => {});
        remove(myCursorRef).catch(() => {});
      }
      mount.replaceChildren();
      if (window.__ct === debug) delete window.__ct;
    }
  };
}
