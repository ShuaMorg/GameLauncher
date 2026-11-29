// Small helpers shared by the lobby and the games.

const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

export function randomId(length = 12, chars = ID_CHARS) {
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), b => chars[b % chars.length]).join("");
}

// Colours come from other players, so only accept a plain #rrggbb value
export const safeColour = c => (typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c : "#f2f2f2");

// Numbers from other players: fall back to a default if it isn't a real number
export const num = (v, fallback = 0) => (Number.isFinite(+v) ? +v : fallback);

// Names from other players: always plain text, max 16 characters
export const cleanName = n => String(n || "Player").replace(/\s+/g, " ").trim().slice(0, 16) || "Player";

// Draw pixel art ("#" = a pixel) as an SVG. Only used with the game's own built-in art.
export function spriteSVG(rows, colour) {
  let rects = "";
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === "#") rects += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
  }));
  return `<svg viewBox="0 0 ${rows[0].length} ${rows.length}" fill="${safeColour(colour)}" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}
