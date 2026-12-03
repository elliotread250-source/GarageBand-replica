/**
 * Device-stage safety limiter. Completely transparent below the ceiling; above
 * it, gain drops instantly and recovers over ~80 ms. Never used for exports
 * unless Auto Normalize asks for it. Reports whether the input clipped.
 */
export class SafetyLimiter {
  private gain = 1;
  private readonly release: number;
  private readonly ceiling = 0.9886; // -0.1 dBFS

  constructor(sampleRate: number) {
    this.release = 1 - Math.exp(-1 / (sampleRate * 0.08));
  }

  /** Processes in place. Returns true if any input sample exceeded 0 dBFS. */
  process(l: Float32Array, r: Float32Array, frames: number): boolean {
    let gain = this.gain;
    const ceiling = this.ceiling;
    const release = this.release;
    let clipped = false;
    for (let i = 0; i < frames; i++) {
      const a = Math.abs(l[i]!);
      const b = Math.abs(r[i]!);
      const peak = a > b ? a : b;
      if (peak > 1) clipped = true;
      const needed = peak > ceiling ? ceiling / peak : 1;
      if (needed < gain) gain = needed;
      else gain += (needed - gain) * release;
      l[i] = l[i]! * gain;
      r[i] = r[i]! * gain;
    }
    this.gain = gain;
    return clipped;
  }

  reset(): void {
    this.gain = 1;
  }
}
