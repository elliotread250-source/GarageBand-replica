/**
 * Monophonic pitch detection (YIN, de Cheveigné and Kawahara 2002) with parabolic
 * interpolation. Range 27.5 Hz (A0) to 2 kHz. Allocation-free after construction.
 */
export class PitchDetector {
  private readonly diff: Float32Array;
  private readonly raw: Float32Array;
  private readonly minLag: number;
  private readonly maxLag: number;

  constructor(
    private readonly sampleRate: number,
    readonly windowSize = 4096,
    private readonly threshold = 0.12,
    minHz = 27.5,
  ) {
    this.minLag = Math.max(2, Math.floor(sampleRate / 2000));
    this.maxLag = Math.min(Math.floor(windowSize / 2), Math.ceil(sampleRate / minHz));
    this.diff = new Float32Array(this.maxLag + 1);
    this.raw = new Float32Array(this.maxLag + 1);
  }

  /** Returns the fundamental in Hz and a clarity of 0..1, or null for silence or noise. */
  detect(x: Float32Array, noiseFloor = 0.003): { hz: number; clarity: number } | null {
    const n = Math.min(x.length, this.windowSize);
    let energy = 0;
    for (let i = 0; i < n; i++) energy += x[i]! * x[i]!;
    if (Math.sqrt(energy / n) < noiseFloor) return null;
    const w = n - this.maxLag;
    const d = this.diff;
    // Difference function.
    for (let tau = 1; tau <= this.maxLag; tau++) {
      let sum = 0;
      for (let i = 0; i < w; i++) {
        const delta = x[i]! - x[i + tau]!;
        sum += delta * delta;
      }
      d[tau] = sum;
      this.raw[tau] = sum;
    }
    // Cumulative mean normalised difference.
    d[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= this.maxLag; tau++) {
      running += d[tau]!;
      d[tau] = running > 0 ? (d[tau]! * tau) / running : 1;
    }
    // First dip under the threshold (then its local minimum); else the global minimum if clear enough.
    let tau = -1;
    for (let t = this.minLag; t <= this.maxLag; t++) {
      if (d[t]! < this.threshold) {
        while (t + 1 <= this.maxLag && d[t + 1]! < d[t]!) t++;
        tau = t;
        break;
      }
    }
    if (tau < 0) {
      let best = this.minLag;
      for (let t = this.minLag; t <= this.maxLag; t++) if (d[t]! < d[best]!) best = t;
      if (d[best]! > 0.3) return null;
      tau = best;
    }
    // Parabolic interpolation around the dip.
    let refined = tau;
    if (tau > 1 && tau < this.maxLag) {
      const a = d[tau - 1]!;
      const b = d[tau]!;
      const c = d[tau + 1]!;
      const denom = a - 2 * b + c;
      if (denom !== 0) refined = tau + (a - c) / (2 * denom);
    }
    // Refine over many periods: the dip near m periods pins the period down m times more precisely.
    const m = Math.floor((this.maxLag - 2) / refined);
    if (m >= 2) {
      const raw = this.raw;
      const centre = Math.round(m * refined);
      let best = centre;
      for (let t = Math.max(2, centre - 2); t <= Math.min(this.maxLag - 1, centre + 2); t++) if (raw[t]! < raw[best]!) best = t;
      if (best > 1 && best < this.maxLag) {
        const a = raw[best - 1]!;
        const b = raw[best]!;
        const c = raw[best + 1]!;
        const denom = a - 2 * b + c;
        const tm = denom > 0 ? best + (a - c) / (2 * denom) : best;
        if (Math.abs(tm / m - refined) < 0.5) refined = tm / m;
      }
    }
    return { hz: this.sampleRate / refined, clarity: Math.max(0, Math.min(1, 1 - d[tau]!)) };
  }
}

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const;

/** Nearest note to a frequency, with the deviation in cents (A4 = `reference` Hz). */
export function noteOf(hz: number, reference = 440): { midi: number; name: string; octave: number; cents: number } {
  const exact = 69 + 12 * Math.log2(hz / reference);
  const midi = Math.round(exact);
  return { midi, name: NAMES[((midi % 12) + 12) % 12]!, octave: Math.floor(midi / 12) - 1, cents: (exact - midi) * 100 };
}
