/**
 * Loop composer: turns a loop recipe (role, progression, rhythm, key, scale, seed) into MIDI notes. Everything is
 * deterministic, so a loop sounds the same every time and needs no stored audio. Notes always end inside the
 * loop, which keeps loops seamless when they repeat.
 */

const PPQ = 960;
const STEP = PPQ / 4;

export type Scale = 'major' | 'minor';
export type Role = 'bass' | 'chords' | 'stabs' | 'arp' | 'melody' | 'pad' | 'riff' | 'strum' | 'walking' | 'perc' | 'fx' | 'bells';

export interface LoopNote {
  tick: number;
  length: number;
  pitch: number;
  velocity: number;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

/** Chord progressions as scale degrees (0 = I), one chord per bar; repeated to fill the loop. */
export const PROGRESSIONS: Record<Scale, readonly (readonly number[])[]> = {
  major: [[0, 4, 5, 3], [0, 5, 3, 4], [0, 3, 0, 4], [0, 3, 4, 3], [5, 3, 0, 4], [1, 4, 0, 0], [0, 0, 3, 4], [0, 4, 3, 3], [3, 4, 0, 5], [0, 2, 3, 4]],
  minor: [[0, 5, 2, 6], [0, 3, 4, 0], [0, 6, 5, 6], [0, 5, 3, 4], [0, 0, 5, 6], [0, 3, 0, 4], [5, 6, 0, 0], [0, 2, 5, 4], [0, 6, 3, 4], [3, 4, 0, 0]],
};

/** One-bar rhythms in sixteenths: `x` start a note, `_` hold it, `-` rest. */
export const RHYTHMS: Record<Role, readonly string[]> = {
  bass: ['x_______x_______', 'x_____x_x_______', 'x__x__x_x__x____', 'x_x_x_x_x_x_x_x_', 'x___x___x___x___', 'x__x___x__x_x___', 'x_______x__x_x__', 'xx__x_x_xx__x_x_'],
  chords: ['x_______________', 'x_______x_______', 'x___x___x___x___', '--x---x---x---x-', 'x__x__x_________', '----x_______x___', 'x_x___x_x_x___x_', 'x__x__x___x__x__'],
  stabs: ['x-------x-------', '--x---x---x---x-', 'x--x--x---x-----', '----x-------x---', 'x-x---x-x-x---x-', '---x---x---x--x-', 'x-----x---x-----', 'x--x----x--x----'],
  arp: ['xxxxxxxxxxxxxxxx', 'x_x_x_x_x_x_x_x_', 'x_xxx_xxx_xxx_xx', 'x__x__x__x__x_x_', 'xx_xx_xx_xx_xx_x', 'x_x_x_x_xxxxxxxx', 'x__x__x_x__x__x_', 'xxxx_xxx_xxx_xxx'],
  melody: ['x___x___x_______', 'x_x_x___x_x_____', '--x_x_x___x_x___', 'x__x__x_x___x___', 'x___x_x_x_x_x___', 'x_______x___x_x_', '----x_x_x_______', 'x_xx_x__x_x_x___'],
  pad: ['x_______________', 'x_______________', 'x_______x_______', 'x_______________', 'x_______x_______', 'x_______________', 'x___________x___', 'x_______________'],
  riff: ['x_x_x_x_x_x_x_x_', 'x__x__x_x__x__x_', 'x___x_x_x___x_x_', 'xxxxxxxxxxxxxxxx', 'x_____x_x_______', 'x_xx_xx_x_xx_xx_', 'x__xx__xx__xx__x', 'x___x___x___x___'],
  strum: ['x___x___x___x___', 'x___x_x___x_x___', 'x_x_x_x_x_x_x_x_', 'x__x__x___x_x___', 'x___x_xxx_x_x___', 'x_______x___x___', 'x___x___x_xxx_x_', 'x_xx_xx_x_xx_xx_'],
  walking: ['x___x___x___x___', 'x___x___x___x_x_', 'x___x___x_x_x___', 'x___x_x_x___x___', 'x___x___x___x___', 'x___x___x___x_x_', 'x_x_x___x___x___', 'x___x___x_x_x_x_'],
  perc: ['x_x_x_x_x_x_x_x_', 'xxxxxxxxxxxxxxxx', '--x---x---x---x-', 'x__x__x_x__x__x_', '----x-------x---', 'x-xx-xx-x-xx-xx-', 'x_x_x_xxx_x_x_xx', '--xx--xx--xx--xx'],
  fx: ['x_______________', 'x_______________', 'x_______________', 'x_______________', 'x_______________', 'x_______________', 'x_______________', 'x_______________'],
  bells: ['x___x___x___x___', 'x_____x_____x___', 'x__x__x_________', '--x---x---x---x-', 'x_x___x___x_x___', 'x_______x__x____', 'x___x_x___x_____', 'x__x__x__x__x___'],
};

/** Small deterministic random generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pitch of a scale degree (any integer, wraps into octaves) above `tonic`. */
export function degreePitch(tonic: number, scale: Scale, degree: number): number {
  const s = scale === 'major' ? MAJOR : MINOR;
  const oct = Math.floor(degree / 7);
  return tonic + oct * 12 + s[((degree % 7) + 7) % 7]!;
}

/** A diatonic chord (triad, or seventh when `sevenths`) on a degree, as pitches near `center`. */
function chord(tonic: number, scale: Scale, degree: number, center: number, sevenths: boolean): number[] {
  const tones = [0, 2, 4, ...(sevenths ? [6] : [])].map((d) => degreePitch(tonic, scale, degree + d));
  // Voice close around the center: move each tone by octaves to sit within a fifth of it.
  return tones.map((p) => {
    let q = p;
    while (q < center - 6) q += 12;
    while (q > center + 6) q -= 12;
    return q;
  }).sort((a, b) => a - b);
}

export interface Recipe {
  role: Role;
  /** Tonic pitch class 0..11 (C = 0). */
  key: number;
  scale: Scale;
  progression: number;
  rhythm: number;
  /** Loop length in beats (4/4). */
  beats: number;
  /** Register: the octave the part centres on (4 = middle C). */
  octave: number;
  seed: number;
  sevenths?: boolean;
  /** Velocity scale 0..1 (soft to hard). */
  energy?: number;
}

/** Writes the notes of one loop. */
export function compose(r: Recipe): LoopNote[] {
  const bars = Math.max(1, Math.round(r.beats / 4));
  const total = r.beats * PPQ;
  const prog = PROGRESSIONS[r.scale][r.progression % PROGRESSIONS[r.scale].length]!;
  const rhythm = RHYTHMS[r.role][r.rhythm % RHYTHMS[r.role].length]!;
  const rand = rng(r.seed);
  const energy = r.energy ?? 0.7;
  const vel = (accent: number) => Math.max(1, Math.min(127, Math.round((52 + energy * 60) * accent + (rand() - 0.5) * 8)));
  const tonic = r.key + 12 * (r.octave + 1);
  const out: LoopNote[] = [];
  const push = (tick: number, length: number, pitch: number, v: number) => {
    if (tick >= total || pitch < 0 || pitch > 127) return;
    // Seamless: nothing rings past the end of the loop.
    out.push({ tick, length: Math.max(1, Math.min(length, total - tick)), pitch, velocity: v });
  };
  let melodyDegree = 4;
  for (let bar = 0; bar < bars; bar++) {
    const degree = prog[bar % prog.length]!;
    const nextDegree = prog[(bar + 1) % prog.length]!;
    const base = bar * 16 * STEP;
    // Each hit lasts until the next hit or the end of its held run.
    const hits: { step: number; len: number }[] = [];
    for (let i = 0; i < 16; i++) {
      if (rhythm[i] !== 'x') continue;
      let len = 1;
      while (i + len < 16 && rhythm[i + len] === '_') len++;
      hits.push({ step: i, len });
    }
    const chordNotes = chord(tonic, r.scale, degree, tonic + 4, r.sevenths ?? false);
    hits.forEach(({ step, len }, h) => {
      const tick = base + step * STEP;
      const length = len * STEP - 10;
      const accent = step % 4 === 0 ? 1 : 0.8;
      switch (r.role) {
        case 'bass': {
          const root = degreePitch(tonic, r.scale, degree);
          // Mostly the root, sometimes the fifth or the octave, and a lead-in to the next chord on the last hit.
          const choice = rand();
          let p = root;
          if (h === hits.length - 1 && hits.length > 2 && rand() < 0.5) p = degreePitch(tonic, r.scale, nextDegree) + (rand() < 0.5 ? -1 : 1);
          else if (choice > 0.85) p = root + 12;
          else if (choice > 0.7) p = degreePitch(tonic, r.scale, degree + 4);
          push(tick, length, p, vel(accent));
          break;
        }
        case 'walking': {
          // Walk the chord: root on one, then chord tones and passing notes toward the next root.
          const tones = [0, 2, 4, 5].map((d) => degreePitch(tonic, r.scale, degree + d));
          const p = h === 0 ? tones[0]! : h === hits.length - 1 ? degreePitch(tonic, r.scale, nextDegree) - 1 : tones[h % tones.length]!;
          push(tick, length, p, vel(accent));
          break;
        }
        case 'chords':
        case 'pad':
        case 'stabs':
        case 'strum': {
          const notes = r.role === 'pad' ? chordNotes : r.role === 'stabs' ? chordNotes.slice(-3) : chordNotes;
          const stabLen = r.role === 'stabs' ? Math.min(length, STEP * 1.5) : length;
          // Patches are levelled for one note, so a chord plays each of its notes softer to sit at the same level.
          const share = notes.length >= 4 ? 0.58 : 0.66;
          notes.forEach((p, i) => push(tick + (r.role === 'strum' ? i * 14 : 0), stabLen - (r.role === 'strum' ? i * 14 : 0), p, vel(accent * share * (r.role === 'pad' ? 0.85 : 1))));
          break;
        }
        case 'arp':
        case 'bells': {
          const up = [...chordNotes, chordNotes[0]! + 12, chordNotes[1]! + 12];
          const pattern = r.rhythm % 2 === 0 ? up : [...up].reverse();
          push(tick, Math.min(length, STEP * 2), pattern[h % pattern.length]! + (r.role === 'bells' ? 12 : 0), vel(accent * 0.9));
          break;
        }
        case 'melody': {
          // A gentle random walk on the scale that lands on a chord tone on strong beats.
          const stepBy = [-2, -1, -1, 1, 1, 2, 0][Math.floor(rand() * 7)]!;
          melodyDegree = Math.max(0, Math.min(11, melodyDegree + stepBy));
          if (step % 8 === 0) {
            const chordDegrees = [degree, degree + 2, degree + 4, degree + 7];
            melodyDegree = chordDegrees.reduce((best, d) => (Math.abs(d - melodyDegree) < Math.abs(best - melodyDegree) ? d : best), chordDegrees[0]!);
          }
          push(tick, length, degreePitch(tonic, r.scale, melodyDegree), vel(accent));
          break;
        }
        case 'riff': {
          // Root and fifth (a power chord), with an octave on the accents.
          const root = degreePitch(tonic, r.scale, degree);
          push(tick, length, root, vel(accent * 0.75));
          push(tick, length, root + 7, vel(accent * 0.68));
          if (step % 8 === 0) push(tick, length, root + 12, vel(accent * 0.6));
          break;
        }
        case 'perc':
          push(tick, STEP / 2, tonic, vel(accent));
          break;
        case 'fx':
          // One long event across the whole loop (risers, textures, hits), on the root.
          if (bar === 0) push(0, total - 1, degreePitch(tonic, r.scale, 0), vel(1));
          break;
      }
    });
  }
  return out.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
}
