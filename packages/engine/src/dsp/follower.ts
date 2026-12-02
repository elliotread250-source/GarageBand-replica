/** Peak or RMS envelope follower with separate attack and release (seconds). */
export class EnvelopeFollower {
  env = 0;
  private att = 0;
  private rel = 0;

  set(attackSeconds: number, releaseSeconds: number, sampleRate: number): void {
    this.att = 1 - Math.exp(-1 / (Math.max(1e-5, attackSeconds) * sampleRate));
    this.rel = 1 - Math.exp(-1 / (Math.max(1e-5, releaseSeconds) * sampleRate));
  }

  next(level: number): number {
    const e = this.env;
    this.env = e + (level - e) * (level > e ? this.att : this.rel);
    if (this.env < 1e-20) this.env = 0;
    return this.env;
  }

  reset(): void {
    this.env = 0;
  }
}

/** Gain reduction in dB for a compressor with a soft knee. */
export function compressorGainDb(levelDb: number, thresholdDb: number, ratio: number, kneeDb: number): number {
  const over = levelDb - thresholdDb;
  if (kneeDb > 0 && Math.abs(over) <= kneeDb / 2) {
    const x = over + kneeDb / 2;
    return ((1 / ratio - 1) * x * x) / (2 * kneeDb);
  }
  return over > 0 ? over * (1 / ratio - 1) : 0;
}
