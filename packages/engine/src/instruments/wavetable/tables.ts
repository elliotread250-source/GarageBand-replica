import { fft } from '../../analysis';
import { Random } from '../../util/math';

/**
 * Sixty-four original wavetables for E4. Each is a family of single cycles indexed by a frame position
 * t (0..1), written as a time-domain generator. Frames are band-limited per octave (mip levels) by FFT,
 * so every frame plays alias-free from the lowest note to the top of the keyboard. Tables are generated
 * the first time a patch uses them and then shared by every instance.
 */
export const TABLE_SIZE = 2048;
export const FRAMES = 32;
/** Highest harmonic kept at each mip level (level 0 for the lowest notes). */
export const MIP_HARMONICS = [512, 256, 128, 64, 32, 16, 8, 4, 2, 1];

type Gen = (t: number, x: number, out: { random: Random }) => number;
/** Sine amplitude of harmonic k for frame t. */
type Spectrum = (k: number, t: number) => number;
interface TableDef {
  name: string;
  /** Sample of the cycle at phase x (0..1) for frame t (0..1). */
  gen?: Gen;
  /** Or its harmonic amplitudes directly (cheaper and exact). */
  spec?: Spectrum;
  maxK?: number;
}

const TAU = Math.PI * 2;
const saw = (x: number) => 2 * (x - Math.floor(x + 0.5));
const tri = (x: number) => 1 - 4 * Math.abs(x - Math.floor(x + 0.75) + 0.25);
const sq = (x: number, w = 0.5) => (x - Math.floor(x) < w ? 1 : -1);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Morph across a list of shapes by t. */
const morph = (shapes: ((x: number) => number)[]) => (t: number, x: number) => {
  const f = t * (shapes.length - 1);
  const i = Math.min(shapes.length - 2, Math.floor(f));
  return mix(shapes[i]!(x), shapes[i + 1]!(x), f - i);
};
/** A resonance peak at harmonic `centre` with width `bw` (in harmonics). */
const peak = (k: number, centre: number, bw: number) => Math.exp(-((k - centre) ** 2) / (2 * bw * bw));

/** Vowel formants (Hz) for a voice around 130 Hz, expressed in harmonics. */
const VOWELS: [number, number, number][] = [
  [730, 1090, 2440], // A
  [530, 1840, 2480], // E
  [270, 2290, 3010], // I
  [570, 840, 2410], // O
  [300, 870, 2240], // U
];
const vowel = (t: number, k: number, base = 130, sharp = 1) => {
  const f = t * (VOWELS.length - 1);
  const i = Math.min(VOWELS.length - 2, Math.floor(f));
  const a = VOWELS[i]!;
  const b = VOWELS[i + 1]!;
  const fr = f - i;
  const f1 = mix(a[0], b[0], fr) / base;
  const f2 = mix(a[1], b[1], fr) / base;
  const f3 = mix(a[2], b[2], fr) / base;
  return (peak(k, f1, 0.9 * sharp) + 0.6 * peak(k, f2, 1.4 * sharp) + 0.3 * peak(k, f3, 1.8 * sharp)) / Math.sqrt(k);
};

const defs: TableDef[] = [];
const add = (name: string, gen: Gen) => defs.push({ name, gen });
const addSpec = (name: string, spec: Spectrum, maxK: number) => defs.push({ name, spec, maxK });

// Basic shapes (8)
add('Sine to Saw', morph([(x) => Math.sin(TAU * x), tri, saw]));
add('Sine to Square', morph([(x) => Math.sin(TAU * x), tri, (x) => sq(x)]));
add('Triangle to Saw', morph([tri, saw]));
add('Saw to Square', morph([saw, (x) => sq(x)]));
add('Classic Analog', morph([(x) => Math.sin(TAU * x), tri, saw, (x) => sq(x), (x) => sq(x, 0.25)]));
addSpec('Soft Saw', (k, t) => 1 / (k * (1 + (k * (1 - t)) / 8)), 128);
addSpec('Rounded Square', (k, t) => (k % 2 ? 1 / (k * (1 + (k * (1 - t)) / 6)) : 0), 128);
add('Double Saw', (t, x) => saw(x) + saw(x * 2 + t * 0.5) * 0.5);
// Pulse width (4)
add('PWM Sweep', (t, x) => sq(x, 0.5 - t * 0.45));
add('Narrow Pulse', (t, x) => sq(x, 0.2 - t * 0.17));
add('Pulse to Saw', (t, x) => mix(sq(x, 0.5 - t * 0.3), saw(x), t));
add('Twin Pulse', (t, x) => (sq(x, 0.3) + sq(x + t * 0.5, 0.3)) * 0.5);
// Formant sweeps (8)
for (const [name, bw, lo, hi] of [['Formant Sweep', 1.2, 2, 24], ['Narrow Formant', 0.6, 2, 30], ['Wide Formant', 3, 1, 20], ['Low Formant', 1, 1, 8], ['High Formant', 1.5, 8, 48]] as const) {
  addSpec(name, (k, t) => peak(k, lo + (hi - lo) * t, bw) / Math.sqrt(k), 96);
}
addSpec('Twin Formant', (k, t) => (peak(k, 3 + 10 * t, 1) + peak(k, 14 + 20 * t, 1.5)) / Math.sqrt(k), 96);
addSpec('Formant Saw', (k, t) => (1 / k) * (0.3 + 2 * peak(k, 2 + 30 * t, 2)), 128);
addSpec('Resonant Sweep', (k, t) => (1 / k) * (1 + 6 * peak(k, 1 + 40 * t * t, 0.8)), 128);
// Vocal vowels (8)
addSpec('Vowels Male', (k, t) => vowel(t, k, 110), 96);
addSpec('Vowels Female', (k, t) => vowel(t, k, 220), 64);
addSpec('Vowels Child', (k, t) => vowel(t, k, 300), 48);
addSpec('Vowels Breathy', (k, t) => vowel(t, k, 160, 1.8), 96);
addSpec('Vowels Sharp', (k, t) => vowel(t, k, 140, 0.6), 96);
addSpec('Ah to Oo', (k, t) => vowel(t * 0.25 + 0.75 * t * t, k, 130), 96);
addSpec('Ee to Ah', (k, t) => vowel(0.5 - t * 0.5, k, 150), 96);
addSpec('Choir Pad', (k, t) => vowel(t, k, 180, 1.4) * (1 + 0.3 * Math.sin(k * 1.7)), 80);
// Digital harmonics (12)
addSpec('Odd Harmonics', (k, t) => (k % 2 ? 1 / k ** (2 - t * 1.2) : 0), 128);
addSpec('Even Harmonics', (k, t) => (k === 1 ? 1 : k % 2 ? 0 : 1 / k ** (2 - t * 1.2)), 128);
addSpec('Harmonic Sweep', (k, t) => (k === 1 ? 0.5 : peak(k, 2 + t * 30, 0.4)), 48);
addSpec('Octave Stack', (k, t) => ([1, 2, 4, 8, 16, 32].includes(k) ? 1 / Math.sqrt(k) ** (2 - t) : 0), 32);
addSpec('Fifths Stack', (k, t) => ([1, 3, 6, 12, 24].includes(k) ? 1 / Math.sqrt(k) ** (2 - t) : k === 2 ? t * 0.5 : 0), 24);
addSpec('Organ Bars', (k, t) => ([1, 2, 3, 4, 6, 8].includes(k) ? (k === 1 ? 1 : t * 0.8) : 0), 8);
add('Bit Steps', (t, x) => Math.round(Math.sin(TAU * x) * (2 + t * 14)) / (2 + t * 14));
addSpec('Digital Comb', (k, t) => (Math.abs(Math.sin(k * (0.2 + t))) / k ** 0.7), 128);
addSpec('Spectral Bars', (k, t) => ((k + Math.floor(t * 8)) % 4 === 0 ? 1 / Math.sqrt(k) : k === 1 ? 1 : 0), 96);
addSpec('Glass Harmonics', (k, t) => ([1, 4, 9, 16, 25, 36].includes(k) ? 1 / k ** (0.8 - 0.5 * t) : 0), 36);
addSpec('Hollow Partials', (k, t) => (k % 3 === 0 ? 0 : 1 / k ** (1.6 - t)), 96);
addSpec('Bright Additive', (k, t) => 1 / k ** (1.8 - t * 1.3), 192);
// Metallic (8)
addSpec('Metal Bell', (k, t) => ([1, 3, 7, 11, 13, 19, 23].includes(k) ? 1 / Math.sqrt(k) : 0) * (k === 1 ? 1 : 0.3 + t), 24);
add('Ring Metal', (t, x) => Math.sin(TAU * x) * Math.sin(TAU * x * (3 + Math.round(t * 9))));
add('Clang', (t, x) => Math.sin(TAU * x + (2 + t * 6) * Math.sin(TAU * x * 7)));
addSpec('Gong Partials', (k, t) => ([1, 2, 5, 9, 14, 17, 22, 31].includes(k) ? 0.6 + 0.4 * Math.sin(k + t * 4) : 0), 32);
add('Steel', (t, x) => Math.sin(TAU * x + (1 + t * 4) * Math.sin(TAU * x * 3.0) + 0.5 * Math.sin(TAU * x * 11)));
addSpec('Wire', (k, t) => (Math.sin(k * k * 0.37 + t * 3) > 0.3 ? 1 / Math.sqrt(k) : 0), 160);
addSpec('Chime', (k, t) => ([1, 5, 11, 17].includes(k) ? 1 / k ** (0.5 - 0.3 * t) : 0), 17);
add('Tin', (t, x) => saw(x) * Math.sin(TAU * x * (2 + Math.round(t * 6))));
// Sync sweeps (4)
add('Sync Saw', (t, x) => saw(x * (1 + t * 7)));
add('Sync Square', (t, x) => sq(x * (1 + t * 7)));
add('Sync Sine', (t, x) => Math.sin(TAU * x * (1 + t * 7)));
add('Sync Triangle', (t, x) => tri(x * (1 + t * 7)));
// FM sweeps (6)
for (const [name, ratio] of [['FM 1:1', 1], ['FM 1:2', 2], ['FM 1:3', 3], ['FM 2:1', 0.5], ['FM 1:5', 5]] as const) {
  add(name, (t, x) => Math.sin(TAU * x + t * 5 * Math.sin(TAU * x * ratio)));
}
add('FM Growl', (t, x) => Math.sin(TAU * x + (1 + t * 7) * Math.sin(TAU * x * 2 + 2 * Math.sin(TAU * x))));
// Waveshaped and folded (4)
add('Sine Fold', (t, x) => Math.sin((1 + t * 6) * Math.sin(TAU * x)));
add('Triangle Fold', (t, x) => Math.sin((1 + t * 5) * tri(x) * 1.5));
add('Tanh Drive', (t, x) => Math.tanh((1 + t * 12) * Math.sin(TAU * x)));
add('Asym Shape', (t, x) => {
  const s = Math.sin(TAU * x);
  return Math.tanh((1 + t * 8) * (s + 0.4 * s * s));
});
// Noise and texture (2)
add('Noise Morph', (t, x, o) => {
  // A fixed noise cycle that smooths into a sine as t falls.
  void o;
  return mix(Math.sin(TAU * x), Math.sin(TAU * x * 13.37 + 17 * Math.sin(TAU * x * 3)) * Math.sin(TAU * x * 7.7), t);
});
addSpec('Grain Cloud', (k, t) => Math.max(0, Math.sin(k * 2.1 + t * 6)) / Math.sqrt(k), 128);

export const WAVETABLES: readonly { name: string }[] = defs.map((d) => ({ name: d.name }));
if (defs.length !== 64) throw new Error(`expected 64 wavetables, got ${defs.length}`);

/** frames × mips × TABLE_SIZE (+1 guard sample each), per table. */
const cache = new Map<number, Float32Array>();
const STRIDE = TABLE_SIZE + 1;

export function wavetable(index: number): Float32Array {
  const i = Math.max(0, Math.min(defs.length - 1, Math.round(index)));
  const hit = cache.get(i);
  if (hit) return hit;
  const def = defs[i]!;
  const out = new Float32Array(FRAMES * MIP_HARMONICS.length * STRIDE);
  const re = new Float64Array(TABLE_SIZE);
  const im = new Float64Array(TABLE_SIZE);
  const sRe = new Float64Array(TABLE_SIZE);
  const sIm = new Float64Array(TABLE_SIZE);
  const ctx = { random: new Random(0x7ab1e + i) };
  for (let f = 0; f < FRAMES; f++) {
    const t = f / (FRAMES - 1);
    if (def.spec) {
      // sin(2πkx) has the spectrum -jN/2 at bin k (and its mirror).
      sRe.fill(0);
      sIm.fill(0);
      const maxK = Math.min(def.maxK ?? 64, TABLE_SIZE / 2 - 1);
      for (let k = 1; k <= maxK; k++) {
        const a = def.spec(k, t);
        sIm[k] = (-a * TABLE_SIZE) / 2;
        sIm[TABLE_SIZE - k] = (a * TABLE_SIZE) / 2;
      }
    } else {
      for (let n = 0; n < TABLE_SIZE; n++) {
        re[n] = def.gen!(t, n / TABLE_SIZE, ctx);
        im[n] = 0;
      }
      fft(re, im);
      sRe.set(re);
      sIm.set(im);
    }
    // Peak of the full-band frame, so every mip level of a frame has the same loudness reference.
    let norm = 0;
    for (let m = 0; m < MIP_HARMONICS.length; m++) {
      const keep = MIP_HARMONICS[m]!;
      re.fill(0);
      im.fill(0);
      for (let k = 1; k <= keep && k < TABLE_SIZE / 2; k++) {
        // Inverse FFT by conjugation, keeping the Hermitian pair.
        re[k] = sRe[k]!;
        im[k] = -sIm[k]!;
        re[TABLE_SIZE - k] = sRe[k]!;
        im[TABLE_SIZE - k] = sIm[k]!;
      }
      fft(re, im);
      const base = (f * MIP_HARMONICS.length + m) * STRIDE;
      if (m === 0) {
        for (let n = 0; n < TABLE_SIZE; n++) norm = Math.max(norm, Math.abs(re[n]!));
        norm = norm > 0 ? 1 / norm : 0;
      }
      for (let n = 0; n < TABLE_SIZE; n++) out[base + n] = re[n]! * norm;
      out[base + TABLE_SIZE] = out[base]!;
    }
  }
  cache.set(i, out);
  return out;
}

/** Mip level for a frequency: the most harmonics that stay below `limit` Hz. */
export function mipFor(hz: number, limit: number): number {
  for (let m = 0; m < MIP_HARMONICS.length; m++) if (MIP_HARMONICS[m]! * hz <= limit) return m;
  return MIP_HARMONICS.length - 1;
}

export const TABLE_STRIDE = STRIDE;
