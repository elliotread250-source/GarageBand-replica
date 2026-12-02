import { PitchDetector } from '../pitch';

const HOP = 256;
/** Pitch-track resolution: fine enough for vibrato, cheap enough for long takes. */
const TRACK_HOP = 512;

/** Fundamental per analysis hop (0 = unvoiced), lightly median-smoothed. */
export function pitchTrack(x: Float32Array, sampleRate: number): Float32Array {
  const window = 2048;
  const det = new PitchDetector(sampleRate, window, 0.15, 60);
  const frames = Math.max(1, Math.ceil(x.length / TRACK_HOP));
  const f0 = new Float32Array(frames);
  const buf = new Float32Array(window);
  for (let f = 0; f < frames; f++) {
    const start = f * TRACK_HOP - window / 2;
    for (let i = 0; i < window; i++) buf[i] = x[start + i] ?? 0;
    const r = det.detect(buf, 0.004);
    f0[f] = r && r.clarity > 0.75 && r.hz > 50 && r.hz < 1200 ? r.hz : 0;
  }
  // Median of three removes single-frame octave slips.
  const out = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const a = f0[Math.max(0, f - 1)]!;
    const b = f0[f]!;
    const c = f0[Math.min(frames - 1, f + 1)]!;
    out[f] = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
  }
  return out;
}

/**
 * Time-domain PSOLA pitch shifting. Grains two periods long are cut at pitch marks and
 * laid down at a new spacing, which moves the pitch but not the spectral envelope, so
 * voices keep their formants. `ratioAt(sample, f0)` gives the pitch ratio wanted at
 * each grain (constant for Transpose; varying for Pitch Correction). Unvoiced
 * material passes through at its own spacing. Duration is unchanged.
 */
export function psolaShift(x: Float32Array, sampleRate: number, ratioAt: (sample: number, f0: number) => number, track = pitchTrack(x, sampleRate)): Float32Array {
  const len = x.length;
  const out = new Float32Array(len);
  const norm = new Float32Array(len);
  const f0At = (pos: number) => track[Math.min(track.length - 1, Math.max(0, Math.round(pos / TRACK_HOP)))]!;
  // Analysis marks: one per period in voiced parts (on the local peak), every HOP elsewhere.
  const marks: number[] = [];
  const periods: number[] = [];
  let pos = 0;
  while (pos < len) {
    const f0 = f0At(pos);
    if (f0 > 0) {
      const period = sampleRate / f0;
      const last = marks.length - 1;
      let best: number;
      if (last >= 0 && periods[last]! > 0) {
        // Continuing a voiced stretch: one period on, refined by similarity with the previous cycle,
        // so every mark sits at the same phase of its cycle.
        const prev = marks[last]!;
        const expected = Math.round(prev + period);
        const reach = Math.max(2, Math.round(period / 8));
        const w = Math.round(period / 2);
        best = expected;
        let bestScore = -Infinity;
        for (let d = -reach; d <= reach; d++) {
          const c = expected + d;
          if (c - w < 0 || c + w >= len) continue;
          let score = 0;
          for (let i = -w; i < w; i++) score += x[prev + i]! * x[c + i]!;
          if (score > bestScore) {
            bestScore = score;
            best = c;
          }
        }
      } else {
        // Start of a voiced stretch: the largest peak within the next period.
        best = Math.min(len - 1, Math.round(pos));
        const hi = Math.min(len - 1, Math.round(pos + period));
        for (let i = best; i <= hi; i++) if (Math.abs(x[i]!) > Math.abs(x[best]!)) best = i;
      }
      if (last >= 0 && best <= marks[last]!) best = marks[last]! + 1;
      marks.push(best);
      periods.push(period);
      pos = best + period;
    } else {
      marks.push(Math.round(pos));
      periods.push(0);
      pos += HOP;
    }
  }
  // Synthesis: walk output time, use the analysis mark nearest in time, step by period / ratio.
  let t = marks[0] ?? 0;
  let k = 0;
  while (t < len && marks.length) {
    while (k + 1 < marks.length && Math.abs(marks[k + 1]! - t) <= Math.abs(marks[k]! - t)) k++;
    const mark = marks[k]!;
    const period = periods[k]!;
    if (period > 0) {
      const ratio = Math.max(0.25, Math.min(4, ratioAt(t, sampleRate / period)));
      const half = Math.round(period);
      const at = Math.round(t);
      for (let i = -half; i < half; i++) {
        const o = at + i;
        if (o < 0 || o >= len) continue;
        const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / half);
        const s = x[mark + i] ?? 0;
        out[o] = out[o]! + s * w;
        norm[o] = norm[o]! + w;
      }
      t += period / ratio;
    } else {
      const at = Math.round(t);
      const half = HOP;
      for (let i = -half; i < half; i++) {
        const o = at + i;
        if (o < 0 || o >= len) continue;
        const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / half);
        out[o] = out[o]! + (x[o] ?? 0) * w;
        norm[o] = norm[o]! + w;
      }
      t += HOP;
    }
  }
  // Level compensation from the window overlap averaged over ~12 ms, not per sample:
  // per-sample division would flatten the grain spacing that carries the new pitch.
  const span = Math.round(sampleRate * 0.012);
  let acc = 0;
  const avg = new Float32Array(len);
  for (let i = 0; i < len + span; i++) {
    if (i < len) acc += norm[i]!;
    if (i - span >= 0) acc -= norm[i - span]!;
    const c = i - (span >> 1);
    if (c >= 0 && c < len) avg[c] = acc / span;
  }
  for (let i = 0; i < len; i++) {
    const n = avg[i]!;
    if (n > 0.05) out[i] = out[i]! / n;
  }
  return out;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

/**
 * Pitch Correction: pulls each detected note towards the nearest semitone (or the
 * nearest note of the key with Limit to Key). `amount` 0-100: 0 is off, 100 snaps at
 * once (the robotic effect); in between the correction glides in more slowly.
 */
export function correctionRatio(amount: number, key: { root: number; mode: 'major' | 'minor' } | null, reference = 440): (sample: number, f0: number) => number {
  if (amount <= 0) return () => 1;
  const scale = key ? (key.mode === 'major' ? MAJOR : MINOR).map((s) => (s + key.root) % 12) : null;
  const alpha = Math.min(1, (amount / 100) ** 2 + 0.002);
  let current = 1;
  return (_sample, f0) => {
    if (f0 <= 0) return current;
    const midi = 69 + 12 * Math.log2(f0 / reference);
    let target = Math.round(midi);
    if (scale) {
      let best = target;
      let bestDist = Infinity;
      for (let n = Math.floor(midi) - 2; n <= Math.ceil(midi) + 2; n++) {
        if (!scale.includes(((n % 12) + 12) % 12)) continue;
        const d = Math.abs(n - midi);
        if (d < bestDist) {
          bestDist = d;
          best = n;
        }
      }
      target = best;
    }
    const want = 2 ** ((target - midi) / 12);
    current += (want - current) * alpha;
    return current;
  };
}
