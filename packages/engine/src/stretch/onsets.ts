import { fft } from '../analysis';

/**
 * Transient (onset) detection by spectral flux: the summed positive change of the
 * log-magnitude spectrum between frames, peak-picked against a moving median.
 * Returns onset positions in samples, ascending.
 */
export function detectOnsets(x: Float32Array, sampleRate: number, options: { frame?: number; hop?: number; sensitivity?: number } = {}): number[] {
  const N = options.frame ?? 1024;
  const hop = options.hop ?? 256;
  const frames = Math.max(0, Math.floor((x.length - N) / hop) + 1);
  if (frames < 3) return [];
  const window = new Float64Array(N);
  for (let i = 0; i < N; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const bins = N / 2;
  let prev = new Float64Array(bins);
  let cur = new Float64Array(bins);
  const flux = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    const o = f * hop;
    for (let i = 0; i < N; i++) {
      re[i] = x[o + i]! * window[i]!;
      im[i] = 0;
    }
    fft(re, im);
    let sum = 0;
    for (let k = 1; k < bins; k++) {
      const mag = Math.log1p(100 * Math.hypot(re[k]!, im[k]!));
      cur[k] = mag;
      const d = mag - prev[k]!;
      if (d > 0 && f > 0) sum += d;
    }
    flux[f] = sum;
    [prev, cur] = [cur, prev];
  }
  // Adaptive threshold: median of the neighbourhood plus a fraction of the global mean.
  let mean = 0;
  for (let f = 0; f < frames; f++) mean += flux[f]!;
  mean /= frames;
  const sensitivity = options.sensitivity ?? 1;
  const radius = Math.max(3, Math.round(0.1 * sampleRate / hop));
  const minGap = Math.round(0.05 * sampleRate / hop);
  const out: number[] = [];
  let last = -minGap;
  const scratch: number[] = [];
  for (let f = 1; f < frames - 1; f++) {
    const v = flux[f]!;
    if (v <= flux[f - 1]! || v < flux[f + 1]!) continue;
    scratch.length = 0;
    for (let j = Math.max(0, f - radius); j <= Math.min(frames - 1, f + radius); j++) scratch.push(flux[j]!);
    scratch.sort((a, b) => a - b);
    const median = scratch[scratch.length >> 1]!;
    if (v > median * 1.5 + (mean * 0.5) / sensitivity && f - last >= minGap) {
      out.push(refineOnset(x, f * hop, N));
      last = f;
    }
  }
  return out;
}

/** Pins an onset to the sharpest rise in short-term energy within the detecting frame. */
function refineOnset(x: Float32Array, frameStart: number, frameSize: number): number {
  const block = 64;
  const from = Math.max(block, frameStart - frameSize / 2);
  const to = Math.min(x.length - block, frameStart + frameSize);
  let best = frameStart;
  let bestRise = -Infinity;
  const energy = (o: number) => {
    let e = 1e-9;
    for (let i = o; i < o + block; i++) e += x[i]! * x[i]!;
    return e;
  };
  for (let o = from; o < to; o += 16) {
    const rise = energy(o) / energy(o - block);
    if (rise > bestRise) {
      bestRise = rise;
      best = o;
    }
  }
  return best;
}
