/** Circular delay line with fractional (Hermite) reads. */
export class DelayLine {
  private readonly buf: Float32Array;
  private readonly mask: number;
  private w = 0;

  constructor(maxSamples: number) {
    let size = 4;
    while (size < maxSamples + 4) size <<= 1;
    this.buf = new Float32Array(size);
    this.mask = size - 1;
  }

  get capacity(): number {
    return this.mask - 3;
  }

  write(x: number): void {
    this.buf[this.w] = x;
    this.w = (this.w + 1) & this.mask;
  }

  /** The sample written `delay` samples ago (delay >= 1 for the previous sample). */
  read(delay: number): number {
    const pos = this.w - delay;
    const i = Math.floor(pos);
    const t = pos - i;
    const m = this.mask;
    const b = this.buf;
    const xm1 = b[(i - 1) & m]!, x0 = b[i & m]!, x1 = b[(i + 1) & m]!, x2 = b[(i + 2) & m]!;
    const c1 = 0.5 * (x1 - xm1);
    const c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2;
    const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
    return ((c3 * t + c2) * t + c1) * t + x0;
  }

  /** Integer-delay read (no interpolation). */
  tap(delay: number): number {
    return this.buf[(this.w - delay) & this.mask]!;
  }

  reset(): void {
    this.buf.fill(0);
  }
}
