/** Small allocation-free DSP helpers shared by the whole engine. */

export const TWO_PI = Math.PI * 2;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function dbToGain(db: number): number {
  return db <= -96 ? 0 : Math.pow(10, db * 0.05);
}

export function gainToDb(gain: number): number {
  return gain <= 1.5849e-5 ? -96 : 20 * Math.log10(gain);
}

export function midiToHz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

/** Fast tanh approximation (Padé 3/2), accurate to about 2% and bounded to ±1. */
export function fastTanh(x: number): number {
  if (x < -3) return -1;
  if (x > 3) return 1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

/** Maps 0..1 to an exponential range, e.g. 20..20000 Hz. */
export function expMap(norm: number, min: number, max: number): number {
  return min * Math.pow(max / min, norm);
}

/** Flushes denormals: values this small are inaudible but slow down the FPU on some CPUs. */
export function undenormal(x: number): number {
  return x > -1e-20 && x < 1e-20 ? 0 : x;
}

/** Deterministic 32-bit PRNG (xorshift). Each instrument owns one so renders are repeatable. */
export class Random {
  private state: number;
  constructor(seed = 0x9e3779b9) {
    this.state = seed | 0 || 0x9e3779b9;
  }
  seed(seed: number): void {
    this.state = seed | 0 || 0x9e3779b9;
  }
  /** Uniform in [0, 1). */
  next(): number {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x | 0;
    return (x >>> 0) / 4294967296;
  }
  /** Uniform in [-1, 1). */
  bipolar(): number {
    return this.next() * 2 - 1;
  }
}

/** One-pole smoother for control values. `timeMs` is the time to reach ~63% of a step. */
export class Smoother {
  private coeff = 0;
  value = 0;
  target = 0;
  constructor(sampleRate: number, timeMs = 5, initial = 0) {
    this.setTime(sampleRate, timeMs);
    this.value = this.target = initial;
  }
  setTime(sampleRate: number, timeMs: number): void {
    this.coeff = timeMs <= 0 ? 0 : Math.exp(-1 / (sampleRate * timeMs * 0.001));
  }
  snap(v: number): void {
    this.value = this.target = v;
  }
  /** Advances one sample. */
  tick(): number {
    this.value = this.target + (this.value - this.target) * this.coeff;
    return this.value;
  }
  /** Advances `n` samples in one step (for control-rate use). */
  advance(n: number): number {
    this.value = this.target + (this.value - this.target) * Math.pow(this.coeff, n);
    if (Math.abs(this.value - this.target) < 1e-9) this.value = this.target;
    return this.value;
  }
}
