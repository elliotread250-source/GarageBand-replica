import { TWO_PI } from './util/math';

export const CLICK_SOUNDS = ['classic', 'woodblock', 'cowbell', 'beep'] as const;

/**
 * Synthesised metronome click. Three strengths: bar accent, beat, and the soft
 * subdivision used in compound metres. Never routed to recordings or exports.
 */
export class Metronome {
  sound = 0;
  volume = 0.7;
  private phaseA = 0;
  private phaseB = 0;
  private incA = 0;
  private incB = 0;
  private env = 0;
  private decay = 0;
  private noise = 0;
  private noiseDecay = 0;
  private gain = 0;
  private seed = 12345;

  constructor(private readonly sampleRate: number) {}

  /** strength: 2 = first beat of the bar, 1 = beat, 0 = soft subdivision. */
  trigger(strength: number): void {
    const sr = this.sampleRate;
    const accent = strength >= 2;
    let fA: number;
    let fB: number;
    let decayMs: number;
    let noiseMs = 0;
    switch (this.sound) {
      case 1: // woodblock: two close, short partials
        fA = accent ? 1250 : 940;
        fB = fA * 1.47;
        decayMs = 28;
        noiseMs = 3;
        break;
      case 2: // cowbell: two inharmonic partials with a longer ring
        fA = accent ? 587 : 540;
        fB = fA * 1.504;
        decayMs = 110;
        break;
      case 3: // beep
        fA = accent ? 1760 : 880;
        fB = 0;
        decayMs = 45;
        break;
      default: // classic click
        fA = accent ? 1568 : 1046.5;
        fB = fA * 2.01;
        decayMs = 14;
        noiseMs = 2;
    }
    this.incA = fA / sr;
    this.incB = fB / sr;
    this.phaseA = 0;
    this.phaseB = 0;
    this.env = 1;
    this.decay = Math.exp(-1 / (sr * decayMs * 0.001));
    this.noise = noiseMs > 0 ? 1 : 0;
    this.noiseDecay = noiseMs > 0 ? Math.exp(-1 / (sr * noiseMs * 0.001)) : 0;
    this.gain = this.volume * (strength >= 2 ? 0.9 : strength === 1 ? 0.6 : 0.28);
  }

  /** Adds the click to the output from `offset` for `frames` samples. */
  process(l: Float32Array, r: Float32Array, offset: number, frames: number): void {
    if (this.env < 0.0005) return;
    let env = this.env;
    let pA = this.phaseA;
    let pB = this.phaseB;
    let noise = this.noise;
    let seed = this.seed;
    const gain = this.gain;
    const square = this.sound === 2;
    for (let i = 0; i < frames; i++) {
      pA += this.incA;
      if (pA >= 1) pA -= 1;
      pB += this.incB;
      if (pB >= 1) pB -= 1;
      let x = square ? (pA < 0.5 ? 0.6 : -0.6) + (pB < 0.5 ? 0.4 : -0.4) : Math.sin(TWO_PI * pA) + (this.incB > 0 ? 0.4 * Math.sin(TWO_PI * pB) : 0);
      if (noise > 0.001) {
        seed = (seed * 1664525 + 1013904223) | 0;
        x += (seed / 2147483648) * noise;
        noise *= this.noiseDecay;
      }
      const y = x * env * gain * 0.5;
      l[offset + i] = l[offset + i]! + y;
      r[offset + i] = r[offset + i]! + y;
      env *= this.decay;
    }
    this.env = env;
    this.phaseA = pA;
    this.phaseB = pB;
    this.noise = noise;
    this.seed = seed;
  }
}
