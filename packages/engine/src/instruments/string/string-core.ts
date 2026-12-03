import type { Random} from '../../util/math';
import { midiToHz } from '../../util/math';

/**
 * A waveguide string (extended Karplus-Strong). A delay line one period long with a one-pole loss filter
 * and a first-order all-pass for the fractional part, tuned so the loop's total delay gives the exact
 * pitch. Excited by a filtered noise or impulse burst shaped by pick hardness and pick position.
 */
export interface StringSettings {
  /** Seconds for a mid-range note to fall by 60 dB. */
  sustain: number;
  /** 0 bright .. 1 dark: high-frequency loss per round trip. */
  damping: number;
  /** 0 soft .. 1 hard pick: the excitation's brightness. */
  hardness: number;
  /** Pick position along the string (0.05 near the bridge .. 0.5 middle). */
  position: number;
  /** Seconds to die away after release. */
  release: number;
  /** Jawari-style buzz against a curved bridge (sitar, tanpura, shamisen). */
  buzz: number;
  /** Impulse (clav tangent) instead of noise. */
  impulse: boolean;
}

const MAX_DELAY = 4096; // enough for 20 Hz at 48 kHz plus headroom (power of two for masking)

export class StringCore {
  private readonly buf = new Float64Array(MAX_DELAY);
  /** The excitation burst, kept for the pick-position comb. */
  private readonly exc = new Float64Array(MAX_DELAY);
  private w = 0;
  private delayInt = 1;
  private apCoef = 0;
  private apX = 0;
  private apY = 0;
  private lp = 0;
  private lpCoef = 0.3;
  private loss = 0.999;
  private releaseLoss = 0.99;
  private releasing = false;
  private exciteLeft = 0;
  private exciteLen = 0;
  private exciteLp = 0;
  private exciteGain = 0;
  private hardCoef = 0.5;
  private position = 0.13;
  private buzz = 0;
  private impulse = false;
  private period = 100;
  energy = 0;
  /** Spare state for whoever reads the string (the clav's neck pickup aperture). */
  pickupLp = 0;

  constructor(private readonly sampleRate: number, private readonly random: Random) {}

  /** Sets the pitch (fractional MIDI note) without re-exciting: used for slides, bends and vibrato. */
  tune(note: number): void {
    const sr = this.sampleRate;
    const f = Math.min(midiToHz(note), sr * 0.3);
    this.period = sr / f;
    // The loss filter delays the fundamental a little; compensate so the loop is in tune.
    const w = (2 * Math.PI * f) / sr;
    const g = this.lpCoef;
    const lpDelay = Math.atan2(g * Math.sin(w), 1 - g * Math.cos(w)) / w;
    let d = this.period - lpDelay;
    if (d < 1) d = 1;
    if (d > MAX_DELAY - 4) d = MAX_DELAY - 4;
    const di = Math.floor(d);
    let frac = d - di;
    // Keep the all-pass coefficient well-behaved: fraction in 0.1..1.1.
    let n = di;
    if (frac < 0.1) {
      frac += 1;
      n -= 1;
    }
    this.delayInt = Math.max(1, n);
    this.apCoef = (1 - frac) / (1 + frac);
  }

  pluck(note: number, velocity: number, s: StringSettings, muted: boolean): void {
    const sr = this.sampleRate;
    this.lpCoef = 0.05 + 0.6 * s.damping + (muted ? 0.25 : 0);
    this.tune(note);
    const f = sr / this.period;
    // Higher notes decay faster, as on a real string.
    const t60 = Math.max(0.05, (muted ? 0.12 : s.sustain) * Math.pow(2, -(note - 52) / 30));
    this.loss = Math.pow(0.001, 1 / (f * t60));
    this.releaseLoss = Math.pow(0.001, 1 / (f * Math.max(0.01, s.release)));
    this.releasing = false;
    this.hardCoef = 0.1 + 0.85 * s.hardness * (0.5 + 0.5 * velocity);
    this.position = Math.max(0.03, Math.min(0.5, s.position));
    this.buzz = s.buzz;
    this.impulse = s.impulse;
    this.exciteLen = Math.max(2, Math.round(this.period));
    this.exciteLeft = this.exciteLen;
    this.exciteGain = 0.6 * velocity;
    this.exciteLp = 0;
    this.energy = 1;
  }

  /** Re-excites lightly without restarting (hammer-on, pull-off). */
  hammer(velocity: number): void {
    this.exciteLen = Math.max(2, Math.round(this.period * 0.5));
    this.exciteLeft = this.exciteLen;
    this.exciteGain = 0.25 * velocity;
  }

  release(): void {
    this.releasing = true;
  }

  reset(): void {
    this.buf.fill(0);
    this.lp = 0;
    this.apX = 0;
    this.apY = 0;
    this.energy = 0;
    this.exciteLeft = 0;
    this.pickupLp = 0;
  }

  /** Reads the string a fraction of a period back (pickups). */
  tap(fraction: number): number {
    const back = Math.max(1, Math.round(this.period * fraction));
    return this.buf[(this.w - back) & (MAX_DELAY - 1)]!;
  }

  next(): number {
    const mask = MAX_DELAY - 1;
    // Read one period back through the fractional all-pass.
    const x = this.buf[(this.w - this.delayInt) & mask]!;
    const y = this.apCoef * x + this.apX - this.apCoef * this.apY;
    this.apX = x;
    this.apY = y;
    // Loss filter and decay.
    this.lp = (1 - this.lpCoef) * y + this.lpCoef * this.lp;
    let v = this.lp * (this.releasing ? this.releaseLoss : this.loss);
    if (this.buzz > 0) {
      // A curved bridge: the string grazes it on one side, adding a bright buzz that grows with amplitude.
      const lim = 0.25 * (1 - this.buzz * 0.8);
      if (v > lim) v = lim + (v - lim) * (1 - this.buzz * 0.7);
    }
    if (this.exciteLeft > 0) {
      const i = this.exciteLen - this.exciteLeft;
      this.exciteLeft--;
      let e = this.impulse ? (i < 2 ? 1 : 0) : this.random.next() * 2 - 1;
      // Pick hardness: a one-pole low-pass on the burst.
      this.exciteLp += (e - this.exciteLp) * this.hardCoef;
      e = this.exciteLp * this.exciteGain;
      this.exc[i] = e;
      // Pick position: a comb notch (the burst minus itself a fraction of a period earlier).
      const back = Math.round(this.period * this.position);
      v += i >= back ? e - 0.9 * this.exc[i - back]! : e;
    }
    this.buf[this.w] = v;
    this.w = (this.w + 1) & mask;
    const a = y < 0 ? -y : y;
    this.energy = this.energy * 0.999 + a * 0.001;
    return y;
  }
}
