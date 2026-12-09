// Home Life: saving the household to the room, and reading it back.
// What's saved is described at the top of index.js. Everything read back comes from other players'
// devices, so it's all checked, with sensible values for anything missing or broken.
import { num } from "../../util.js";
import * as S from "./sim.js";
import { NODES, SPOTS } from "./house.js";

export const R1 = v => Math.round(v * 10) / 10;
export const list = v => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []);
const isPoint = q => Array.isArray(q) && Number.isFinite(+q[0]) && Number.isFinite(+q[1]);
const text = (v, max = 40) => (typeof v === "string" ? v.slice(0, max) : "");

export function encodeSim(s) {
  const w = s.walk, a = s.act;
  return {
    p: [R1(s.p[0]), R1(s.p[1])],
    at: s.at || null,
    spot: s.spot || null,
    face: s.face < 0 ? -1 : 1,
    idle: Math.round(s.idle || 0),
    by: s.by || null,
    walk: w ? { pts: w.pts.map(q => [R1(q[0]), R1(q[1]), q[2] ? 1 : 0]), t0: Math.round(w.t0), v: R1(w.v), pa: w.pausedAt ? Math.round(w.pausedAt) : null } : null,
    act: a ? { k: a.k, tg: a.tg || null, spot: a.spot || null, phase: a.phase, st: R1(a.st), mins: R1(a.mins || 0), auto: a.auto || null, by: a.by || null, listen: a.listen || null } : null,
    q: s.queue.length ? s.queue.map(j => ({ k: j.k, tg: j.tg || null, by: j.by || null, auto: j.auto || null, since: j.since === undefined ? null : R1(j.since) })) : null
  };
}
export const encodeNeeds = s => Object.fromEntries(Object.entries(s.needs).map(([k, v]) => [k, Math.round(v)]));

export function encodeState(st) {
  return {
    clock: { c: R1(st.clock), at: 0, r: 0 },
    speed: st.speed, meals: st.meals, bowl: st.bowl, mattAt: st.mattAt || 0, tap: st.tap ? 1 : 0, water: Math.round((st.water || 0) * 100) / 100, day: S.dayOf(st.clock),
    log: st.log.length ? st.log : null,
    sims: Object.fromEntries(S.present(st).map(id => [id, encodeSim(st.sims[id])])),
    needs: Object.fromEntries(S.present(st).map(id => [id, encodeNeeds(st.sims[id])]))
  };
}

// The game clock right now: carried on from the last save, unless nobody has saved for a while
// (then nothing is running the house, and the clock stands still)
export function clockAt(c, now) {
  const at = num(c?.at), r = num(c?.r), since = now - at;
  return num(c?.c, 8 * 60) + (at && r > 0 && since >= 0 && since < 5000 ? (since / 1000) * r : 0);
}

// Everything comes from other players' devices, so check it all and fall back to sensible values
export function decodeState(v, now) {
  const st = S.newHousehold();
  v = v && typeof v === "object" ? v : {};
  st.clock = clockAt(v.clock, now);
  st.speed = [0, 1, 2].includes(v.speed) ? v.speed : 1;
  st.meals = Math.max(0, Math.min(3, num(v.meals) | 0));
  st.bowl = Math.max(0, Math.min(3, num(v.bowl) | 0));
  st.mattAt = Math.max(0, num(v.mattAt));
  st.tap = !!v.tap;
  st.water = Math.max(0, Math.min(1, num(v.water)));
  st.log = list(v.log).filter(e => e && typeof e.m === "string").slice(-6).map(e => ({ t: num(e.t), m: text(e.m, 80) }));
  const sims = v.sims || {}, needs = v.needs || {};
  // A visitor is in the house if they were saved as being here
  for (const id of S.GUESTS) if (sims[id] && typeof sims[id] === "object") st.sims[id] = S.newVisitor(st, id);
  for (const id of S.present(st)) {
    const s = st.sims[id], d = sims[id];
    if (d && typeof d === "object") {
      const p = list(d.p);
      if (isPoint(p)) s.p = [+p[0], +p[1]];
      s.at = S.own(NODES, d.at) ? d.at : null;
      s.spot = S.own(SPOTS, d.spot) ? d.spot : null;
      s.face = d.face < 0 ? -1 : 1;
      s.idle = num(d.idle);
      s.by = text(d.by, 16);
      const w = d.walk, pts = list(w?.pts).map(list).filter(isPoint).map(q => [+q[0], +q[1], q[2] ? 1 : 0]);
      s.walk = pts.length >= 2 && num(w.v) > 0 ? { pts, t0: num(w.t0), v: num(w.v) } : null;
      if (s.walk && num(w.pa)) s.walk.pausedAt = num(w.pa);
      const a = d.act;
      s.act = a && S.knownAction(a.k) ? {
        k: a.k, tg: S.own(S.CAST, a.tg) ? a.tg : null, spot: S.own(SPOTS, a.spot) ? a.spot : null,
        phase: ["walk", "do", "wait"].includes(a.phase) ? a.phase : "do",
        st: num(a.st), mins: num(a.mins), auto: !!a.auto, by: text(a.by, 16), listen: !!a.listen
      } : null;
      if (s.act && S.own(S.ACTIONS, s.act.k) && S.ACTIONS[s.act.k].social && !s.act.tg) s.act = null;
      s.queue = list(d.q).filter(j => j && S.own(S.ACTIONS, j.k)).slice(0, 6)
        .map(j => ({ k: j.k, tg: S.own(S.CAST, j.tg) ? j.tg : null, by: text(j.by, 16), auto: !!j.auto, ...(Number.isFinite(j.since) ? { since: j.since } : {}) }));
    }
    const n = needs[id];
    if (n && typeof n === "object") for (const k of Object.keys(s.needs)) if (Number.isFinite(+n[k])) s.needs[k] = Math.max(0, Math.min(100, +n[k]));
  }
  return st;
}
