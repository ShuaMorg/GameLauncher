// Notefall's songs. All of them are old enough to be free for anyone to use; the second parts
// (bass lines and so on) are arranged for this game.
//
// How a part is written: notes separated by spaces, with "|" between bars.
//   E4      the note E in octave 4, one unit long (a unit is a beat unless the song says otherwise)
//   F#4/2   F sharp, two units long          Bb3/.5   B flat, half a unit long
//   R/2     a rest, two units long
// Every bar must add up to the song's `bar` length (the checker in the tests makes sure).

const twinkleTune = "C4 C4 G4 G4 | A4 A4 G4/2 | F4 F4 E4 E4 | D4 D4 C4/2";
const twinkleBass = "C3/2 E3/2 | F3/2 C3/2 | F3/2 C3/2 | G2/2 C3/2";

const jacques = oct => {
  const n = (l, o = 0) => l + (oct + o); // the same tune in any octave
  return [
    `${n("C")} ${n("D")} ${n("E")} ${n("C")} | ${n("C")} ${n("D")} ${n("E")} ${n("C")}`,
    `${n("E")} ${n("F")} ${n("G")}/2 | ${n("E")} ${n("F")} ${n("G")}/2`,
    `${n("G")}/.5 ${n("A")}/.5 ${n("G")}/.5 ${n("F")}/.5 ${n("E")} ${n("C")} | ${n("G")}/.5 ${n("A")}/.5 ${n("G")}/.5 ${n("F")}/.5 ${n("E")} ${n("C")}`,
    `${n("C")} ${n("G", -1)} ${n("C")}/2 | ${n("C")} ${n("G", -1)} ${n("C")}/2`
  ].join(" | ");
};

const jingleChorus = [
  "E5 E5 E5/2 | E5 E5 E5/2 | E5 G5 C5/1.5 D5/.5 | E5/4",
  "F5 F5 F5/1.5 F5/.5 | F5 E5 E5 E5/.5 E5/.5 | E5 D5 D5 E5 | D5/2 G5/2",
  "E5 E5 E5/2 | E5 E5 E5/2 | E5 G5 C5/1.5 D5/.5 | E5/4",
  "F5 F5 F5/1.5 F5/.5 | F5 E5 E5 E5/.5 E5/.5 | G5 G5 F5 D5 | C5/4"
].join(" | ");

const canonSlow = "D3/2 A2/2 | B2/2 F#2/2 | G2/2 D2/2 | G2/2 A2/2";
const canonQuick = "D3 D3 A2 A2 | B2 B2 F#2 F#2 | G2 G2 D2 D2 | G2 G2 A2 A2";
const canonTop = "F#5/2 E5/2 | D5/2 C#5/2 | B4/2 A4/2 | B4/2 C#5/2";

const eliseRight = "E5 D#5 E5 B4 D5 C5 | A4 R/2 C4 E4 A4 | B4 R/2 E4 G#4 B4 | C5 R/2 E4 E5 D#5 | E5 D#5 E5 B4 D5 C5 | A4 R/2 C4 E4 A4 | B4 R/2 E4 C5 B4";
const eliseLeft = "R/6 | A2 E3 A3 R/3 | E2 E3 G#3 R/3 | A2 E3 A3 R/3 | R/6 | A2 E3 A3 R/3 | E2 E3 G#3 R/3";

export const SONGS = [
  {
    id: "twinkle", title: "Twinkle Twinkle Little Star", by: "Traditional", bpm: 92, bar: 4, beat: 1, count: 4,
    parts: [
      { label: "Melody", inst: "bell", notes: [twinkleTune, "G4 G4 F4 F4 | E4 E4 D4/2 | G4 G4 F4 F4 | E4 E4 D4/2", twinkleTune].join(" | ") },
      { label: "Bass", inst: "bass", notes: [twinkleBass, "C3/2 G2/2 | C3/2 G2/2 | C3/2 G2/2 | C3/2 G2/2", twinkleBass].join(" | ") }
    ]
  },
  {
    id: "jacques", title: "Frère Jacques", by: "Traditional round", bpm: 100, bar: 4, beat: 1, count: 4,
    parts: [
      { label: "First voice", inst: "keys", notes: `${jacques(4)} | ${jacques(4)} | R/4 | R/4` },
      { label: "Second voice", inst: "pluck", notes: `R/4 | R/4 | ${jacques(3)} | ${jacques(3)}` }
    ]
  },
  {
    id: "ode", title: "Ode to Joy", by: "Beethoven, 1824", bpm: 112, bar: 4, beat: 1, count: 4,
    parts: [
      {
        label: "Melody", inst: "keys", notes: [
          "E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | E4/1.5 D4/.5 D4/2",
          "E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4/1.5 C4/.5 C4/2",
          "D4 D4 E4 C4 | D4 E4/.5 F4/.5 E4 C4 | D4 E4/.5 F4/.5 E4 D4 | C4 D4 G3/2",
          "E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4/1.5 C4/.5 C4/2"
        ].join(" | ")
      },
      {
        label: "Bass", inst: "bass", notes: [
          "C3/2 G2/2 | G2/2 B2/2 | C3/2 G2/2 | G2/4",
          "C3/2 G2/2 | G2/2 B2/2 | C3/2 G2/2 | G2/2 C3/2",
          "G2/2 C3/2 | G2/2 C3/2 | G2/2 B2/2 | C3 B2 G2/2",
          "C3/2 G2/2 | G2/2 B2/2 | C3/2 G2/2 | G2/2 C3/2"
        ].join(" | ")
      }
    ]
  },
  {
    id: "silent", title: "Silent Night", by: "Gruber, 1818", bpm: 84, bar: 3, beat: 1, count: 3,
    parts: [
      {
        label: "Melody", inst: "flute", notes: [
          "G4/1.5 A4/.5 G4 | E4/3 | G4/1.5 A4/.5 G4 | E4/3",
          "D5/2 D5 | B4/3 | C5/2 C5 | G4/3",
          "A4/2 A4 | C5/1.5 B4/.5 A4 | G4/1.5 A4/.5 G4 | E4/3",
          "A4/2 A4 | C5/1.5 B4/.5 A4 | G4/1.5 A4/.5 G4 | E4/3",
          "D5/2 D5 | F5/1.5 D5/.5 B4 | C5/3 | E5/3",
          "C5 G4 E4 | G4/1.5 F4/.5 D4 | C4/3 | R/3"
        ].join(" | ")
      },
      {
        label: "Bass", inst: "bass", notes: [
          "C3/2 G2 | C3/2 G2 | C3/2 G2 | C3/2 G2",
          "G2/2 D3 | G2/2 D3 | C3/2 G2 | C3/2 G2",
          "F2/2 C3 | F2/2 C3 | C3/2 G2 | C3/2 G2",
          "F2/2 C3 | F2/2 C3 | C3/2 G2 | C3/2 G2",
          "G2/2 D3 | G2/2 B2 | C3/2 G2 | C3/2 E3",
          "C3/2 G2 | G2/2 B2 | C3/3 | R/3"
        ].join(" | ")
      }
    ]
  },
  {
    id: "jingle", title: "Jingle Bells", by: "Pierpont, 1857", bpm: 120, bar: 4, beat: 1, count: 4,
    parts: [
      { label: "Melody", inst: "bell", notes: `${jingleChorus} | ${jingleChorus}` },
      {
        label: "Bass", inst: "bass", notes: [
          "C3/2 G2/2 | C3/2 G2/2 | C3/2 G2/2 | C3/2 G2/2 | F2/2 C3/2 | C3/2 G2/2 | D3/2 A2/2 | G2/2 D3/2",
          "C3/2 G2/2 | C3/2 G2/2 | C3/2 G2/2 | C3/2 G2/2 | F2/2 C3/2 | C3/2 G2/2 | G2/2 D3/2 | C3/2 G2/2",
          "C3 G2 C3 G2 | C3 G2 C3 G2 | C3 G2 C3 G2 | C3 G2 C3 E3 | F2 C3 F2 C3 | C3 G2 C3 G2 | D3 A2 D3 A2 | G2 D3 G2 B2",
          "C3 G2 C3 G2 | C3 G2 C3 G2 | C3 G2 C3 G2 | C3 G2 C3 E3 | F2 C3 F2 C3 | C3 G2 C3 G2 | G2 D3 G2 B2 | C3/4"
        ].join(" | ")
      }
    ]
  },
  {
    id: "canon", title: "Canon in D", by: "Pachelbel", bpm: 76, bar: 4, beat: 1, count: 4,
    parts: [
      {
        label: "Melody", inst: "strings", notes: [
          "R/4 | R/4 | R/4 | R/4",
          canonTop,
          "D5/2 C#5/2 | B4/2 A4/2 | G4/2 F#4/2 | G4/2 E4/2",
          "D4 F#4 A4 G4 | F#4 D4 F#4 E4 | D4 B3 D4 A4 | G4 B4 A4 G4",
          "F#4 D4 E4 C#5 | D5 F#5 A5 A4 | B4 G4 A4 F#4 | D4 D5 D5/1.5 C#5/.5",
          canonTop,
          "D5/4"
        ].join(" | ")
      },
      { label: "Ground bass", inst: "cello", notes: [canonSlow, canonSlow, canonSlow, canonQuick, canonQuick, canonSlow, "D2/4"].join(" | ") }
    ]
  },
  {
    // Written in sixteenth notes: bpm is sixteenths per minute, and a bar of 3/8 is six of them
    id: "elise", title: "Für Elise", by: "Beethoven, 1810", bpm: 280, bar: 6, beat: 2, count: 3,
    parts: [
      { label: "Right hand", inst: "piano", notes: `R/4 E5 D#5 | ${eliseRight} | A4 R/3 E5 D#5 | ${eliseRight} | A4 R/3 E5 D#5 | ${eliseRight} | A4/6` },
      { label: "Left hand", inst: "piano", notes: `R/6 | ${eliseLeft} | A2 E3 A3 R/3 | ${eliseLeft} | A2 E3 A3 R/3 | ${eliseLeft} | A2 E3 A3 R/3` }
    ]
  }
];

export const LANES = 4;
const SEMITONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function midiOf(name) {
  const m = /^([A-G])([#b]?)(\d)$/.exec(name);
  if (!m) throw new Error("Bad note " + name);
  return 12 * (+m[3] + 1) + SEMITONE[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
}
export const freqOf = midi => 440 * Math.pow(2, (midi - 69) / 12);

// Read a part: [{ name, midi, at, len }] in units, plus each bar's length (for checking)
export function parsePart(text) {
  const notes = [], bars = [];
  let pos = 0, barStart = 0;
  for (const token of text.trim().split(/\s+/)) {
    if (token === "|") { bars.push(pos - barStart); barStart = pos; continue; }
    const [name, d] = token.split("/");
    const len = d === undefined ? 1 : parseFloat(d);
    if (!(len > 0)) throw new Error("Bad length " + token);
    if (name !== "R") notes.push({ name, midi: midiOf(name), at: pos, len });
    pos += len;
  }
  bars.push(pos - barStart);
  return { notes, bars, length: pos };
}

// Lanes follow the tune: higher notes to the right. When two different notes in a row would share
// a lane, the second one steps a lane in the direction the tune moves.
export function laneNotes(notes) {
  const pitches = [...new Set(notes.map(n => n.midi))].sort((a, b) => a - b);
  // Few different notes: spread them across all the lanes. Many: share the lanes out in order.
  const laneFor = i => (pitches.length <= LANES
    ? (pitches.length === 1 ? 1 : Math.round((i * (LANES - 1)) / (pitches.length - 1)))
    : Math.min(LANES - 1, Math.floor((i * LANES) / pitches.length)));
  const base = new Map(pitches.map((p, i) => [p, laneFor(i)]));
  let prev = null;
  return notes.map(n => {
    let lane = base.get(n.midi);
    if (prev && prev.midi !== n.midi && prev.lane === lane) {
      const step = n.midi > prev.midi ? 1 : -1;
      if (lane + step >= 0 && lane + step < LANES) lane += step;
    }
    prev = { midi: n.midi, lane };
    return { ...n, lane };
  });
}

// Everything the game needs to play a song: each part's notes in seconds, with lanes
export function compile(song, slow = false) {
  const spu = 60 / (song.bpm * (slow ? 0.8 : 1)); // seconds per unit
  const parts = song.parts.map(p => {
    const { notes } = parsePart(p.notes);
    return {
      label: p.label, inst: p.inst,
      notes: laneNotes(notes).map((n, i) => ({ i, t: n.at * spu, len: n.len * spu, lane: n.lane, midi: n.midi, freq: freqOf(n.midi), name: n.name.replace(/\d/, "") }))
    };
  });
  const end = Math.max(...parts.map(p => p.notes.reduce((m, n) => Math.max(m, n.t + n.len), 0)));
  return { song, slow, spu, parts, end, beat: song.beat * spu, count: song.count };
}

// How hard a part feels, from how many notes a second it asks for
export function difficulty(song, part) {
  const c = compile(song), n = c.parts[part].notes;
  const span = n.length > 1 ? n[n.length - 1].t - n[0].t : 1;
  const rate = n.length / Math.max(1, span);
  return rate < 1.6 ? "Easy" : rate < 2.5 ? "Medium" : "Hard";
}

export const songById = id => SONGS.find(s => s.id === id) || SONGS[0];
