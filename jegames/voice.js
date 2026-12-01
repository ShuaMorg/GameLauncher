// Voice chat: an open call for everyone in a room who joins it.
//
// Each device connects straight to every other device in the call (WebRTC), so the sound itself
// never goes through Firebase. Firebase only carries the short setup messages that let two
// devices find each other. In each pair, the device with the lower id makes the first move.
//
// Database layout, under rooms/<CODE>:
//   voice/<id>           { n: name, c: colour, m: muted, t: joined }  removed if you close the tab
//   voicesig/<id>/<key>  { f: from, k: "offer" | "answer" | "ice", g: connection number, d: data }
//                        setup messages waiting for <id>, which reads and deletes them
import { child, push, set, update, remove, onValue, onChildAdded, onDisconnect, serverTimestamp } from "./firebase.js";

// Public servers that tell a device its own address on the internet. Some networks still block
// direct calls; those would need a relay (TURN) server added here.
const ICE_SERVERS = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
const TALK_LEVEL = 0.025; // how loud counts as talking
const TALK_HOLD = 350;    // keep the talking light on briefly between words (ms)

export function createVoice({ me, onChange }) {
  let s = null;          // the current call: { roomRef, stream, peers, people, unsubs, ctx, meters, timer }
  let joining = false;
  let error = "";
  const changed = () => onChange?.();

  /* ---------- Joining and leaving ---------- */

  async function join(roomRef) {
    if (s || joining) return;
    error = "";
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      error = "This browser can't do voice chat.";
      return changed();
    }
    joining = true;
    changed();
    // Set up sound now, while the tap that started this still counts as permission to play sound
    let ctx = null;
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); ctx.resume?.().catch(() => {}); } catch { ctx = null; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    } catch (err) {
      ctx?.close?.().catch(() => {});
      joining = false;
      error = err?.name === "NotAllowedError" || err?.name === "SecurityError"
        ? "Your microphone is blocked. Allow it for this site in your browser settings, then try again."
        : err?.name === "NotFoundError" ? "No microphone found on this device." : "Couldn't start your microphone.";
      return changed();
    }
    joining = false;
    s = { roomRef, stream, peers: new Map(), people: {}, unsubs: [], ctx, meters: new Map(), talking: new Set(), muted: false, gen: 0 };
    meter("me", stream);

    const mine = child(roomRef, "voice/" + me.id), inbox = child(roomRef, "voicesig/" + me.id);
    // Start with an empty inbox, listen to it, and only then tell everyone you're here
    await remove(inbox).catch(() => {});
    onDisconnect(inbox).remove();
    s.unsubs.push(onChildAdded(inbox, snap => {
      const msg = snap.val(); // read it before deleting it
      remove(child(inbox, snap.key)).catch(() => {});
      if (s && msg && typeof msg === "object") onSignal(msg);
    }));
    await onDisconnect(mine).remove();
    await set(mine, { n: me.name, c: me.colour, m: false, t: serverTimestamp() });
    s.unsubs.push(onValue(child(roomRef, "voice"), snap => readPeople(snap.val() || {})));
    s.timer = setInterval(listen, 120);
    changed();
  }

  async function leave() {
    const call = s;
    if (!call) return;
    s = null;
    clearInterval(call.timer);
    call.unsubs.forEach(unsub => unsub());
    for (const peer of call.peers.values()) closePeer(peer);
    call.stream.getTracks().forEach(t => t.stop());
    call.ctx?.close?.().catch(() => {});
    const mine = child(call.roomRef, "voice/" + me.id), inbox = child(call.roomRef, "voicesig/" + me.id);
    onDisconnect(mine).cancel().catch(() => {});
    onDisconnect(inbox).cancel().catch(() => {});
    remove(mine).catch(() => {});
    remove(inbox).catch(() => {});
    changed();
  }

  function setMuted(muted) {
    if (!s) return;
    s.muted = muted;
    s.stream.getAudioTracks().forEach(t => { t.enabled = !muted; });
    update(child(s.roomRef, "voice/" + me.id), { m: muted }).catch(() => {});
    changed();
  }

  /* ---------- Who's in the call ---------- */

  function readPeople(all) {
    if (!s) return;
    const people = {};
    for (const [id, p] of Object.entries(all)) {
      if (p && typeof p === "object") people[id] = { name: String(p.n || "Player").slice(0, 16), colour: String(p.c || ""), muted: !!p.m };
    }
    s.people = people;
    // Connect to anyone new (if it's my move), and hang up on anyone who's gone
    for (const id of Object.keys(people)) if (id !== me.id && me.id < id && !s.peers.has(id)) call(id);
    for (const [id, peer] of [...s.peers]) if (!people[id]) { closePeer(peer); s.peers.delete(id); }
    changed();
  }

  /* ---------- Connections ---------- */

  function makePeer(id, gen) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const peer = { id, gen, pc, queue: Promise.resolve(), pendingIce: [], audio: null, state: "connecting", retry: null };
    for (const track of s.stream.getTracks()) pc.addTrack(track, s.stream);
    pc.onicecandidate = e => { if (e.candidate) send(id, "ice", gen, e.candidate.toJSON()); };
    pc.ontrack = e => hear(peer, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      if (!s || s.peers.get(id) !== peer) return;
      peer.state = pc.connectionState;
      // If a connection fails, the one who made the first move tries again
      if (peer.state === "failed" && me.id < id && !peer.retry) peer.retry = setTimeout(() => { if (s?.peers.get(id) === peer && s.people[id]) call(id); }, 3000);
      changed();
    };
    return peer;
  }

  // My move: start a connection and send the offer
  function call(id) {
    const old = s.peers.get(id);
    if (old) closePeer(old);
    const peer = makePeer(id, ++s.gen);
    s.peers.set(id, peer);
    peer.queue = peer.queue.then(async () => {
      const offer = await peer.pc.createOffer();
      await peer.pc.setLocalDescription(offer);
      send(id, "offer", peer.gen, { type: offer.type, sdp: offer.sdp });
    }).catch(err => console.warn("Voice offer failed", err));
  }

  function onSignal(msg) {
    const from = String(msg.f || ""), gen = msg.g | 0;
    if (!from || from === me.id) return;
    let peer = s.peers.get(from);
    if (msg.k === "offer") {
      // Their move: answer with a fresh connection (replacing any old one)
      if (peer) closePeer(peer);
      peer = makePeer(from, gen);
      s.peers.set(from, peer);
      peer.queue = peer.queue.then(async () => {
        await peer.pc.setRemoteDescription(msg.d);
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        send(from, "answer", gen, { type: answer.type, sdp: answer.sdp });
        await flushIce(peer);
      }).catch(err => console.warn("Voice answer failed", err));
      changed();
      return;
    }
    if (!peer || peer.gen !== gen) return; // a message about an older connection
    if (msg.k === "answer") {
      peer.queue = peer.queue.then(async () => {
        if (peer.pc.signalingState !== "have-local-offer") return;
        await peer.pc.setRemoteDescription(msg.d);
        await flushIce(peer);
      }).catch(err => console.warn("Voice answer failed", err));
    } else if (msg.k === "ice") {
      peer.pendingIce.push(msg.d);
      peer.queue = peer.queue.then(() => flushIce(peer)).catch(err => console.warn("Voice ICE failed", err));
    }
  }

  async function flushIce(peer) {
    if (!peer.pc.remoteDescription) return;
    while (peer.pendingIce.length) await peer.pc.addIceCandidate(peer.pendingIce.shift()).catch(() => {});
  }

  function send(to, k, g, d) {
    if (s) push(child(s.roomRef, "voicesig/" + to), { f: me.id, k, g, d });
  }

  function closePeer(peer) {
    clearTimeout(peer.retry);
    try { peer.pc.close(); } catch { /* already closed */ }
    if (peer.audio) { peer.audio.srcObject = null; peer.audio.remove(); }
    s?.meters.delete(peer.id);
    s?.talking.delete(peer.id);
  }

  /* ---------- Hearing people, and showing who's talking ---------- */

  function hear(peer, stream) {
    if (!peer.audio) {
      const audio = document.createElement("audio");
      audio.autoplay = true;
      audio.playsInline = true;
      audio.hidden = true;
      document.body.append(audio);
      peer.audio = audio;
    }
    peer.audio.srcObject = stream;
    peer.audio.play().catch(() => { peer.blocked = true; changed(); });
    meter(peer.id, stream);
  }

  // Some browsers won't play sound until you tap something: this is for a "Tap to hear" button
  function unblock() {
    if (!s) return;
    s.ctx?.resume?.();
    for (const peer of s.peers.values()) if (peer.audio) peer.audio.play().then(() => { peer.blocked = false; changed(); }).catch(() => {});
  }

  function meter(id, stream) {
    if (!s?.ctx) return;
    try {
      const analyser = s.ctx.createAnalyser();
      analyser.fftSize = 512;
      s.ctx.createMediaStreamSource(stream).connect(analyser);
      s.meters.set(id, { analyser, data: new Float32Array(analyser.fftSize), lastLoud: 0 });
    } catch { /* no level meter, but the call still works */ }
  }

  function listen() {
    if (!s) return;
    const now = performance.now();
    let flipped = false;
    for (const [id, m] of s.meters) {
      m.analyser.getFloatTimeDomainData(m.data);
      let sum = 0;
      for (const v of m.data) sum += v * v;
      if (Math.sqrt(sum / m.data.length) > TALK_LEVEL) m.lastLoud = now;
      const muted = id === "me" ? s.muted : s.people[id]?.muted;
      const talking = !muted && now - m.lastLoud < TALK_HOLD;
      if (talking !== s.talking.has(id)) { flipped = true; talking ? s.talking.add(id) : s.talking.delete(id); }
    }
    if (flipped) changed();
  }

  /* ---------- What the screen needs to know ---------- */

  function state() {
    if (!s) return { inCall: false, joining, error, people: {} };
    const people = {};
    for (const [id, p] of Object.entries(s.people)) {
      const peer = s.peers.get(id);
      people[id] = { ...p, me: id === me.id, talking: s.talking.has(id === me.id ? "me" : id), link: id === me.id ? "me" : peer ? peer.state : "waiting" };
    }
    return { inCall: true, joining: false, error, muted: s.muted, people, blocked: [...s.peers.values()].some(p => p.blocked) };
  }

  // For automated tests
  const debug = () => s && {
    peers: [...s.peers.values()].map(p => ({ id: p.id, state: p.pc.connectionState, ice: p.pc.iceConnectionState, tracks: p.pc.getReceivers().filter(r => r.track && r.track.readyState === "live").length, playing: !!p.audio && !p.audio.paused })),
    talking: [...s.talking]
  };

  return { join, leave, setMuted, unblock, state, debug, get inCall() { return !!s; } };
}
