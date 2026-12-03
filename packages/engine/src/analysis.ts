/** Offline audio measurements used by golden tests, the audition tool and loop quality gates. Not real-time code. */

export function peak(x: Float32Array, from = 0, to = x.length): number {
  from = Math.floor(from);
  to = Math.floor(to);
  let p = 0;
  for (let i = from; i < to; i++) {
    const a = Math.abs(x[i]!);
    if (a > p) p = a;
  }
  return p;
}

export function rms(x: Float32Array, from = 0, to = x.length): number {
  from = Math.floor(from);
  to = Math.floor(to);
  let sum = 0;
  for (let i = from; i < to; i++) sum += x[i]! * x[i]!;
  return Math.sqrt(sum / Math.max(1, to - from));
}

export function toDb(v: number): number {
  return v <= 1e-9 ? -180 : 20 * Math.log10(v);
}

/** Magnitude of one frequency (Goertzel), normalised so a full-scale sine reads 1. */
export function toneLevel(x: Float32Array, sampleRate: number, hz: number, from = 0, to = x.length): number {
  from = Math.floor(from);
  to = Math.floor(to);
  const w = (2 * Math.PI * hz) / sampleRate;
  const coeff = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let i = from; i < to; i++) {
    const s0 = x[i]! + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  const n = to - from;
  const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
  return (2 * Math.sqrt(Math.max(0, power))) / n;
}

/** Like toneLevel but Hann-windowed: far less leakage from strong neighbours, for measuring weak partials. */
export function toneLevelWindowed(x: Float32Array, sampleRate: number, hz: number, from = 0, to = x.length): number {
  from = Math.floor(from);
  to = Math.floor(to);
  const n = to - from;
  const w = (2 * Math.PI * hz) / sampleRate;
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    const v = x[from + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    re += v * Math.cos(w * i);
    im -= v * Math.sin(w * i);
  }
  return (4 * Math.hypot(re, im)) / n;
}

/** In-place radix-2 FFT. Lengths must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]!; re[i] = re[j]!; re[j] = tr;
      const ti = im[i]!; im[i] = im[j]!; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b]! * cr - im[b]! * ci;
        const xi = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - xr;
        im[b] = im[a]! - xi;
        re[a] = re[a]! + xr;
        im[a] = im[a]! + xi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** Average magnitude spectrum (Hann windows, 50% overlap). Returns size/2 bins. */
export function averageSpectrum(x: Float32Array, size = 4096): Float64Array {
  const out = new Float64Array(size / 2);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let frames = 0;
  for (let start = 0; start + size <= x.length; start += size / 2) {
    for (let i = 0; i < size; i++) {
      re[i] = x[start + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
      im[i] = 0;
    }
    fft(re, im);
    for (let i = 0; i < size / 2; i++) out[i] = out[i]! + Math.hypot(re[i]!, im[i]!);
    frames++;
  }
  if (frames > 0) for (let i = 0; i < out.length; i++) out[i] = out[i]! / (frames * (size / 4));
  return out;
}

export function spectralCentroid(spectrum: Float64Array, sampleRate: number): number {
  let num = 0;
  let den = 0;
  const binHz = sampleRate / (spectrum.length * 2);
  for (let i = 1; i < spectrum.length; i++) {
    num += i * binHz * spectrum[i]!;
    den += spectrum[i]!;
  }
  return den > 0 ? num / den : 0;
}

/** Energy in octave bands starting at 31.25 Hz, in dB. */
export function octaveBandsDb(spectrum: Float64Array, sampleRate: number, bands = 9): number[] {
  const binHz = sampleRate / (spectrum.length * 2);
  const out: number[] = [];
  for (let b = 0; b < bands; b++) {
    const lo = 31.25 * Math.pow(2, b) * Math.SQRT1_2;
    const hi = lo * 2;
    let sum = 0;
    for (let i = Math.max(1, Math.floor(lo / binHz)); i < Math.min(spectrum.length, Math.ceil(hi / binHz)); i++) sum += spectrum[i]! * spectrum[i]!;
    out.push(Math.round(toDb(Math.sqrt(sum)) * 100) / 100);
  }
  return out;
}

export interface Fingerprint {
  seconds: number;
  peakDb: number;
  rmsDb: number;
  centroidHz: number;
  /** Octave-band energies in dB. */
  bandsDb: number[];
  /** RMS in dB per 50 ms window of the mono sum. */
  envelopeDb: number[];
}

/** Compact description of a render, stable against tiny floating-point differences. */
export function fingerprint(left: Float32Array, right: Float32Array, sampleRate: number): Fingerprint {
  const mono = new Float32Array(left.length);
  for (let i = 0; i < mono.length; i++) mono[i] = (left[i]! + right[i]!) * 0.5;
  const spectrum = averageSpectrum(mono);
  const window = Math.round(sampleRate * 0.05);
  const envelopeDb: number[] = [];
  for (let start = 0; start + window <= mono.length; start += window) {
    envelopeDb.push(Math.round(Math.max(-90, toDb(rms(mono, start, start + window))) * 10) / 10);
  }
  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    seconds: round(left.length / sampleRate),
    peakDb: round(toDb(Math.max(peak(left), peak(right)))),
    rmsDb: round(toDb(rms(mono))),
    centroidHz: Math.round(spectralCentroid(spectrum, sampleRate)),
    bandsDb: octaveBandsDb(spectrum, sampleRate),
    envelopeDb,
  };
}

/** Differences between two fingerprints that exceed tolerance, as readable strings. Empty = match. */
export function compareFingerprints(actual: Fingerprint, expected: Fingerprint, toleranceDb = 1): string[] {
  const problems: string[] = [];
  const cmp = (label: string, a: number, e: number, tol: number) => {
    // Differences far below audibility are not failures.
    if (a < -75 && e < -75) return;
    if (Math.abs(a - e) > tol) problems.push(`${label}: got ${a}, expected ${e}`);
  };
  if (actual.seconds !== expected.seconds) problems.push(`length: got ${actual.seconds}s, expected ${expected.seconds}s`);
  cmp('peak dB', actual.peakDb, expected.peakDb, toleranceDb);
  cmp('rms dB', actual.rmsDb, expected.rmsDb, toleranceDb);
  if (Math.abs(actual.centroidHz - expected.centroidHz) > Math.max(40, expected.centroidHz * 0.06)) {
    problems.push(`centroid: got ${actual.centroidHz} Hz, expected ${expected.centroidHz} Hz`);
  }
  expected.bandsDb.forEach((e, i) => cmp(`band ${i}`, actual.bandsDb[i] ?? -180, e, toleranceDb * 2));
  if (actual.envelopeDb.length !== expected.envelopeDb.length) problems.push('envelope length differs');
  else {
    let bad = 0;
    expected.envelopeDb.forEach((e, i) => {
      const a = actual.envelopeDb[i]!;
      if (!(a < -70 && e < -70) && Math.abs(a - e) > toleranceDb * 2) bad++;
    });
    if (bad > Math.max(1, expected.envelopeDb.length * 0.03)) problems.push(`envelope differs in ${bad} of ${expected.envelopeDb.length} windows`);
  }
  return problems;
}
