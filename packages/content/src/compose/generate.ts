import { type Genre, type Instrument, type Mood, type SongSpec, hashText, mulberry32 } from './describe';

/**
 * The composer: turns a song specification into an arrangement. It writes a chord progression for each
 * section (from the mood and style), a bass line, comping in the style (strums, pulses, stabs, arpeggios),
 * pads, an arpeggio for electronic styles, a melody built from repeated, varied phrases that land on chord
 * tones, and a drummer part whose energy follows the sections. Everything is seeded by the description, so
 * the same words make the same song, and "Try Another" (a new variation) makes a different one.
 */

export const PPQ = 960;
export type PartRole = 'chords' | 'bass' | 'melody' | 'pad' | 'arp' | 'counter';
export interface ComposedNote {
  tick: number;
  length: number;
  pitch: number;
  velocity: number;
}
export interface ComposedTrack {
  role: PartRole;
  name: string;
  patchId: string;
  notes: ComposedNote[];
}
export interface ComposedSection {
  name: string;
  /** First bar (0-based) and length in bars. */
  start: number;
  bars: number;
  /** 0 (quiet) to 1 (full). */
  energy: number;
}
export interface Arrangement {
  spec: SongSpec;
  title: string;
  tempo: number;
  key: SongSpec['key'];
  timeSignature: SongSpec['timeSignature'];
  sections: ComposedSection[];
  chords: { tick: number; length: number; root: number; tones: number[]; symbol: string }[];
  tracks: ComposedTrack[];
  drums: { drummerId: string; presetIndex: number; sections: { complexity: number; loudness: number; fill: number }[] } | null;
}

// ---------------------------------------------------------------------------------------------------- harmony

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii'];
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

interface Chord {
  root: number;
  tones: number[];
  symbol: string;
}

/** A roman numeral in a key: "I", "vi", "bVII", "V7", "ii7", "Imaj7", "vii°". Uppercase is major. */
export function romanChord(numeral: string, key: SongSpec['key']): Chord {
  const m = /^(b?)([ivIV]+)(°?)(maj7|7)?$/.exec(numeral);
  if (!m) throw new Error(`Bad numeral ${numeral}`);
  const degree = ROMAN.indexOf(m[2]!.toLowerCase());
  const scale = key.mode === 'major' ? MAJOR : MINOR;
  const root = (key.root + scale[degree]! - (m[1] ? 1 : 0) + 12) % 12;
  const upper = m[2] === m[2]!.toUpperCase();
  const dim = m[3] === '°';
  const intervals = dim ? [0, 3, 6] : upper ? [0, 4, 7] : [0, 3, 7];
  if (m[4] === '7') intervals.push(dim ? 9 : upper ? 10 : 10);
  if (m[4] === 'maj7') intervals.push(11);
  const quality = dim ? 'dim' : upper ? '' : 'm';
  const seventh = m[4] === 'maj7' ? 'maj7' : m[4] === '7' ? '7' : '';
  return { root, tones: intervals.map((i) => (root + i) % 12), symbol: `${NAMES[root]}${quality === 'm' && seventh === '7' ? 'm7' : quality + seventh}` };
}

const PROGRESSIONS: Record<'major' | 'minor', Partial<Record<Mood, string[][]>>> = {
  major: {
    happy: [['I', 'V', 'vi', 'IV'], ['I', 'IV', 'vi', 'V'], ['I', 'vi', 'IV', 'V'], ['IV', 'I', 'V', 'vi']],
    energetic: [['I', 'V', 'vi', 'IV'], ['I', 'bVII', 'IV', 'I'], ['vi', 'IV', 'I', 'V']],
    chill: [['Imaj7', 'vi7', 'ii7', 'V7'], ['IVmaj7', 'iii7', 'vi7', 'Imaj7'], ['ii7', 'V7', 'Imaj7', 'Imaj7']],
    romantic: [['I', 'vi', 'IV', 'V'], ['I', 'iii', 'vi', 'IV'], ['I', 'V', 'vi', 'iii', 'IV', 'I', 'IV', 'V']],
    epic: [['vi', 'IV', 'I', 'V'], ['I', 'V', 'vi', 'iii', 'IV', 'I', 'IV', 'V']],
    dreamy: [['Imaj7', 'IVmaj7', 'Imaj7', 'IVmaj7'], ['I', 'iii', 'vi', 'IV']],
    sad: [['vi', 'IV', 'I', 'V'], ['I', 'V', 'vi', 'IV']],
  },
  minor: {
    sad: [['i', 'VI', 'III', 'VII'], ['i', 'iv', 'VI', 'V'], ['i', 'VII', 'VI', 'VII']],
    dark: [['i', 'VI', 'iv', 'V'], ['i', 'ii°', 'V', 'i'], ['i', 'i', 'VI', 'V']],
    epic: [['i', 'VI', 'III', 'VII'], ['i', 'VII', 'VI', 'V']],
    mysterious: [['i', 'iv', 'i', 'V'], ['i', 'VI', 'ii°', 'V']],
    angry: [['i', 'VI', 'VII', 'i'], ['i', 'VII', 'VI', 'V']],
    chill: [['i7', 'iv7', 'VII7', 'IIImaj7'], ['i7', 'iv7', 'i7', 'iv7']],
    energetic: [['i', 'VI', 'III', 'VII'], ['i', 'iv', 'VII', 'III']],
    dreamy: [['i7', 'VImaj7', 'i7', 'VImaj7']],
    romantic: [['i', 'VI', 'III', 'VII']],
    happy: [['VI', 'VII', 'i', 'i'], ['i', 'VI', 'III', 'VII']],
  },
};

const GENRE_PROGRESSIONS: Partial<Record<Genre, { major: string[][]; minor: string[][] }>> = {
  blues: { major: [['I7', 'I7', 'I7', 'I7', 'IV7', 'IV7', 'I7', 'I7', 'V7', 'IV7', 'I7', 'V7']], minor: [['i7', 'i7', 'i7', 'i7', 'iv7', 'iv7', 'i7', 'i7', 'VI7', 'V7', 'i7', 'V7']] },
  jazz: { major: [['ii7', 'V7', 'Imaj7', 'vi7'], ['Imaj7', 'vi7', 'ii7', 'V7']], minor: [['iv7', 'VII7', 'IIImaj7', 'VImaj7'], ['i7', 'iv7', 'VII7', 'IIImaj7']] },
  reggae: { major: [['I', 'IV', 'I', 'V'], ['I', 'V', 'IV', 'IV']], minor: [['i', 'iv', 'i', 'VII']] },
  gospel: { major: [['I', 'IV', 'I', 'V'], ['IV', 'I', 'ii7', 'V7']], minor: [['i', 'iv', 'VII', 'III']] },
  techno: { major: [['vi', 'vi', 'IV', 'IV']], minor: [['i', 'i', 'VI', 'VI'], ['i', 'i', 'i', 'VII']] },
  trap: { major: [['vi', 'IV', 'vi', 'V']], minor: [['i', 'VI', 'i', 'VII'], ['i', 'i', 'VI', 'V']] },
  house: { major: [['vi7', 'IVmaj7', 'Imaj7', 'V'], ['ii7', 'V7', 'Imaj7', 'vi7']], minor: [['i7', 'VImaj7', 'III', 'VII']] },
  metal: { major: [['vi', 'IV', 'V', 'vi']], minor: [['i', 'VI', 'VII', 'i'], ['i', 'ii°', 'VI', 'VII']] },
  country: { major: [['I', 'IV', 'I', 'V'], ['I', 'I', 'IV', 'V']], minor: [['i', 'VII', 'VI', 'VII']] },
};

// ---------------------------------------------------------------------------------------------------- band

interface Band {
  chords: string;
  bass: string | null;
  melody: string;
  pad: string | null;
  arp: string | null;
  comp: Comp;
  bassStyle: BassStyle;
  drummer: string | null;
  presets: Partial<Record<Mood, number>>;
  swing: number;
  /** Melody busyness, -1 to 1. */
  busy: number;
}
type Comp = 'block' | 'pulse' | 'strum' | 'power' | 'arpeggio' | 'stabs' | 'skank' | 'jazz' | 'lofi' | 'sustain';
type BassStyle = 'pop' | 'rock' | 'walk' | 'funk' | 'reggae' | 'folk' | 'long' | 'house' | 'trap' | 'shuffle' | 'none';

const BANDS: Record<Genre, Band> = {
  pop: { chords: 'piano/bright-pop-grand', bass: 'bass/fingerstyle-electric-bass', melody: 'synthesizer/plucked/analog-pluck', pad: 'synthesizer/pad/warm-analog-pad', arp: null, comp: 'pulse', bassStyle: 'pop', drummer: 'mae', presets: { happy: 1, energetic: 1, sad: 2, chill: 2 }, swing: 0, busy: 0.1 },
  rock: { chords: 'guitar/crunch-electric', bass: 'bass/rock-bass', melody: 'guitar/lead-distortion-guitar', pad: 'organ/classic-rock-organ', arp: null, comp: 'power', bassStyle: 'rock', drummer: 'rowan', presets: { energetic: 1, epic: 3, sad: 2 }, swing: 0, busy: 0 },
  metal: { chords: 'guitar/hard-rock-guitar', bass: 'bass/rock-bass', melody: 'guitar/lead-distortion-guitar', pad: null, arp: null, comp: 'power', bassStyle: 'rock', drummer: 'thorsten', presets: {}, swing: 0, busy: 0.3 },
  punk: { chords: 'guitar/crunch-electric', bass: 'bass/picked-electric-bass', melody: 'guitar/lead-distortion-guitar', pad: null, arp: null, comp: 'power', bassStyle: 'rock', drummer: 'cass', presets: {}, swing: 0, busy: 0.2 },
  indie: { chords: 'guitar/chorus-clean-electric', bass: 'bass/picked-electric-bass', melody: 'synthesizer/lead/dream-lead', pad: 'synthesizer/pad/tape-pad', arp: null, comp: 'strum', bassStyle: 'pop', drummer: 'abe', presets: {}, swing: 0, busy: 0 },
  hiphop: { chords: 'electric-piano/mellow-late-night', bass: 'synthesizer/bass/deep-round-bass', melody: 'synthesizer/bell/tine-bell', pad: 'synthesizer/pad/dark-pad', arp: null, comp: 'lofi', bassStyle: 'long', drummer: 'jada', presets: {}, swing: 0.25, busy: -0.2 },
  trap: { chords: 'synthesizer/pad/dark-pad', bass: 'synthesizer/bass/trap-glide-808', melody: 'synthesizer/bell/music-box-synth', pad: null, arp: null, comp: 'sustain', bassStyle: 'trap', drummer: 'tariq', presets: {}, swing: 0, busy: 0 },
  lofi: { chords: 'electric-piano/lo-fi-keys', bass: 'bass/sub-fingered-bass', melody: 'mallet/vibraphone', pad: 'synthesizer/pad/tape-pad', arp: null, comp: 'lofi', bassStyle: 'long', drummer: 'milo', presets: {}, swing: 0.35, busy: -0.3 },
  house: { chords: 'synthesizer/plucked/deep-house-pluck', bass: 'synthesizer/bass/deep-house-pluck-bass', melody: 'synthesizer/lead/edm-pluck-lead', pad: 'synthesizer/pad/lush-chorus-pad', arp: null, comp: 'stabs', bassStyle: 'house', drummer: 'nova', presets: {}, swing: 0, busy: 0 },
  edm: { chords: 'synthesizer/pad/detuned-saw-pad', bass: 'synthesizer/bass/analog-saw-bass', melody: 'synthesizer/lead/detuned-super-saw-lead', pad: null, arp: 'arpeggiator/trance-arp', comp: 'sustain', bassStyle: 'house', drummer: 'kai', presets: {}, swing: 0, busy: 0.2 },
  techno: { chords: 'synthesizer/plucked/resonant-pluck', bass: 'synthesizer/bass/acid-bass', melody: 'synthesizer/lead/acid-lead', pad: 'synthesizer/pad/drone-pad', arp: null, comp: 'stabs', bassStyle: 'house', drummer: 'zed', presets: {}, swing: 0, busy: -0.2 },
  synthwave: { chords: 'synthesizer/pad/80s-soft-pad', bass: 'synthesizer/bass/synthwave-bass', melody: 'synthesizer/lead/retro-wave-lead', pad: null, arp: 'arpeggiator/synthwave-runner', comp: 'sustain', bassStyle: 'rock', drummer: 'lux', presets: {}, swing: 0, busy: 0 },
  jazz: { chords: 'piano/jazz-grand', bass: 'bass/upright-jazz-bass', melody: 'woodwind-and-solo-reeds/tenor-sax', pad: null, arp: null, comp: 'jazz', bassStyle: 'walk', drummer: 'winston', presets: {}, swing: 0.6, busy: 0.2 },
  blues: { chords: 'piano/honky-tonk-piano', bass: 'bass/upright-jazz-bass', melody: 'guitar/clean-electric-guitar', pad: 'organ/blues-organ', arp: null, comp: 'jazz', bassStyle: 'shuffle', drummer: 'rowan', presets: { sad: 7, chill: 7, happy: 7, energetic: 7 }, swing: 0.6, busy: 0 },
  funk: { chords: 'guitar/funk-electric', bass: 'bass/slap-bass', melody: 'studio-horns/funk-horn-stabs', pad: 'organ/soul-organ', arp: null, comp: 'stabs', bassStyle: 'funk', drummer: 'corinne', presets: {}, swing: 0.15, busy: 0.2 },
  disco: { chords: 'guitar/funk-electric', bass: 'synthesizer/bass/disco-octave-bass', melody: 'orchestral/string-ensemble', pad: 'synthesizer/pad/string-machine-pad', arp: null, comp: 'stabs', bassStyle: 'house', drummer: 'vic', presets: {}, swing: 0, busy: 0 },
  rnb: { chords: 'electric-piano/classic-electric-piano', bass: 'synthesizer/bass/sub-bass', melody: 'synthesizer/lead/vocal-formant-lead', pad: 'synthesizer/pad/warm-analog-pad', arp: null, comp: 'lofi', bassStyle: 'long', drummer: 'desmond', presets: {}, swing: 0.2, busy: -0.1 },
  reggae: { chords: 'organ/reggae-bubble-organ', bass: 'bass/fingerstyle-electric-bass', melody: 'mallet/steel-drums', pad: null, arp: null, comp: 'skank', bassStyle: 'reggae', drummer: 'lyle', presets: {}, swing: 0.1, busy: 0 },
  country: { chords: 'guitar/steel-string-acoustic', bass: 'bass/fingerstyle-electric-bass', melody: 'guitar/pedal-steel', pad: 'piano/honky-tonk-piano', arp: null, comp: 'strum', bassStyle: 'folk', drummer: 'otis', presets: {}, swing: 0, busy: 0 },
  folk: { chords: 'guitar/steel-string-acoustic', bass: 'bass/acoustic-bass-guitar', melody: 'orchestral/flute', pad: null, arp: null, comp: 'strum', bassStyle: 'folk', drummer: 'dale', presets: {}, swing: 0, busy: -0.1 },
  ballad: { chords: 'piano/studio-grand', bass: 'bass/fretless-bass', melody: 'orchestral/solo-violin', pad: 'orchestral/string-ensemble', arp: null, comp: 'arpeggio', bassStyle: 'long', drummer: 'grace', presets: {}, swing: 0, busy: -0.4 },
  cinematic: { chords: 'orchestral/string-ensemble', bass: 'orchestral/cellos', melody: 'orchestral/french-horn-section', pad: 'synthesizer/pad/cinematic-pad', arp: null, comp: 'sustain', bassStyle: 'long', drummer: 'marisol', presets: {}, swing: 0, busy: -0.3 },
  ambient: { chords: 'synthesizer/pad/ambient-shimmer-pad', bass: null, melody: 'synthesizer/bell/glass-bell', pad: 'synthesizer/pad/space-pad', arp: null, comp: 'sustain', bassStyle: 'none', drummer: null, presets: {}, swing: 0, busy: -0.6 },
  classical: { chords: 'piano/concert-grand', bass: null, melody: 'orchestral/solo-violin', pad: 'orchestral/chamber-strings', arp: null, comp: 'arpeggio', bassStyle: 'none', drummer: null, presets: {}, swing: 0, busy: -0.1 },
  latin: { chords: 'guitar/nylon-classical-guitar', bass: 'bass/fingerstyle-electric-bass', melody: 'studio-horns/studio-trumpet', pad: null, arp: null, comp: 'strum', bassStyle: 'reggae', drummer: 'kofi', presets: {}, swing: 0, busy: 0.2 },
  gospel: { chords: 'organ/gospel-organ', bass: 'bass/fingerstyle-electric-bass', melody: 'piano/bright-pop-grand', pad: 'orchestral/mixed-choir-aahs', arp: null, comp: 'block', bassStyle: 'pop', drummer: 'winston', presets: {}, swing: 0.15, busy: 0 },
};

/** What each named instrument becomes: its role and sound. */
const INSTRUMENT_PATCH: Record<Instrument, { role: PartRole; patch: string; comp?: Comp; name: string }> = {
  piano: { role: 'chords', patch: 'piano/studio-grand', comp: 'pulse', name: 'Piano' },
  epiano: { role: 'chords', patch: 'electric-piano/classic-electric-piano', comp: 'lofi', name: 'Electric Piano' },
  'acoustic-guitar': { role: 'chords', patch: 'guitar/steel-string-acoustic', comp: 'strum', name: 'Acoustic Guitar' },
  'electric-guitar': { role: 'chords', patch: 'guitar/crunch-electric', comp: 'power', name: 'Electric Guitar' },
  bass: { role: 'bass', patch: 'bass/fingerstyle-electric-bass', name: 'Bass' },
  drums: { role: 'chords', patch: '', name: 'Drums' },
  strings: { role: 'pad', patch: 'orchestral/string-ensemble', name: 'Strings' },
  violin: { role: 'melody', patch: 'orchestral/solo-violin', name: 'Violin' },
  cello: { role: 'counter', patch: 'orchestral/solo-cello', name: 'Cello' },
  synth: { role: 'melody', patch: 'synthesizer/lead/classic-saw-lead', name: 'Synth Lead' },
  pad: { role: 'pad', patch: 'synthesizer/pad/warm-analog-pad', name: 'Synth Pad' },
  organ: { role: 'chords', patch: 'organ/full-drawbars', comp: 'block', name: 'Organ' },
  brass: { role: 'counter', patch: 'orchestral/full-brass-section', name: 'Brass' },
  sax: { role: 'melody', patch: 'woodwind-and-solo-reeds/alto-sax', name: 'Saxophone' },
  flute: { role: 'melody', patch: 'orchestral/flute', name: 'Flute' },
  choir: { role: 'pad', patch: 'orchestral/mixed-choir-aahs', name: 'Choir' },
  vocal: { role: 'melody', patch: 'synthesizer/lead/vocal-formant-lead', name: 'Voice Lead' },
  bells: { role: 'counter', patch: 'mallet/glockenspiel', name: 'Bells' },
  marimba: { role: 'arp', patch: 'mallet/marimba', name: 'Marimba' },
  harp: { role: 'arp', patch: 'orchestral/harp', name: 'Harp' },
  arp: { role: 'arp', patch: 'arpeggiator/classic-up-arp', name: 'Arpeggio' },
};

export const ALL_COMPOSER_PATCHES = (): string[] => [
  ...Object.values(BANDS).flatMap((b) => [b.chords, b.bass, b.melody, b.pad, b.arp].filter((x): x is string => Boolean(x))),
  ...Object.values(INSTRUMENT_PATCH).map((i) => i.patch).filter(Boolean),
];
export const ALL_COMPOSER_DRUMMERS = (): string[] => Object.values(BANDS).map((b) => b.drummer).filter((x): x is string => Boolean(x));

// ---------------------------------------------------------------------------------------------------- form

const ELECTRONIC = new Set<Genre>(['house', 'edm', 'techno', 'trap', 'synthwave']);

function plan(spec: SongSpec, barSeconds: number, chordsPerCycle: number): ComposedSection[] {
  const target = Math.max(4, Math.round(spec.seconds / barSeconds));
  const u = chordsPerCycle >= 8 ? chordsPerCycle : 4; // sections are whole progressions
  const electronic = ELECTRONIC.has(spec.genre);
  const calm = spec.genre === 'ambient' || spec.genre === 'classical';
  type S = [string, number, number];
  const pieces: S[] = electronic
    ? [['Intro', 1, 0.3], ['Build', 1, 0.55], ['Drop', 2, 1], ['Break', 1, 0.35], ['Build', 1, 0.6], ['Drop', 2, 1], ['Outro', 1, 0.3]]
    : calm
      ? [['Opening', 2, 0.35], ['Theme', 2, 0.6], ['Development', 2, 0.75], ['Theme', 2, 0.6], ['Ending', 1, 0.3]]
      : [['Intro', 1, 0.3], ['Verse', 2, 0.5], ['Chorus', 2, 0.85], ['Verse', 2, 0.55], ['Chorus', 2, 0.9], ['Bridge', 2, 0.45], ['Chorus', 2, 1], ['Outro', 1, 0.3]];
  // Keep sections from the start (and always the ending) until the length is reached.
  const out: S[] = [];
  let bars = 0;
  for (const p of pieces.slice(0, -1)) {
    if (bars >= target - u) break;
    out.push(p);
    bars += Math.max(1, Math.round((p[1] * 4) / u)) * u;
  }
  // Every song reaches its high point (a chorus or drop), however short.
  const peak = pieces.reduce((a, b) => (b[2] > a[2] ? b : a));
  if (!out.some((p) => p[2] >= peak[2])) out.push(peak);
  out.push(pieces[pieces.length - 1]!);
  let start = 0;
  // Long progressions (eight chords, a 12-bar blues) are a section on their own.
  const scale = (n: number) => Math.max(1, Math.round((n * 4) / u)) * u;
  return out.map(([name, n, energy]) => {
    const s = { name, start, bars: scale(n), energy };
    start += s.bars;
    return s;
  });
}

// ---------------------------------------------------------------------------------------------------- parts

const clampPitch = (p: number, lo: number, hi: number) => {
  let x = p;
  while (x < lo) x += 12;
  while (x > hi) x -= 12;
  return x;
};

/** Chord tones voiced in a range, as close as possible to the previous voicing (smooth voice leading). */
function voice(chord: Chord, lo: number, hi: number, prev: number[] | null, size = 3): number[] {
  const tones = chord.tones.slice(0, Math.max(3, Math.min(size, chord.tones.length)));
  const options: number[][] = [];
  for (let inv = 0; inv < tones.length; inv++) {
    const order = [...tones.slice(inv), ...tones.slice(0, inv)];
    for (let base = lo; base <= hi - 5; base++) {
      if ((base % 12 + 12) % 12 !== order[0]) continue;
      const v = [base];
      for (const pc of order.slice(1)) {
        let p = v[v.length - 1]! + 1;
        while ((p % 12 + 12) % 12 !== pc) p++;
        v.push(p);
      }
      if (v[v.length - 1]! <= hi) options.push(v);
    }
  }
  if (options.length === 0) return tones.map((pc) => clampPitch(60 + pc, lo, hi)).sort((a, b) => a - b);
  const centre = prev ? prev.reduce((a, b) => a + b, 0) / prev.length : (lo + hi) / 2;
  options.sort((a, b) => Math.abs(a.reduce((s, x) => s + x, 0) / a.length - centre) - Math.abs(b.reduce((s, x) => s + x, 0) / b.length - centre));
  return options[0]!;
}

function note(out: ComposedNote[], tick: number, length: number, pitch: number, velocity: number): void {
  if (length <= 0) return;
  out.push({ tick: Math.max(0, Math.round(tick)), length: Math.max(30, Math.round(length)), pitch: Math.max(0, Math.min(127, pitch)), velocity: Math.max(1, Math.min(127, Math.round(velocity))) });
}

/** The accompaniment in a style, one chord span at a time. */
function comp(style: Comp, chords: Arrangement['chords'], sections: ComposedSection[], beat: number, bar: number, rand: () => number, opts: { lo: number; hi: number; bassLine: boolean }): ComposedNote[] {
  const out: ComposedNote[] = [];
  let prev: number[] | null = null;
  const energyAt = (tick: number) => sections.find((s) => tick >= s.start * bar && tick < (s.start + s.bars) * bar)?.energy ?? 0.5;
  for (const c of chords) {
    const v = voice(c, opts.lo, opts.hi, prev, style === 'jazz' || style === 'lofi' ? 4 : 3);
    prev = v;
    const e = energyAt(c.tick);
    const vel = 62 + e * 34;
    const quiet = e < 0.4;
    const st: Comp = quiet && style !== 'sustain' && style !== 'skank' && style !== 'arpeggio' ? 'block' : style;
    const end = c.tick + c.length;
    const steps = (div: number) => Array.from({ length: Math.round(c.length / div) }, (_, i) => c.tick + i * div);
    switch (st) {
      case 'block':
      case 'sustain':
        for (const p of v) note(out, c.tick, c.length - 20, p, vel - 6);
        break;
      case 'pulse':
        // Eighth-note pulses with a 3-3-2 accent.
        for (const t of steps(beat / 2)) {
          const i = Math.round((t - c.tick) / (beat / 2));
          const accent = [0, 3, 6].includes(i % 8);
          for (const p of v) note(out, t, beat / 2 - 40, p, vel - (accent ? 0 : 14));
        }
        break;
      case 'strum': {
        // Down, down-up, up-down-up, with the notes spread a little like a real strum.
        const pattern = 'D-DU-UDU';
        const guitar = voice(c, 47, 71, null, 4);
        steps(beat / 2).forEach((t, i) => {
          const s = pattern[i % 8];
          if (s === '-') return;
          const strings = s === 'D' ? guitar : guitar.slice(-3).reverse();
          strings.forEach((p, k) => note(out, t + k * 14, beat / 2 - 20, p, (s === 'D' ? vel : vel - 16) - k));
        });
        break;
      }
      case 'power': {
        const root = clampPitch(36 + c.root, 40, 52);
        for (const t of steps(beat / 2)) for (const p of [root, root + 7, root + 12]) note(out, t, beat / 2 - 60, p, vel + 4);
        break;
      }
      case 'arpeggio': {
        const up = [...v, v[0]! + 12, v[1]! + 12];
        const div = e > 0.7 ? beat / 4 : beat / 2;
        steps(div).forEach((t, i) => note(out, t, div * 2, up[i % up.length]!, vel - 8 + (i % 4 === 0 ? 8 : 0)));
        break;
      }
      case 'stabs':
        // Off-beat chord stabs, house and funk style.
        for (const t of steps(beat)) for (const p of v) note(out, t + beat / 2, beat / 4, p, vel);
        break;
      case 'skank':
        for (const t of steps(beat)) if (Math.round((t - c.tick) / beat) % 2 === 1) for (const p of v) note(out, t, beat / 3, p, vel - 4);
        break;
      case 'jazz':
        // Short chords on 2 and the "and" of 3, with a little variation.
        for (const t of steps(bar)) {
          for (const off of rand() < 0.5 ? [beat, beat * 2.5] : [beat * 0.5, beat * 2, beat * 3.5]) if (t + off < end) for (const p of v) note(out, t + off, beat * 0.6, p, vel - 10 + rand() * 12);
        }
        break;
      case 'lofi':
        // Held chords, struck slightly late and unevenly.
        for (const t of steps(bar)) for (const [k, p] of v.entries()) note(out, t + 20 + k * 18 + rand() * 25, Math.min(bar, end - t) - 60, p, vel - 12 + rand() * 10);
        break;
    }
    if (opts.bassLine) note(out, c.tick, c.length - 30, clampPitch(36 + c.root, 36, 47), vel - 8);
  }
  return out;
}

function bassLine(style: BassStyle, chords: Arrangement['chords'], sections: ComposedSection[], beat: number, bar: number, rand: () => number): ComposedNote[] {
  const out: ComposedNote[] = [];
  const energyAt = (tick: number) => sections.find((s) => tick >= s.start * bar && tick < (s.start + s.bars) * bar)?.energy ?? 0.5;
  chords.forEach((c, i) => {
    const root = clampPitch(24 + c.root, 28, 43);
    const fifth = root + 7 > 47 ? root - 5 : root + 7;
    const third = root + ((c.tones[1]! - c.root + 12) % 12);
    const next = chords[i + 1];
    const e = energyAt(c.tick);
    const vel = 78 + e * 28;
    const beats = Math.round(c.length / beat);
    const at = (b: number, len: number, p: number, v = vel) => {
      if (b * beat < c.length) note(out, c.tick + b * beat, Math.min(len * beat, c.length - b * beat) - 30, p, v);
    };
    if (e < 0.35 && style !== 'none') {
      at(0, beats, root, vel - 10);
      return;
    }
    switch (style) {
      case 'rock':
        for (let k = 0; k < beats * 2; k++) at(k / 2, 0.5, root, k % 2 ? vel - 12 : vel);
        break;
      case 'walk': {
        const target = next ? clampPitch(24 + next.root, 28, 43) : root;
        const line = [root, third, fifth, target + (target > fifth ? -1 : 1)];
        for (let k = 0; k < beats; k++) at(k, 1, line[k % 4]!, vel - (k % 2) * 8);
        break;
      }
      case 'shuffle':
        for (let k = 0; k < beats; k++) {
          at(k, 2 / 3, [root, third + 0, fifth, root + 9][k % 4]!, vel);
          at(k + 2 / 3, 1 / 3, [root, third, fifth, root + 9][k % 4]!, vel - 16);
        }
        break;
      case 'funk':
        at(0, 0.5, root, vel + 10);
        at(0.75, 0.25, root + 12, vel - 10);
        at(1.5, 0.25, root, vel - 4);
        at(2.5, 0.5, root, vel);
        at(3.25, 0.25, root + 10, vel - 14);
        at(3.5, 0.25, root + 12, vel - 8);
        break;
      case 'reggae':
        at(0, 1, root);
        at(1.5, 0.5, fifth, vel - 12);
        at(2.5, 1, root, vel - 6);
        break;
      case 'folk':
        for (let k = 0; k < beats; k += 2) at(k, 1, k % 4 === 0 ? root : fifth);
        break;
      case 'house':
        // On the off-beats, the classic house bass.
        for (let k = 0; k < beats; k++) at(k + 0.5, 0.45, rand() < 0.15 ? root + 12 : root, vel);
        break;
      case 'trap':
        // A long 808 note with an occasional pickup.
        at(0, beats * 0.75, root, vel + 6);
        if (rand() < 0.6) at(beats - 0.5, 0.4, rand() < 0.5 ? fifth : root + 12, vel - 6);
        break;
      case 'long':
        at(0, Math.min(beats, 2.75), root);
        if (beats > 2) at(2.75, beats - 2.75, rand() < 0.5 ? root : fifth, vel - 10);
        break;
      case 'none':
        break;
      default:
        at(0, 1.5, root);
        at(1.5, 0.5, root, vel - 14);
        at(2, 2, rand() < 0.3 ? fifth : root, vel - 6);
    }
  });
  return out;
}

function padPart(chords: Arrangement['chords'], sections: ComposedSection[], bar: number, lo = 55, hi = 74): ComposedNote[] {
  const out: ComposedNote[] = [];
  let prev: number[] | null = null;
  for (const c of chords) {
    const e = sections.find((s) => c.tick >= s.start * bar && c.tick < (s.start + s.bars) * bar)?.energy ?? 0.5;
    if (e < 0.3) continue;
    const v = voice(c, lo, hi, prev, 4);
    prev = v;
    for (const p of v) note(out, c.tick, c.length - 10, p, 44 + e * 24);
  }
  return out;
}

function arpPart(chords: Arrangement['chords'], sections: ComposedSection[], beat: number, bar: number): ComposedNote[] {
  const out: ComposedNote[] = [];
  for (const c of chords) {
    const e = sections.find((s) => c.tick >= s.start * bar && c.tick < (s.start + s.bars) * bar)?.energy ?? 0.5;
    if (e < 0.5) continue;
    const v = voice(c, 60, 79, null, 3);
    const seq = [v[0]!, v[1]!, v[2]!, v[0]! + 12, v[2]!, v[1]!];
    const div = beat / 4;
    for (let i = 0; i * div < c.length; i++) note(out, c.tick + i * div, div * 0.9, seq[i % seq.length]!, 70 + e * 20 - (i % 2) * 10);
  }
  return out;
}

/** A line on the top of the chords, in long notes: for a second melodic instrument (cello, brass, bells). */
function counterPart(chords: Arrangement['chords'], sections: ComposedSection[], bar: number, lo: number, hi: number): ComposedNote[] {
  const out: ComposedNote[] = [];
  let prev: number[] | null = null;
  for (const c of chords) {
    const e = sections.find((s) => c.tick >= s.start * bar && c.tick < (s.start + s.bars) * bar)?.energy ?? 0.5;
    if (e < 0.55) continue;
    const v = voice(c, lo, hi, prev, 3);
    prev = v;
    note(out, c.tick, c.length / 2 - 20, v[v.length - 1]!, 70 + e * 20);
    note(out, c.tick + c.length / 2, c.length / 2 - 20, v[v.length - 2]!, 64 + e * 20);
  }
  return out;
}

/** Rhythms of one bar in sixteenths (4/4); the composer picks by how busy the song should be. */
const RHYTHMS = {
  sparse: [[0, 8], [0, 4, 8], [0, 6, 8, 12], [0, 12]],
  medium: [[0, 2, 4, 8, 10, 12], [0, 4, 6, 8, 12, 14], [0, 3, 6, 8, 12], [0, 4, 8, 10, 12]],
  busy: [[0, 2, 4, 6, 8, 10, 12, 14], [0, 2, 3, 4, 6, 8, 10, 11, 12, 14], [0, 1, 2, 4, 6, 8, 9, 10, 12]],
};

function melodyPart(spec: SongSpec, chords: Arrangement['chords'], sections: ComposedSection[], beat: number, bar: number, rand: () => number, range: [number, number], busyBias: number): ComposedNote[] {
  const out: ComposedNote[] = [];
  const scale = (spec.genre === 'blues' ? [0, 3, 5, 6, 7, 10] : spec.key.mode === 'major' ? MAJOR : MINOR).map((s) => (s + spec.key.root) % 12);
  const sixteenth = beat / 4;
  const per = Math.round(bar / sixteenth);
  const chordAt = (tick: number) => chords.find((c) => tick >= c.tick && tick < c.tick + c.length) ?? chords[0]!;
  const inScale = (p: number) => scale.includes(((p % 12) + 12) % 12);
  const stepFrom = (p: number, dir: number) => {
    let x = p + dir;
    while (!inScale(x)) x += dir;
    return x;
  };
  const nearestChordTone = (target: number, c: { tones: number[] }) => {
    let best = target;
    let bestD = 99;
    for (let d = -6; d <= 6; d++) {
      const p = target + d;
      if (p < range[0] || p > range[1]) continue;
      if (c.tones.includes(((p % 12) + 12) % 12) && Math.abs(d) < bestD) {
        best = p;
        bestD = Math.abs(d);
      }
    }
    return best;
  };
  const given = spec.melody;
  let current = Math.round((range[0] + range[1]) / 2);
  for (const s of sections) {
    const singing = /verse|chorus|drop|theme|bridge|development|head/i.test(s.name);
    if (!singing) continue;
    const chorus = /chorus|drop|theme/i.test(s.name);
    const busy = spec.busy + busyBias + (chorus ? 0.25 : 0) + (s.name === 'Bridge' ? -0.2 : 0);
    const bank = busy > 0.35 ? RHYTHMS.busy : busy < -0.25 ? RHYTHMS.sparse : RHYTHMS.medium;
    // Two-bar phrase rhythms: the second bar answers (a little sparser), and phrases repeat with variation.
    const rhythmA = bank[Math.floor(rand() * bank.length)]!;
    const rhythmB = RHYTHMS.sparse[Math.floor(rand() * RHYTHMS.sparse.length)]!;
    const lift = chorus ? 4 : s.name === 'Bridge' ? 2 : 0;
    let motif: number[] | null = null; // scale-step offsets of the first phrase, reused later
    for (let b = 0; b < s.bars; b += 2) {
      const phraseStart = (s.start + b) * bar;
      const lastPhrase = b + 2 >= s.bars;
      if (given.length && chorus) {
        // The melody you gave, over the chorus, one note per beat (repeated to fill).
        let t = phraseStart;
        for (const [k, n] of given.entries()) {
          if (t >= phraseStart + 2 * bar) break;
          const p = clampPitch(n.pitch, range[0], range[1]);
          note(out, t, n.beats * beat * 0.92, p, 92 + (k % 4 === 0 ? 8 : 0));
          t += n.beats * beat;
          current = p;
        }
        continue;
      }
      const onsets = [...rhythmA.filter((x) => x < per), ...(lastPhrase ? [0] : rhythmB).filter((x) => x < per).map((x) => x + per)];
      const repeat = motif && b % 4 === 0;
      const offsets: number[] = [];
      onsets.forEach((o, k) => {
        const tick = phraseStart + o * sixteenth;
        const next = onsets[k + 1] ?? per * 2;
        const len = Math.min((next - o) * sixteenth, beat * 2);
        const c = chordAt(tick);
        let p: number;
        if (repeat && motif && motif[k] !== undefined) {
          // Repeat the first phrase's shape, adjusted to the chord underneath.
          p = current;
          const steps = motif[k]!;
          for (let i = 0; i < Math.abs(steps); i++) p = stepFrom(p, Math.sign(steps));
          if (o % 4 === 0) p = nearestChordTone(p, c);
        } else {
          // An arch: up through the first bar, back down in the second, toward the section's register.
          const centre = Math.round((range[0] + range[1]) / 2) + lift;
          const pull = Math.sign(centre - current) * (Math.abs(centre - current) > 5 ? 1 : 0);
          const dir = o < per ? (rand() < 0.7 ? 1 : -1) : rand() < 0.7 ? -1 : 1;
          const leap = rand() < 0.18 ? 2 : 1;
          p = current;
          for (let i = 0; i < leap; i++) p = stepFrom(p, pull || dir);
          if (o % 4 === 0 || k === onsets.length - 1) p = nearestChordTone(p, c);
        }
        if (k === onsets.length - 1 && lastPhrase) p = nearestChordTone(p, { tones: [c.root, spec.key.root] });
        p = Math.max(range[0], Math.min(range[1], p));
        offsets.push(scaleDistance(current, p, scale));
        const accent = o % 8 === 0 ? 10 : o % 4 === 0 ? 4 : -4;
        note(out, tick + (spec.genre === 'lofi' || spec.genre === 'jazz' ? rand() * 20 : 0), len * 0.9, p, 84 + accent + rand() * 8);
        current = p;
      });
      if (!motif) motif = offsets;
    }
  }
  return out;
}

function scaleDistance(from: number, to: number, scale: number[]): number {
  if (from === to) return 0;
  const dir = Math.sign(to - from);
  let n = 0;
  for (let p = from; p !== to; p += dir) if (scale.includes((((p + dir) % 12) + 12) % 12)) n += dir;
  return n;
}

/** Swing: off-beat eighths (or sixteenths) are delayed. */
function swingNotes(notes: ComposedNote[], amount: number, beat: number): ComposedNote[] {
  if (amount <= 0) return notes;
  return notes.map((n) => {
    const pos = n.tick % beat;
    if (Math.abs(pos - beat / 2) < 10) return { ...n, tick: n.tick + Math.round((beat / 6) * amount) };
    return n;
  });
}

// ---------------------------------------------------------------------------------------------------- the song

export function composeSong(spec: SongSpec, variation = 0): Arrangement {
  const rand = mulberry32(hashText(spec.text) ^ (variation * 2654435761));
  const ts = spec.timeSignature;
  const beat = (PPQ * 4) / ts.denominator;
  const bar = beat * ts.numerator;
  const barSeconds = (60 / spec.tempo) * ts.numerator * (4 / ts.denominator);
  const band = { ...BANDS[spec.genre] };

  // Progressions for verse, chorus and bridge.
  const source = GENRE_PROGRESSIONS[spec.genre]?.[spec.key.mode] ?? PROGRESSIONS[spec.key.mode][spec.mood] ?? PROGRESSIONS[spec.key.mode][spec.key.mode === 'major' ? 'happy' : 'sad']!;
  const choose = () => source[Math.floor(rand() * source.length)]!;
  const verse = choose();
  let chorus = choose();
  if (source.length > 1 && chorus.join() === verse.join()) chorus = source[(source.indexOf(chorus) + 1) % source.length]!;
  const bridge = spec.key.mode === 'major' ? ['IV', 'V', 'iii', 'vi'] : ['iv', 'v', 'VI', 'VII'];
  const cycle = verse.length;
  const sections = plan(spec, barSeconds, cycle);
  const barsPerChord = spec.genre === 'ambient' || (spec.genre === 'cinematic' && spec.mood !== 'energetic') ? 2 : 1;

  const chords: Arrangement['chords'] = [];
  for (const s of sections) {
    const prog = /chorus|drop|theme/i.test(s.name) ? chorus : /bridge|break|development/i.test(s.name) && spec.genre !== 'blues' ? bridge : verse;
    for (let b = 0; b < s.bars; b += barsPerChord) {
      const index = Math.floor(b / barsPerChord) % prog.length;
      let numeral = prog[index]!;
      // Every section ends at home: the last chord of the song is the tonic.
      if (s === sections[sections.length - 1] && b + barsPerChord >= s.bars) numeral = spec.key.mode === 'major' ? 'I' : 'i';
      const c = romanChord(numeral, spec.key);
      chords.push({ tick: (s.start + b) * bar, length: Math.min(barsPerChord, s.bars - b) * bar, ...c });
    }
  }

  // Who plays: the style's band, the instruments named, or only those.
  type Slot = { role: PartRole; patch: string; name: string; comp?: Comp };
  const slots: Slot[] = [];
  const named = spec.instruments.filter((i) => i !== 'drums');
  if (!spec.only) {
    slots.push({ role: 'chords', patch: band.chords, name: 'Chords', comp: band.comp });
    if (band.bass) slots.push({ role: 'bass', patch: band.bass, name: 'Bass' });
    slots.push({ role: 'melody', patch: band.melody, name: 'Melody' });
    if (band.pad) slots.push({ role: 'pad', patch: band.pad, name: 'Pad' });
    if (band.arp) slots.push({ role: 'arp', patch: band.arp, name: 'Arpeggio' });
  }
  for (const inst of named) {
    const def = INSTRUMENT_PATCH[inst];
    let patch = def.patch;
    if (inst === 'bass' && band.bass) patch = band.bass;
    if (inst === 'electric-guitar' && !['rock', 'metal', 'punk'].includes(spec.genre)) patch = 'guitar/clean-electric-guitar';
    if (inst === 'synth' && band.melody.startsWith('synthesizer/lead')) patch = band.melody;
    const replace = slots.findIndex((s) => s.role === def.role && !named.some((n) => INSTRUMENT_PATCH[n].patch === s.patch || (n === 'bass' && s.role === 'bass' && s.patch === patch)));
    const slot: Slot = { role: def.role, patch, name: def.name, comp: def.role === 'chords' ? (inst === 'electric-guitar' && !['rock', 'metal', 'punk'].includes(spec.genre) ? 'strum' : def.comp) : undefined };
    if (replace >= 0 && slots[replace]!.name !== def.name) slots[replace] = slot;
    else if (slots.some((s) => s.role === def.role)) {
      // A second chord or melody instrument takes a supporting part.
      slots.push({ ...slot, role: def.role === 'chords' ? 'arp' : def.role === 'melody' ? 'counter' : def.role });
    } else slots.push(slot);
  }
  // Only one instrument: it plays both the chords and the tune (like a pianist's two hands).
  const solo = spec.only && slots.length === 1;
  if (solo) slots.push({ ...slots[0]!, role: slots[0]!.role === 'melody' ? 'chords' : 'melody', comp: slots[0]!.comp ?? 'arpeggio' });
  if (spec.only && !slots.some((s) => s.role === 'melody') && slots.length > 0) slots.push({ ...slots[0]!, role: 'melody' });

  const tracks: ComposedTrack[] = [];
  const hasBass = slots.some((s) => s.role === 'bass');
  for (const s of slots) {
    let notes: ComposedNote[];
    switch (s.role) {
      case 'chords':
        notes = comp(s.comp ?? band.comp, chords, sections, beat, bar, rand, { lo: s.patch.startsWith('guitar') ? 47 : 52, hi: s.patch.startsWith('guitar') ? 71 : 72, bassLine: !hasBass && !s.patch.startsWith('guitar') });
        break;
      case 'bass':
        notes = bassLine(band.bassStyle === 'none' ? 'long' : band.bassStyle, chords, sections, beat, bar, rand);
        break;
      case 'melody': {
        const lowVoice = /sax|vocal|voice|guitar|horn|trumpet/.test(s.patch);
        notes = melodyPart(spec, chords, sections, beat, bar, rand, lowVoice ? [58, 79] : [64, 86], band.busy);
        break;
      }
      case 'pad':
        notes = padPart(chords, sections, bar);
        break;
      case 'arp':
        notes = s.patch.startsWith('arpeggiator/') ? padPart(chords, sections, bar, 60, 76) : arpPart(chords, sections, beat, bar);
        break;
      case 'counter':
        notes = counterPart(chords, sections, bar, /cello|bass/.test(s.patch) ? 48 : 67, /cello|bass/.test(s.patch) ? 64 : 86);
        break;
    }
    tracks.push({ role: s.role, name: s.name, patchId: s.patch, notes: swingNotes(notes, band.swing, beat) });
  }
  // The soloist's two parts become one track.
  if (solo && tracks.length === 2) {
    tracks[0] = { ...tracks[0]!, name: INSTRUMENT_PATCH[named[0]!]?.name ?? tracks[0]!.name, notes: [...tracks[0]!.notes, ...tracks[1]!.notes].sort((a, b) => a.tick - b.tick) };
    tracks.pop();
  }

  const drums =
    spec.drums && band.drummer
      ? {
          drummerId: band.drummer,
          presetIndex: band.presets[spec.mood] ?? 0,
          sections: sections.map((s) => ({ complexity: Math.max(0.1, Math.min(0.9, 0.2 + s.energy * 0.6 + spec.busy * 0.2)), loudness: Math.max(0.15, Math.min(0.95, 0.25 + s.energy * 0.65)), fill: s.energy > 0.7 ? 0.6 : 0.3 })),
        }
      : spec.drums && spec.instruments.includes('drums')
        ? { drummerId: 'mae', presetIndex: 0, sections: sections.map((s) => ({ complexity: 0.3 + s.energy * 0.4, loudness: 0.3 + s.energy * 0.5, fill: 0.4 })) }
        : null;

  return { spec, title: spec.title, tempo: spec.tempo, key: spec.key, timeSignature: ts, sections, chords, tracks, drums };
}
