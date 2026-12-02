/**
 * Mono zero-delay-feedback state-variable filter (Simper/Cytomic), for synth voices.
 * One instance per voice and channel. Outputs low-pass, high-pass, band-pass and notch.
 */
export const SVF_MODE = { lp: 0, hp: 1, bp: 2, notch: 3 } as const;

export class MonoSvf {
  private ic1 = 0;
  private ic2 = 0;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 1;

  /** `res` 0..1 (1 = self-oscillation edge). */
  set(cutoff: number, res: number, sampleRate: number): void {
    const g = Math.tan((Math.PI * Math.min(Math.max(cutoff, 10), sampleRate * 0.45)) / sampleRate);
    this.k = 2 - 1.98 * Math.min(1, Math.max(0, res));
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }

  tick(x: number, mode: number): number {
    const v3 = x - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    const n1 = 2 * v1 - this.ic1;
    const n2 = 2 * v2 - this.ic2;
    this.ic1 = n1 > -1e-20 && n1 < 1e-20 ? 0 : n1;
    this.ic2 = n2 > -1e-20 && n2 < 1e-20 ? 0 : n2;
    switch (mode) {
      case 1: return x - this.k * v1 - v2;
      case 2: return v1;
      case 3: return x - this.k * v1;
      default: return v2;
    }
  }

  reset(): void {
    this.ic1 = 0;
    this.ic2 = 0;
  }
}
