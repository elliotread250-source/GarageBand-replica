import { fft } from './analysis';

/**
 * Listens to a recording and writes it down: tempo and beat grid, key, chords, a bass line, the main tune and
 * a drum pattern. It is signal processing, not a trained model: a short-time spectrum, onset envelopes, a comb
 * search for the tempo, chroma and chord templates with Viterbi smoothing, harmonic-sum pitch salience for the
 * bass and the tune (tracked with Viterbi for continuity), and band onsets on a sixteenth grid for the drums.
 * Clear recordings with a steady tempo work best; it is a sketch to build on, not an exact copy.
 */

export interface TranscribedNote {
  /** Position and length in beats from bar 1 (see `origin`). */
  beat: number;
  beats: number;
  pitch: number;
  velocity: number;
}
export interface TranscribedChord {
  beat: number;
  beats: number;
  root: number;
  minor: boolean;
  symbol: string;
}
export interface Transcription {
  tempo: number;
  /** Seconds from the start of the file to bar 1, beat 1 (zero or negative: bar 1 starts at or before the file). */
  origin: number;
  bars: number;
  key: { root: number; mode: 'major' | 'minor' };
  chords: TranscribedChord[];
  melody: TranscribedNote[];
  bass: TranscribedNote[];
  /** General MIDI drum notes: 36 kick, 38 snare, 42 closed hi-hat. */
  drums: TranscribedNote[];
  /** Parts of the song with the same harmony share a letter. */
  sections: { bar: number; bars: number; label: string }[];
  seconds: number;
}

export type TranscribeProgress = (stage: 'listening' | 'tempo' | 'harmony' | 'melody' | 'drums' | 'done', fraction: number) => void;

const SR = 22050;
const N = 4096;
const HOP = 512;
const N_ONSET = 1024;
const FPS = SR / HOP;
const MIDI_LO = 24;
const MIDI_HI = 108;
const NP = MIDI_HI - MIDI_LO;
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Mono at 22.05 kHz, peak-normalised (windowed-sinc resampling). */
export function prepareMono(channels: Float32Array[], sampleRate: number): Float32Array {
  const n = channels[0]?.length ?? 0;
  const mono = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) mono[i] = mono[i]! + ch[i]! / channels.length;
  let out: Float32Array;
  if (sampleRate === SR) out = mono;
  else {
    const ratio = sampleRate / SR;
    const cutoff = Math.min(1, SR / sampleRate) * 0.92;
    const len = Math.floor(n / ratio);
    out = new Float32Array(len);
    const half = 12;
    for (let i = 0; i < len; i++) {
      const c = i * ratio;
      const base = Math.floor(c);
      let sum = 0;
      for (let j = base - half + 1; j <= base + half; j++) {
        if (j < 0 || j >= n) continue;
        const d = c - j;
        const x = Math.PI * d * cutoff;
        const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(x) / x;
        const w = 0.5 + 0.5 * Math.cos((Math.PI * d) / half);
        sum += mono[j]! * sinc * w * cutoff;
      }
      out[i] = sum;
    }
  }
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]!));
  if (peak > 0) for (let i = 0; i < out.length; i++) out[i] = out[i]! / peak;
  return out;
}

interface Frames {
  count: number;
  /** Compressed semitone spectrum, MIDI 24..107 per frame. */
  pitch: Float32Array;
  flux: Float32Array;
  low: Float32Array;
  mid: Float32Array;
  high: Float32Array;
  energy: Float32Array;
  /** Spectral flux (rises in linear magnitude) of the kick, snare and hi-hat bands and of everything. */
  lowF: Float32Array;
  midF: Float32Array;
  highF: Float32Array;
  allF: Float32Array;
  /** Spectral flatness of the snare band (noise near 1, pitched notes near 0) and of the hi-hat band. */
  midFlat: Float32Array;
  highFlat: Float32Array;
}

/** Seconds of a frame's centre. */
const frameTime = (f: number) => (f * HOP + N / 2) / SR;

function analyseFrames(x: Float32Array, progress?: TranscribeProgress): Frames {
  const count = Math.max(1, Math.floor((x.length - N) / HOP) + 1);
  const pitch = new Float32Array(count * NP);
  const flux = new Float32Array(count);
  const low = new Float32Array(count);
  const mid = new Float32Array(count);
  const high = new Float32Array(count);
  const energy = new Float32Array(count);
  const lowF = new Float32Array(count);
  const midF = new Float32Array(count);
  const highF = new Float32Array(count);
  const allF = new Float32Array(count);
  const midFlat = new Float32Array(count);
  const highFlat = new Float32Array(count);
  const prevA = new Float64Array(N_ONSET / 2 + 1);
  const win = new Float64Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const winO = new Float64Array(N_ONSET).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_ONSET));
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const ro = new Float64Array(N_ONSET);
  const io = new Float64Array(N_ONSET);
  const mag = new Float64Array(N / 2 + 1);
  const prevO = new Float64Array(N_ONSET / 2 + 1);
  const binHz = SR / N;
  const binHzO = SR / N_ONSET;
  // Bin ranges of each semitone.
  const lo = new Int32Array(NP);
  const hi = new Int32Array(NP);
  for (let k = 0; k < NP; k++) {
    const m = MIDI_LO + k;
    lo[k] = Math.max(1, Math.round(hz(m - 0.5) / binHz));
    hi[k] = Math.max(lo[k]!, Math.round(hz(m + 0.5) / binHz));
  }
  const band = (a: number, b: number) => [Math.max(1, Math.round(a / binHzO)), Math.min(N_ONSET / 2, Math.round(b / binHzO))] as const;
  const [l0, l1] = band(35, 130);
  const [m0, m1] = band(1500, 5000);
  const [m2, m3] = band(150, 280);
  const [h0, h1] = band(6500, 10500);
  const [f1] = [Math.round(8000 / binHzO)];
  const scale = 1 / (N / 4);
  const scaleO = 1 / (N_ONSET / 4);
  for (let f = 0; f < count; f++) {
    const s = f * HOP;
    for (let i = 0; i < N; i++) {
      re[i] = (x[s + i] ?? 0) * win[i]!;
      im[i] = 0;
    }
    fft(re, im);
    for (let b = 0; b <= N / 2; b++) mag[b] = Math.hypot(re[b]!, im[b]!) * scale;
    const row = f * NP;
    for (let k = 0; k < NP; k++) {
      let m = 0;
      if (hi[k] === lo[k]) {
        // Below one bin per semitone: read the spectrum at the semitone's own frequency.
        const pos = hz(MIDI_LO + k) / binHz;
        const b0 = Math.floor(pos);
        const t = pos - b0;
        m = mag[b0]! * (1 - t) + mag[b0 + 1]! * t;
      } else for (let b = lo[k]!; b <= hi[k]!; b++) m = Math.max(m, mag[b]!);
      pitch[row + k] = Math.log1p(60 * m);
    }
    // A shorter window, centred on the same moment, for sharp onsets.
    const so = s + N / 2 - N_ONSET / 2;
    for (let i = 0; i < N_ONSET; i++) {
      ro[i] = (x[so + i] ?? 0) * winO[i]!;
      io[i] = 0;
    }
    fft(ro, io);
    let fl = 0;
    let e = 0;
    let bl = 0;
    let bm = 0;
    let bh = 0;
    let fL = 0;
    let fM = 0;
    let fH = 0;
    let fA = 0;
    let mLog = 0;
    let mSum = 0;
    let hLog = 0;
    let hSum = 0;
    for (let b = 1; b <= N_ONSET / 2; b++) {
      const a = Math.hypot(ro[b]!, io[b]!) * scaleO;
      const p = a * a;
      const lg = Math.log1p(100 * a);
      if (b <= f1) fl += Math.max(0, lg - prevO[b]!);
      prevO[b] = lg;
      const up = Math.max(0, a - prevA[b]!);
      prevA[b] = a;
      fA += up;
      if (b >= l0 && b <= l1) fL += up;
      if (b >= m0 && b <= m1) {
        fM += up;
        mLog += Math.log(a + 1e-7);
        mSum += a + 1e-7;
      }
      if (b >= h0 && b <= h1) {
        fH += up;
        hLog += Math.log(a + 1e-7);
        hSum += a + 1e-7;
      }
      e += p;
      if (b >= l0 && b <= l1) bl += p;
      if ((b >= m0 && b <= m1) || (b >= m2 && b <= m3)) bm += p;
      if (b >= h0 && b <= h1) bh += p;
    }
    flux[f] = fl;
    energy[f] = e;
    lowF[f] = fL;
    midF[f] = fM;
    highF[f] = fH;
    allF[f] = fA;
    midFlat[f] = Math.exp(mLog / (m1 - m0 + 1)) / (mSum / (m1 - m0 + 1));
    highFlat[f] = Math.exp(hLog / (h1 - h0 + 1)) / (hSum / (h1 - h0 + 1));
    low[f] = Math.log10(1e-9 + bl);
    mid[f] = Math.log10(1e-9 + bm);
    high[f] = Math.log10(1e-9 + bh);
    if (progress && f % 400 === 0) progress('listening', f / count);
  }
  return { count, pitch, flux, low, mid, high, energy, lowF, midF, highF, allF, midFlat, highFlat };
}

function detrend(o: Float32Array, radius = 16): Float32Array {
  const out = new Float32Array(o.length);
  let sum = 0;
  let n = 0;
  const q: number[] = [];
  for (let i = 0; i < o.length + radius; i++) {
    if (i < o.length) {
      sum += o[i]!;
      n++;
      q.push(o[i]!);
    }
    if (q.length > 2 * radius + 1) {
      sum -= q.shift()!;
      n--;
    }
    const c = i - radius;
    if (c >= 0 && c < o.length) out[c] = Math.max(0, o[c]! - sum / n);
  }
  return out;
}

function percentile(a: ArrayLike<number>, p: number): number {
  const s = Array.from(a).sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))]! : 0;
}

const interp = (o: Float32Array, t: number) => {
  const i = Math.floor(t);
  if (i < 0 || i >= o.length - 1) return 0;
  const f = t - i;
  return o[i]! * (1 - f) + o[i + 1]! * f;
};

/** Tempo (BPM) and the frame of one beat, by a comb search over the onset envelope. */
export function findTempo(o: Float32Array, range: [number, number] = [60, 190]): { bpm: number; phase: number; period: number } {
  let best = { score: -1, bpm: 120, phase: 0, period: (60 * FPS) / 120 };
  const search = (from: number, to: number, step: number, phaseStep: number, prior: boolean) => {
    for (let bpm = from; bpm <= to + 1e-9; bpm += step) {
      const period = (60 * FPS) / bpm;
      const beats = Math.floor((o.length - 1) / period);
      if (beats < 4) continue;
      for (let phase = 0; phase < period; phase += phaseStep) {
        let s = 0;
        let n = 0;
        for (let t = phase; t < o.length - 1; t += period) {
          s += interp(o, t);
          n++;
        }
        // Off-beats count against a candidate, so a half-speed or double-speed grid scores lower.
        let off = 0;
        for (let t = phase + period / 2; t < o.length - 1; t += period) off += interp(o, t);
        const raw = (s - 0.35 * off) / Math.max(1, n);
        const weight = prior ? Math.exp(-0.5 * Math.pow(Math.log2(bpm / 112) / 0.75, 2)) : 1;
        const score = raw * weight;
        if (score > best.score) best = { score, bpm, phase, period };
      }
    }
  };
  search(range[0], range[1], 0.5, 1, true);
  const coarse = best;
  best = { ...best, score: -1 };
  search(Math.max(range[0], coarse.bpm - 0.6), Math.min(range[1], coarse.bpm + 0.6), 0.02, 0.25, false);
  return { bpm: best.bpm, phase: best.phase, period: best.period };
}

/** Least-squares fit of the beat grid to the onset peaks near each predicted beat. */
function refineGrid(o: Float32Array, phase: number, period: number): { phase: number; period: number } {
  const pts: [number, number][] = [];
  const strong = percentile(o, 0.8);
  for (let k = 0, t = phase; t < o.length - 2; k++, t += period) {
    const w = Math.max(2, Math.round(period / 8));
    let bi = -1;
    let bv = strong;
    for (let i = Math.max(1, Math.round(t) - w); i <= Math.min(o.length - 2, Math.round(t) + w); i++) {
      if (o[i]! > bv && o[i]! >= o[i - 1]! && o[i]! >= o[i + 1]!) {
        bv = o[i]!;
        bi = i;
      }
    }
    if (bi >= 0) {
      // Sub-frame peak position.
      const a = o[bi - 1]!;
      const b = o[bi]!;
      const c = o[bi + 1]!;
      const d = a - 2 * b + c;
      pts.push([k, bi + (d !== 0 ? (0.5 * (a - c)) / d : 0)]);
    }
  }
  if (pts.length < 8) return { phase, period };
  let fit = { a: phase, b: period };
  let use = pts;
  for (let iter = 0; iter < 3; iter++) {
    const n = use.length;
    const sx = use.reduce((s, p) => s + p[0], 0);
    const sy = use.reduce((s, p) => s + p[1], 0);
    const sxx = use.reduce((s, p) => s + p[0] * p[0], 0);
    const sxy = use.reduce((s, p) => s + p[0] * p[1], 0);
    const b = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    const a = (sy - b * sx) / n;
    if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(b - period) > period * 0.03) break;
    fit = { a, b };
    const res = use.map((p) => Math.abs(p[1] - (a + b * p[0])));
    const sd = Math.sqrt(res.reduce((s, r) => s + r * r, 0) / n) || 1;
    const kept = use.filter((_, i) => res[i]! <= 2 * sd);
    if (kept.length < 8 || kept.length === use.length) break;
    use = kept;
  }
  return { phase: ((fit.a % fit.b) + fit.b) % fit.b, period: fit.b };
}

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlate(a: number[], b: number[]): number {
  const ma = a.reduce((s, x) => s + x, 0) / a.length;
  const mb = b.reduce((s, x) => s + x, 0) / b.length;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i]! - ma) * (b[i]! - mb);
    da += (a[i]! - ma) ** 2;
    db += (b[i]! - mb) ** 2;
  }
  return num / Math.sqrt(da * db || 1);
}

/** Krumhansl-Schmuckler key finding on a chroma vector. */
export function findKey(chroma: number[]): { root: number; mode: 'major' | 'minor' } {
  let best = { root: 0, mode: 'major' as 'major' | 'minor', r: -2 };
  for (let root = 0; root < 12; root++) {
    const rotated = chroma.map((_, i) => chroma[(i + root) % 12]!);
    const maj = correlate(rotated, MAJOR_PROFILE);
    const min = correlate(rotated, MINOR_PROFILE);
    if (maj > best.r) best = { root, mode: 'major', r: maj };
    if (min > best.r) best = { root, mode: 'minor', r: min };
  }
  return { root: best.root, mode: best.mode };
}

const cosine = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let d = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    d += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return d / Math.sqrt(na * nb || 1);
};

const HARMONICS = [0, 12, 19, 24, 28, 31, 34, 36];
const H_WEIGHTS = [1, 0.8, 0.64, 0.51, 0.41, 0.33, 0.26, 0.21];

/** Writes down a recording. Channels at any sample rate. */
export function transcribe(channels: Float32Array[], sampleRate: number, progress?: TranscribeProgress): Transcription {
  const x = prepareMono(channels, sampleRate);
  const seconds = x.length / SR;
  if (seconds < 4) throw new Error('The recording is too short to find a beat (it needs at least four seconds).');
  const fr = analyseFrames(x, progress);
  progress?.('tempo', 0);

  // ----------------------------------------------------------------------------------------------- tempo and grid
  const env = detrend(fr.flux);
  const envMax = percentile(env, 0.98) || 1;
  for (let i = 0; i < env.length; i++) env[i] = Math.min(1.5, env[i]! / envMax);
  const lowOn = fr.lowF;
  const midOn = fr.midF;
  const highOn = fr.highF;
  // Kicks and snares carry the beat; the full-band flux carries everything else.
  const beatEnv = new Float32Array(env.length);
  const lowMax = percentile(lowOn, 0.98) || 1;
  const midMax = percentile(midOn, 0.98) || 1;
  for (let i = 0; i < env.length; i++) beatEnv[i] = env[i]! + 0.5 * Math.min(1.5, lowOn[i]! / lowMax) + 0.3 * Math.min(1.5, midOn[i]! / midMax);
  const tempo0 = findTempo(beatEnv);
  const grid = refineGrid(beatEnv, tempo0.phase, tempo0.period);
  let bpm = (60 * FPS) / grid.period;
  // Whole-number tempos are by far the most common; snap when the grid is that close.
  if (Math.abs(bpm - Math.round(bpm)) < 0.15) bpm = Math.round(bpm);
  const beatSec = 60 / bpm;
  const firstBeatSec = frameTime(grid.phase) - Math.floor(frameTime(grid.phase) / beatSec) * beatSec;
  const beatCount = Math.floor((seconds - firstBeatSec) / beatSec);
  const beatTimes = Array.from({ length: beatCount + 1 }, (_, k) => firstBeatSec + k * beatSec);
  const frameOf = (t: number) => (t * SR - N / 2) / HOP;
  progress?.('tempo', 0.6);

  // Beat-synchronous semitone spectrum.
  const beatPitch: Float32Array[] = [];
  const beatEnergy: number[] = [];
  for (let k = 0; k < beatCount; k++) {
    const a = Math.max(0, Math.ceil(frameOf(beatTimes[k]!)));
    const b = Math.min(fr.count, Math.ceil(frameOf(beatTimes[k + 1]!)));
    const acc = new Float32Array(NP);
    let e = 0;
    for (let f = a; f < b; f++) {
      for (let j = 0; j < NP; j++) acc[j] = acc[j]! + fr.pitch[f * NP + j]!;
      e += fr.energy[f]!;
    }
    const n = Math.max(1, b - a);
    for (let j = 0; j < NP; j++) acc[j] = acc[j]! / n;
    beatPitch.push(acc);
    beatEnergy.push(e / n);
  }
  const chromaOf = (p: Float32Array, from: number, to: number) => {
    const c = new Array<number>(12).fill(0);
    for (let m = from; m <= to; m++) c[m % 12] = c[m % 12]! + p[m - MIDI_LO]!;
    return c;
  };
  const beatChroma = beatPitch.map((p) => chromaOf(p, 48, 95));
  const loudBeat = percentile(beatEnergy, 0.9) * 0.02;

  // Downbeats: chord changes and kicks land on beat 1.
  const change = beatChroma.map((c, k) => (k === 0 ? 0 : 1 - cosine(c, beatChroma[k - 1]!)));
  const kickAt = beatTimes.map((t) => {
    const f = Math.round(frameOf(t));
    let m = 0;
    for (let i = f - 2; i <= f + 2; i++) m = Math.max(m, lowOn[i] ?? 0);
    return m;
  });
  const snareAt = beatTimes.map((t) => {
    const f = Math.round(frameOf(t));
    let m = 0;
    for (let i = f - 2; i <= f + 2; i++) m = Math.max(m, midOn[i] ?? 0);
    return m;
  });
  const norm = (a: number[]) => {
    const p = percentile(a, 0.95) || 1;
    return a.map((v) => Math.min(1.5, v / p));
  };
  const ch = norm(change);
  const kk = norm(kickAt);
  const sn = norm(snareAt);
  let downPhase = 0;
  let downScore = -Infinity;
  for (let p = 0; p < 4; p++) {
    let s = 0;
    let n = 0;
    for (let k = p; k < beatCount; k += 4) {
      s += ch[k]! + 0.5 * kk[k]! - 0.4 * sn[k]! + 0.2 * (kk[k + 2] ?? 0) - 0.2 * (sn[k + 2] ?? 0);
      n++;
    }
    if (n && s / n > downScore) {
      downScore = s / n;
      downPhase = p;
    }
  }
  const firstDown = firstBeatSec + downPhase * beatSec;
  const barSec = 4 * beatSec;
  const origin = firstDown - Math.ceil(firstDown / barSec - 1e-6) * barSec;
  const beatOf = (t: number) => (t - origin) / beatSec;
  // Beat k of the grid is beat number (k + offset) from bar 1.
  const beatOffset = Math.round(beatOf(firstBeatSec));
  const bars = Math.ceil(beatOf(seconds) / 4);
  progress?.('harmony', 0);

  // ----------------------------------------------------------------------------------------------- key and chords
  const total = new Array<number>(12).fill(0);
  beatChroma.forEach((c, k) => {
    if (beatEnergy[k]! > loudBeat) for (let i = 0; i < 12; i++) total[i] = total[i]! + c[i]!;
  });
  const key = findKey(total);
  const scale = (key.mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10]).map((s) => (s + key.root) % 12);
  const templates: { root: number; minor: boolean; tones: number[]; t: number[] }[] = [];
  for (let root = 0; root < 12; root++)
    for (const minor of [false, true]) {
      const tones = [root, (root + (minor ? 3 : 4)) % 12, (root + 7) % 12];
      const t = new Array<number>(12).fill(0);
      t[tones[0]!] = 1;
      t[tones[1]!] = 0.85;
      t[tones[2]!] = 0.8;
      templates.push({ root, minor, tones, t });
    }
  const bassSal = (p: Float32Array, m: number) => p[m - MIDI_LO]! + 0.6 * (p[m + 12 - MIDI_LO] ?? 0) + 0.4 * (p[m + 19 - MIDI_LO] ?? 0) + 0.3 * (p[m + 24 - MIDI_LO] ?? 0);
  const beatBass = beatPitch.map((p) => {
    const c = new Array<number>(12).fill(0);
    for (let m = 28; m <= 52; m++) c[m % 12] = Math.max(c[m % 12]!, bassSal(p, m));
    const mx = Math.max(...c) || 1;
    return c.map((v) => v / mx);
  });
  const S = templates.length + 1; // the last state is "no chord"
  const emit = (k: number, s: number) => {
    const quiet = beatEnergy[k]! < loudBeat;
    if (s === templates.length) return quiet ? 1 : 0.2;
    if (quiet) return 0;
    const tp = templates[s]!;
    const c = beatChroma[k]!;
    const mx = Math.max(...c) || 1;
    return cosine(c.map((v) => v / mx), tp.t) + 0.25 * (beatBass[k]![tp.root]! - 0.5) + (tp.tones.every((x) => scale.includes(x)) ? 0.06 : 0);
  };
  const score = new Float64Array(beatCount * S);
  const back = new Int32Array(beatCount * S);
  for (let s = 0; s < S; s++) score[s] = emit(0, s);
  for (let k = 1; k < beatCount; k++) {
    const pos = (((k + beatOffset) % 4) + 4) % 4;
    const changeCost = pos === 0 ? 0.12 : pos === 2 ? 0.22 : 0.45;
    let bestPrev = 0;
    for (let s = 1; s < S; s++) if (score[(k - 1) * S + s]! > score[(k - 1) * S + bestPrev]!) bestPrev = s;
    for (let s = 0; s < S; s++) {
      const stay = score[(k - 1) * S + s]!;
      const move = score[(k - 1) * S + bestPrev]! - changeCost;
      const [v, from] = stay >= move ? [stay, s] : [move, bestPrev];
      score[k * S + s] = v + emit(k, s);
      back[k * S + s] = from;
    }
  }
  const path = new Int32Array(beatCount);
  if (beatCount > 0) {
    let s = 0;
    for (let i = 1; i < S; i++) if (score[(beatCount - 1) * S + i]! > score[(beatCount - 1) * S + s]!) s = i;
    for (let k = beatCount - 1; k >= 0; k--) {
      path[k] = s;
      s = back[k * S + s]!;
    }
  }
  const chords: TranscribedChord[] = [];
  for (let k = 0; k < beatCount; k++) {
    const s = path[k]!;
    const beat = k + beatOffset;
    const last = chords[chords.length - 1];
    if (s === templates.length) continue;
    const tp = templates[s]!;
    if (last && last.root === tp.root && last.minor === tp.minor && last.beat + last.beats === beat) last.beats += 1;
    else chords.push({ beat, beats: 1, root: tp.root, minor: tp.minor, symbol: NAMES[tp.root]! + (tp.minor ? 'm' : '') });
  }
  const chordAt = (beat: number) => chords.find((c) => beat >= c.beat && beat < c.beat + c.beats);
  progress?.('harmony', 1);

  // ----------------------------------------------------------------------------------------------- bass
  const bass: TranscribedNote[] = [];
  const lowMaxAbs = percentile(fr.low, 0.95);
  for (let e = 0; e < beatCount * 2; e++) {
    const t0 = firstBeatSec + (e * beatSec) / 2;
    const a = Math.max(0, Math.ceil(frameOf(t0)));
    const b = Math.min(fr.count, Math.ceil(frameOf(t0 + beatSec / 2)));
    if (b <= a) continue;
    let lowE = 0;
    let onset = 0;
    for (let f = a; f < b; f++) lowE += fr.low[f]!;
    lowE /= b - a;
    for (let f = a - 1; f <= a + 2; f++) onset = Math.max(onset, lowOn[f] ?? 0);
    if (lowE < lowMaxAbs - 1.6) continue; // quieter than the loud bass by 16 dB: a rest
    const acc = new Float32Array(NP);
    for (let f = a; f < b; f++) for (let j = 0; j < NP; j++) acc[j] = acc[j]! + fr.pitch[f * NP + j]!;
    const beat = e / 2 + beatOffset;
    const chord = chordAt(Math.floor(beat));
    const tones = chord ? [chord.root, (chord.root + (chord.minor ? 3 : 4)) % 12, (chord.root + 7) % 12] : [];
    let bestM = -1;
    let bestV = -Infinity;
    let maxV = 0;
    for (let m = 28; m <= 50; m++) {
      const v0 = bassSal(acc, m) / (b - a);
      maxV = Math.max(maxV, v0);
      const v = v0 * (tones.includes(m % 12) ? 1.15 : 1) * (m % 12 === chord?.root ? 1.1 : 1);
      if (v > bestV) {
        bestV = v;
        bestM = m;
      }
    }
    if (bestM < 0 || maxV < 0.05) continue;
    const prev = bass[bass.length - 1];
    const strike = onset > (lowMax || 1) * 0.35;
    if (prev && prev.pitch === bestM && Math.abs(prev.beat + prev.beats - beat) < 1e-6 && !strike) prev.beats += 0.5;
    else bass.push({ beat, beats: 0.5, pitch: bestM, velocity: Math.round(Math.max(55, Math.min(115, 70 + 25 * (lowE - lowMaxAbs + 1)))) });
  }
  progress?.('melody', 0);

  // ----------------------------------------------------------------------------------------------- melody
  const M_LO = 55;
  const M_HI = 88;
  const MS = M_HI - M_LO + 1;
  const sal = new Float32Array(fr.count * MS);
  for (let f = 0; f < fr.count; f++) {
    const row = f * NP;
    for (let i = 0; i < MS; i++) {
      const m = M_LO + i;
      let v = 0;
      for (let h = 0; h < HARMONICS.length; h++) {
        const j = m + HARMONICS[h]! - MIDI_LO;
        if (j >= NP) break;
        v += H_WEIGHTS[h]! * fr.pitch[row + j]!;
      }
      // A slight lean to the top of the texture, where tunes usually sit.
      sal[f * MS + i] = v * (1 + 0.004 * i);
    }
  }
  const salRef = percentile(sal.filter((_, i) => i % MS === 0 || i % 7 === 0), 0.995) || 1;
  // Viterbi over pitches plus silence, preferring small steps.
  const U = MS;
  const MSU = MS + 1;
  const vs = new Float32Array(MSU);
  const nv = new Float32Array(MSU);
  const mback = new Uint8Array(fr.count * MSU);
  const frameMax = new Float32Array(fr.count);
  for (let f = 0; f < fr.count; f++) {
    let m = 0;
    for (let i = 0; i < MS; i++) m = Math.max(m, sal[f * MS + i]!);
    frameMax[f] = m;
  }
  const voiceFloor = percentile(frameMax, 0.5) * 0.75;
  const emitM = (f: number, s: number) => {
    if (s === U) return 0.55;
    const v = sal[f * MS + s]!;
    // Only the strongest pitch of a frame (or one close to it) can be the tune.
    if (v < frameMax[f]! * 0.82 || frameMax[f]! < voiceFloor) return 0;
    return Math.min(1.4, v / salRef) + 0.35;
  };
  for (let s = 0; s < MSU; s++) vs[s] = emitM(0, s);
  for (let f = 1; f < fr.count; f++) {
    for (let s = 0; s < MSU; s++) {
      let best = -Infinity;
      let arg = 0;
      for (let p = 0; p < MSU; p++) {
        let cost: number;
        if (p === U && s === U) cost = 0;
        else if (p === U || s === U) cost = 0.25;
        else {
          const d = Math.abs(p - s);
          cost = d === 0 ? 0 : 0.12 + 0.025 * Math.min(d, 12);
        }
        const v = vs[p]! - cost;
        if (v > best) {
          best = v;
          arg = p;
        }
      }
      nv[s] = best + emitM(f, s);
      mback[f * MSU + s] = arg;
    }
    // Keep numbers small.
    let mx = -Infinity;
    for (let s = 0; s < MSU; s++) mx = Math.max(mx, nv[s]!);
    for (let s = 0; s < MSU; s++) vs[s] = nv[s]! - mx;
    if (progress && f % 1000 === 0) progress('melody', f / fr.count);
  }
  const mpath = new Uint8Array(fr.count);
  {
    let s = 0;
    for (let i = 1; i < MSU; i++) if (vs[i]! > vs[s]!) s = i;
    for (let f = fr.count - 1; f >= 0; f--) {
      mpath[f] = s;
      s = mback[f * MSU + s]!;
    }
  }
  const melody: TranscribedNote[] = [];
  const envStrong = percentile(env, 0.85);
  let startF = -1;
  const flush = (endF: number) => {
    if (startF < 0) return;
    const s = mpath[startF]!;
    const b0 = beatOf(frameTime(startF));
    const b1 = beatOf(frameTime(endF));
    if (b1 - b0 >= 0.2) {
      let v = 0;
      for (let f = startF; f < endF; f++) v += sal[f * MS + s]!;
      v /= Math.max(1, endF - startF);
      const beat = Math.max(0, Math.round(b0 * 4) / 4);
      const beats = Math.max(0.25, Math.round((b1 - b0) * 4) / 4);
      const prev = melody[melody.length - 1];
      if (prev && prev.beat + prev.beats > beat) prev.beats = Math.max(0.25, beat - prev.beat);
      if (!prev || prev.beat < beat) melody.push({ beat, beats, pitch: M_LO + s, velocity: Math.round(Math.max(60, Math.min(112, 60 + 50 * (v / salRef)))) });
    }
    startF = -1;
  };
  for (let f = 0; f < fr.count; f++) {
    const s = mpath[f]!;
    if (s === U) {
      flush(f);
      continue;
    }
    if (startF >= 0 && (mpath[startF] !== s || (env[f]! > envStrong && f - startF > 4 && sal[f * MS + s]! > sal[(f - 1) * MS + s]! * 1.08))) flush(f);
    if (startF < 0) startF = f;
  }
  flush(fr.count);
  progress?.('drums', 0);

  // ----------------------------------------------------------------------------------------------- drums
  const drums: TranscribedNote[] = [];
  const steps = bars * 16;
  const strength = (on: Float32Array) => {
    const out = new Float32Array(steps);
    for (let st = 0; st < steps; st++) {
      const t = origin + (st / 4) * beatSec;
      const f = Math.round(frameOf(t));
      let m = 0;
      for (let i = f - 1; i <= f + 1; i++) m = Math.max(m, on[i] ?? 0);
      out[st] = m;
    }
    return out;
  };
  // Drums are percussive: a kick's low end dies away within a sixth of a second (a bass note holds on), and
  // snares and hi-hats are noise (flat spectra) where pitched notes have peaks.
  const flatW = (v: number) => Math.max(0, Math.min(1, (v - 0.3) / 0.3));
  const kickOn = new Float32Array(lowOn.length);
  const snareOn = new Float32Array(midOn.length);
  const hatOn = new Float32Array(highOn.length);
  for (let i = 0; i < lowOn.length; i++) {
    const peak = Math.max(fr.low[i]!, fr.low[i + 1] ?? -9, fr.low[i + 2] ?? -9);
    const drop = (fr.low[i + 7] ?? fr.low[fr.count - 1]!) - peak;
    kickOn[i] = lowOn[i]! * Math.max(0, Math.min(1, (-drop - 0.25) / 0.45));
    const noisy = Math.max(flatW(fr.midFlat[i]!), flatW(fr.midFlat[i + 1] ?? 0));
    snareOn[i] = midOn[i]! * noisy;
    // The top band rising more than the snare's noise does there.
    hatOn[i] = Math.max(0, highOn[i]! - 0.8 * midOn[i]!) * Math.max(flatW(fr.highFlat[i]!), flatW(fr.highFlat[i + 1] ?? 0));
  }
  const allOn = strength(fr.allF);
  const allRef = percentile(allOn, 0.9) || 1;
  const parts: [number, Float32Array][] = [[36, strength(kickOn)], [38, strength(snareOn)], [42, strength(hatOn)]];
  for (const [pitch, st] of parts) {
    // Only instruments locked to the grid are drums: compare with points halfway between sixteenths.
    const offGrid = new Float32Array(steps);
    for (let s = 0; s < steps; s++) {
      const f = Math.round(frameOf(origin + ((s + 0.5) / 4) * beatSec));
      offGrid[s] = pitch === 36 ? kickOn[f] ?? 0 : pitch === 38 ? snareOn[f] ?? 0 : hatOn[f] ?? 0;
    }
    const onMean = percentile(st, 0.9);
    const offMean = percentile(offGrid, 0.9);
    // A drum is there when its band carries a real share of the attacks, on the grid.
    if (onMean <= 0 || onMean < offMean * 1.6 || onMean < allRef * (pitch === 42 ? 0.03 : 0.1)) continue;
    const ref = percentile(st.filter((v) => v > 0), 0.9) || 1;
    const hits = st.map((v) => Math.min(1.5, v / ref));
    for (let bar = 0; bar < bars; bar++) {
      const before = drums.length;
      for (let s = 0; s < 16; s++) {
        let sum = 0;
        let n = 0;
        for (let b = Math.max(0, bar - 3); b <= Math.min(bars - 1, bar + 3); b++) {
          sum += hits[b * 16 + s]! > 0.45 ? 1 : 0;
          n++;
        }
        const own = hits[bar * 16 + s]!;
        // A step that repeats in the bars around it, or a strong one-off hit (a fill).
        if ((sum / n >= 0.5 && own > 0.2) || own > 1.1) drums.push({ beat: bar * 4 + s / 4, beats: 0.25, pitch, velocity: Math.round(Math.max(50, Math.min(120, 70 + 40 * Math.min(1, own)))) });
      }
      // Hi-hats keep time: a bar with most of its eighths (or sixteenths) has them all, including the ones a
      // snare hid.
      if (pitch === 42) {
        const got = drums.slice(before).map((d) => Math.round((d.beat - bar * 4) * 4));
        for (const div of [2, 1]) {
          const slots = Array.from({ length: 16 / div }, (_, i) => i * div);
          const have = slots.filter((x) => got.includes(x)).length;
          if (have >= slots.length * 0.6 && have < slots.length && (div === 2 || have >= 11)) {
            for (const x of slots) if (!got.includes(x)) drums.push({ beat: bar * 4 + x / 4, beats: 0.25, pitch, velocity: 72 });
            break;
          }
        }
      }
    }
  }
  drums.sort((a, b) => a.beat - b.beat || a.pitch - b.pitch);

  // ----------------------------------------------------------------------------------------------- sections
  const sections: Transcription['sections'] = [];
  const block = 4;
  const centroids: { label: string; c: number[]; e: number }[] = [];
  for (let bar = 0; bar < bars; bar += block) {
    const c = new Array<number>(12).fill(0);
    let e = 0;
    let n = 0;
    for (let k = 0; k < beatCount; k++) {
      const b = Math.floor((k + beatOffset) / 4);
      if (b < bar || b >= bar + block) continue;
      beatChroma[k]!.forEach((v, i) => (c[i] = c[i]! + v));
      e += beatEnergy[k]!;
      n++;
    }
    if (!n) continue;
    e /= n;
    const match = centroids.find((x) => cosine(x.c, c) > 0.97 && Math.abs(Math.log10((e + 1e-9) / (x.e + 1e-9))) < 0.35);
    const label = match?.label ?? String.fromCharCode(65 + Math.min(25, centroids.length));
    if (!match) centroids.push({ label, c, e });
    const prev = sections[sections.length - 1];
    if (prev && prev.label === label && prev.bar + prev.bars === bar) prev.bars += Math.min(block, bars - bar);
    else sections.push({ bar, bars: Math.min(block, bars - bar), label });
  }
  progress?.('done', 1);
  return { tempo: Math.round(bpm * 100) / 100, origin, bars, key, chords, melody, bass, drums, sections, seconds };
}
