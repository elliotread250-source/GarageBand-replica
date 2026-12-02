import { divisionSeconds } from '../util/sync';

export const LFO_SHAPES = ['Sine', 'Triangle', 'Square', 'Saw Up', 'Saw Down'] as const;

/** Low-frequency oscillator; phase 0..1. Free-running or synced to note values. */
export class Lfo {
  phase = 0;

  /** Advances one sample and returns -1..1. */
  next(hz: number, sampleRate: number, shape = 0, offset = 0): number {
    const p = (this.phase + offset) % 1;
    this.phase += hz / sampleRate;
    if (this.phase >= 1) this.phase -= 1;
    switch (shape) {
      case 1: return 1 - 4 * Math.abs(p - 0.5);
      case 2: return p < 0.5 ? 1 : -1;
      case 3: return 2 * p - 1;
      case 4: return 1 - 2 * p;
      default: return Math.sin(2 * Math.PI * p);
    }
  }

  reset(): void {
    this.phase = 0;
  }
}

/** Rate in Hz from a free rate or a synced note value. */
export function lfoHz(sync: boolean, rateHz: number, division: number, tempo: number): number {
  return sync ? 1 / divisionSeconds(division, tempo) : rateHz;
}
