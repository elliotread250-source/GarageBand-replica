/**
 * WSOLA time-stretching driven by a time map. `map(outSample)` gives the source
 * position (in samples) that output sample should come from; it must be
 * non-decreasing. Frames are overlap-added with a Hann window; each frame is shifted
 * within a small tolerance to best continue the previous one (waveform similarity),
 * except at transients, which are placed exactly so attacks stay sharp.
 */
export interface StretchOptions {
  frame?: number;
  /** Search tolerance in samples. */
  tolerance?: number;
  /** Source positions of transients (from detectOnsets). */
  transients?: readonly number[];
}

const ATTACK_SECONDS = 0.012;
const FADE = 96;

/**
 * Stretches with transients kept intact: the source is cut at each transient, the
 * first 12 ms after it are copied unstretched to exactly where the map puts the
 * transient, and only the material between attacks is stretched.
 */
export function stretchByMap(source: readonly Float32Array[], outLength: number, map: (outSample: number) => number, options: StretchOptions & { sampleRate?: number } = {}): Float32Array[] {
  const transients = options.transients ?? [];
  if (transients.length === 0) return stretchFrames(source, outLength, map, options);
  const len = source[0]?.length ?? 0;
  const channels = source.length;
  const inverse = (a: number): number => {
    let lo = 0;
    let hi = outLength;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (map(mid) < a) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const cuts: { a: number; o: number }[] = [];
  for (const a of transients) {
    const o = inverse(a);
    if (o <= 0 || o >= outLength) continue;
    if (cuts.length && (o <= cuts[cuts.length - 1]!.o + FADE * 2 || a <= cuts[cuts.length - 1]!.a)) continue;
    cuts.push({ a, o });
  }
  const out = Array.from({ length: channels }, () => new Float32Array(outLength));
  const attack = Math.round(ATTACK_SECONDS * (options.sampleRate ?? 44100));
  const bounds = [{ a: Math.round(map(0)), o: 0 }, ...cuts, { a: Math.round(map(outLength)), o: outLength }];
  for (let k = 0; k < bounds.length - 1; k++) {
    const { a: a0, o: o0 } = bounds[k]!;
    const o1 = bounds[k + 1]!.o;
    const isAttack = k > 0;
    const copy = isAttack ? Math.min(attack, o1 - o0) : 0;
    // Attack: straight copy, so the transient is not smeared or doubled.
    for (let i = 0; i < copy; i++) for (let c = 0; c < channels; c++) out[c]![o0 + i] = source[c]![a0 + i] ?? 0;
    const restStart = o0 + copy;
    if (restStart >= o1) continue;
    // The rest: stretched, starting FADE samples early to crossfade out of the attack.
    const xf = isAttack ? Math.min(FADE, copy) : 0;
    const from = restStart - xf;
    const sub = stretchFrames(source, o1 - from, (n) => Math.min(len - 1, map(from + n)), options);
    for (let i = 0; i < o1 - from; i++) {
      const o = from + i;
      const w = i < xf ? i / xf : 1;
      for (let c = 0; c < channels; c++) out[c]![o] = out[c]![o]! * (1 - w) + sub[c]![i]! * w;
    }
  }
  return out;
}

function stretchFrames(source: readonly Float32Array[], outLength: number, map: (outSample: number) => number, options: StretchOptions = {}): Float32Array[] {
  const N = options.frame ?? 1024;
  const hop = N / 2;
  const tol = options.tolerance ?? 256;
  const channels = source.length;
  const len = source[0]?.length ?? 0;
  const out = Array.from({ length: channels }, () => new Float32Array(outLength));
  const norm = new Float32Array(outLength);
  const window = new Float32Array(N);
  for (let i = 0; i < N; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  // Mono mix used for the similarity search.
  const mix = channels === 1 ? source[0]! : new Float32Array(len).map((_, i) => {
    let s = 0;
    for (let c = 0; c < channels; c++) s += source[c]![i]!;
    return s / channels;
  });
  let prevSrc = -1;
  for (let o = 0; o < outLength; o += hop) {
    let target = Math.round(map(o));
    let delta = 0;
    if (prevSrc >= 0) {
      // The natural continuation of the previous frame starts hop samples after it.
      const natural = prevSrc + hop;
      // Normalised similarity, with a slight preference for staying on the map.
      const score = (d: number, step: number) => {
        const s = target + d;
        let corr = 0;
        let ea = 1e-9;
        let eb = 1e-9;
        for (let i = 0; i < N / 2; i += step) {
          const a = mix[s + i]!;
          const b = mix[natural + i] ?? 0;
          corr += a * b;
          ea += a * a;
          eb += b * b;
        }
        return corr / Math.sqrt(ea * eb) - (0.02 * Math.abs(d)) / tol;
      };
      let best = -Infinity;
      for (let d = -tol; d <= tol; d += 4) {
        if (target + d < 0 || target + d + N > len) continue;
        const sc = score(d, 2);
        if (sc > best) {
          best = sc;
          delta = d;
        }
      }
      const coarse = delta;
      best = -Infinity;
      for (let d = coarse - 3; d <= coarse + 3; d++) {
        if (d < -tol || d > tol || target + d < 0 || target + d + N > len) continue;
        const sc = score(d, 1);
        if (sc > best) {
          best = sc;
          delta = d;
        }
      }
    }
    const src = target + delta;
    prevSrc = src;
    for (let i = 0; i < N; i++) {
      const oi = o - hop + i;
      if (oi < 0 || oi >= outLength) continue;
      const si = src - hop + i;
      const w = window[i]!;
      norm[oi] = norm[oi]! + w;
      if (si < 0 || si >= len) continue;
      for (let c = 0; c < channels; c++) out[c]![oi] = out[c]![oi]! + source[c]![si]! * w;
    }
    target = src;
  }
  for (let i = 0; i < outLength; i++) {
    const n = norm[i]!;
    if (n > 1e-3) for (let c = 0; c < channels; c++) out[c]![i] = out[c]![i]! / n;
  }
  return out;
}

/** Linear resampling by `ratio` (> 1 raises pitch and shortens). */
export function resample(x: Float32Array, ratio: number): Float32Array {
  const n = Math.max(1, Math.floor(x.length / ratio));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * ratio;
    const k = Math.floor(p);
    const f = p - k;
    out[i] = (x[k] ?? 0) * (1 - f) + (x[k + 1] ?? x[k] ?? 0) * f;
  }
  return out;
}
