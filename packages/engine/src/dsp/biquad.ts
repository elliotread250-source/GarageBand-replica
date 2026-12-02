/** RBJ cookbook biquads with stereo state. Allocation-free. */
export type BiquadType = 'lowpass' | 'highpass' | 'bandpass' | 'notch' | 'peak' | 'lowshelf' | 'highshelf' | 'allpass';

export interface BiquadCoefs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export function biquadCoefs(type: BiquadType, freq: number, q: number, gainDb: number, sampleRate: number, out: BiquadCoefs = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 }): BiquadCoefs {
  const f = Math.min(Math.max(freq, 5), sampleRate * 0.49);
  const w = (2 * Math.PI * f) / sampleRate;
  const cos = Math.cos(w);
  const sin = Math.sin(w);
  const Q = Math.max(0.05, q);
  const alpha = sin / (2 * Q);
  const A = Math.pow(10, gainDb / 40);
  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  switch (type) {
    case 'lowpass':
      b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
      break;
    case 'highpass':
      b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
      break;
    case 'bandpass':
      b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
      break;
    case 'notch':
      b0 = 1; b1 = -2 * cos; b2 = 1; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
      break;
    case 'allpass':
      b0 = 1 - alpha; b1 = -2 * cos; b2 = 1 + alpha; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
      break;
    case 'peak':
      b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A;
      break;
    case 'lowshelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - (A - 1) * cos + s); b1 = 2 * A * (A - 1 - (A + 1) * cos); b2 = A * (A + 1 - (A - 1) * cos - s);
      a0 = A + 1 + (A - 1) * cos + s; a1 = -2 * (A - 1 + (A + 1) * cos); a2 = A + 1 + (A - 1) * cos - s;
      break;
    }
    case 'highshelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cos + s); b1 = -2 * A * (A - 1 + (A + 1) * cos); b2 = A * (A + 1 + (A - 1) * cos - s);
      a0 = A + 1 - (A - 1) * cos + s; a1 = 2 * (A - 1 - (A + 1) * cos); a2 = A + 1 - (A - 1) * cos - s;
      break;
    }
  }
  out.b0 = b0 / a0;
  out.b1 = b1 / a0;
  out.b2 = b2 / a0;
  out.a1 = a1 / a0;
  out.a2 = a2 / a0;
  return out;
}

/** Magnitude in dB of a biquad at `freq` (for EQ curves). */
export function biquadResponseDb(c: BiquadCoefs, freq: number, sampleRate: number): number {
  const w = (2 * Math.PI * freq) / sampleRate;
  const cos1 = Math.cos(w), sin1 = Math.sin(w), cos2 = Math.cos(2 * w), sin2 = Math.sin(2 * w);
  const nr = c.b0 + c.b1 * cos1 + c.b2 * cos2;
  const ni = -(c.b1 * sin1 + c.b2 * sin2);
  const dr = 1 + c.a1 * cos1 + c.a2 * cos2;
  const di = -(c.a1 * sin1 + c.a2 * sin2);
  return 10 * Math.log10((nr * nr + ni * ni) / Math.max(1e-30, dr * dr + di * di));
}

/** One biquad section, stereo, transposed direct form II. */
export class Biquad {
  readonly c: BiquadCoefs = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
  private z1L = 0;
  private z2L = 0;
  private z1R = 0;
  private z2R = 0;

  set(type: BiquadType, freq: number, q: number, gainDb: number, sampleRate: number): void {
    biquadCoefs(type, freq, q, gainDb, sampleRate, this.c);
  }

  /** Processes one sample on the left (or mono) channel. */
  tickL(x: number): number {
    const c = this.c;
    const y = c.b0 * x + this.z1L;
    this.z1L = c.b1 * x - c.a1 * y + this.z2L;
    this.z2L = c.b2 * x - c.a2 * y;
    return y;
  }

  tickR(x: number): number {
    const c = this.c;
    const y = c.b0 * x + this.z1R;
    this.z1R = c.b1 * x - c.a1 * y + this.z2R;
    this.z2R = c.b2 * x - c.a2 * y;
    return y;
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    for (let i = 0; i < frames; i++) {
      l[i] = this.tickL(l[i]!);
      r[i] = this.tickR(r[i]!);
    }
    this.flush();
  }

  flush(): void {
    if (Math.abs(this.z1L) < 1e-20) this.z1L = 0;
    if (Math.abs(this.z2L) < 1e-20) this.z2L = 0;
    if (Math.abs(this.z1R) < 1e-20) this.z1R = 0;
    if (Math.abs(this.z2R) < 1e-20) this.z2R = 0;
  }

  reset(): void {
    this.z1L = this.z2L = this.z1R = this.z2R = 0;
  }
}
