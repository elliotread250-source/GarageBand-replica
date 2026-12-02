import { BLOCK_SIZE } from '@gbr/shared';

/** How a track listens to the audio interface. */
export interface InputConfig {
  /** Interface channels, 0-based. The second is -1 for a mono input. */
  channels: [number, number];
  /** Record Level, -inf (use -96) to +12 dB, applied before the gate. */
  gainDb: number;
  /** Automatic Level Control: rides the level down when peaks exceed -6 dBFS, releases slowly. */
  alc: boolean;
  gate: boolean;
  /** Noise Gate threshold, -100..0 dB. */
  gateDb: number;
  /** Hear the input through the track's effects. */
  monitor: boolean;
  feedbackProtection: boolean;
  /** Armed: captured while the transport records. */
  record: boolean;
}

export const DEFAULT_INPUT: InputConfig = { channels: [0, -1], gainDb: 0, alc: false, gate: false, gateDb: -60, monitor: false, feedbackProtection: true, record: false };

const ALC_CEILING = 0.5; // -6 dBFS
const FEEDBACK_WINDOW = 1024;

/**
 * Per-track input stage: channel pick, record level, Automatic Level Control,
 * noise gate, and a cheap feedback detector. Allocation-free.
 */
export class InputStage {
  config: InputConfig = { ...DEFAULT_INPUT };
  readonly l = new Float32Array(BLOCK_SIZE);
  readonly r = new Float32Array(BLOCK_SIZE);
  /** True when the block received input (the interface is connected and has these channels). */
  hasSignal = false;
  peakL = 0;
  peakR = 0;
  private alcGain = 1;
  private gateEnv = 0;
  private gateGain = 0;
  private gateHold = 0;
  private readonly alcAttack: number;
  private readonly alcRelease: number;
  private readonly gateAttack: number;
  private readonly gateRelease: number;
  private readonly envRelease: number;
  private readonly holdSamples: number;
  // Feedback detection: per window, the regularity of zero crossings (a sustained pure tone)
  // and the level trend. Feedback is a narrow-band tone that holds or grows.
  private fbCount = 0;
  private fbSumSq = 0;
  private fbLastSign = 0;
  private fbLastCross = -1;
  private fbIntervals = 0;
  private fbIntervalSum = 0;
  private fbIntervalSumSq = 0;
  private fbPos = 0;
  private fbStreak = 0;
  private fbFirstRms = 0;
  private fbLastRms = 0;
  private readonly sampleRate: number;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
    this.alcAttack = 1 - Math.exp(-1 / (0.005 * sampleRate));
    this.alcRelease = 1 - Math.exp(-1 / (2 * sampleRate));
    this.gateAttack = 1 - Math.exp(-1 / (0.001 * sampleRate));
    this.gateRelease = 1 - Math.exp(-1 / (0.1 * sampleRate));
    this.envRelease = 1 - Math.exp(-1 / (0.05 * sampleRate));
    this.holdSamples = Math.round(0.05 * sampleRate);
  }

  /** Reads this block's input; returns true if feedback was detected (monitoring is then switched off). */
  process(inputs: readonly Float32Array[] | null, frames: number): boolean {
    const c = this.config;
    const a = inputs?.[c.channels[0]];
    const bIndex = c.channels[1];
    const b = bIndex >= 0 ? inputs?.[bIndex] : undefined;
    const l = this.l;
    const r = this.r;
    if (!a) {
      if (this.hasSignal) {
        l.fill(0);
        r.fill(0);
      }
      this.hasSignal = false;
      this.peakL = 0;
      this.peakR = 0;
      return false;
    }
    this.hasSignal = true;
    const gain = c.gainDb <= -96 ? 0 : 10 ** (c.gainDb / 20);
    let pL = 0;
    let pR = 0;
    let alcGain = this.alcGain;
    let env = this.gateEnv;
    let gg = this.gateGain;
    let hold = this.gateHold;
    const threshold = 10 ** (c.gateDb / 20);
    for (let i = 0; i < frames; i++) {
      let xl = a[i]! * gain;
      let xr = b ? b[i]! * gain : xl;
      if (c.alc) {
        const peak = Math.max(Math.abs(xl), Math.abs(xr)) * alcGain;
        const target = peak > ALC_CEILING ? (alcGain * ALC_CEILING) / peak : 1;
        alcGain += (target - alcGain) * (target < alcGain ? this.alcAttack : this.alcRelease);
        xl *= alcGain;
        xr *= alcGain;
      }
      if (c.gate) {
        const level = Math.max(Math.abs(xl), Math.abs(xr));
        env = level > env ? level : env + (level - env) * this.envRelease;
        if (env >= threshold) hold = this.holdSamples;
        else if (hold > 0) hold--;
        const open = hold > 0 ? 1 : 0;
        gg += (open - gg) * (open > gg ? this.gateAttack : this.gateRelease);
        xl *= gg;
        xr *= gg;
      }
      l[i] = xl;
      r[i] = xr;
      const al = xl < 0 ? -xl : xl;
      const ar = xr < 0 ? -xr : xr;
      if (al > pL) pL = al;
      if (ar > pR) pR = ar;
    }
    this.alcGain = c.alc ? alcGain : 1;
    this.gateEnv = env;
    this.gateGain = c.gate ? gg : 1;
    this.gateHold = hold;
    this.peakL = pL;
    this.peakR = pR;
    if (c.monitor && c.feedbackProtection && this.detectFeedback(frames)) {
      c.monitor = false;
      return true;
    }
    return false;
  }

  private detectFeedback(frames: number): boolean {
    const l = this.l;
    for (let i = 0; i < frames; i++) {
      const x = l[i]!;
      this.fbSumSq += x * x;
      const sign = x > 0 ? 1 : x < 0 ? -1 : 0;
      if (sign !== 0 && this.fbLastSign !== 0 && sign !== this.fbLastSign) {
        if (this.fbLastCross >= 0) {
          const interval = this.fbPos - this.fbLastCross;
          this.fbIntervals++;
          this.fbIntervalSum += interval;
          this.fbIntervalSumSq += interval * interval;
        }
        this.fbLastCross = this.fbPos;
      }
      if (sign !== 0) this.fbLastSign = sign;
      this.fbPos++;
      if (++this.fbCount < FEEDBACK_WINDOW) continue;
      const rms = Math.sqrt(this.fbSumSq / FEEDBACK_WINDOW);
      const n = this.fbIntervals;
      const mean = n > 0 ? this.fbIntervalSum / n : 0;
      const sd = n > 1 ? Math.sqrt(Math.max(0, this.fbIntervalSumSq / n - mean * mean)) : Infinity;
      // A loud, steady tone between about 100 Hz and 5 kHz, not decaying.
      const hz = mean > 0 ? this.sampleRate / (2 * mean) : 0;
      const tonal = n >= 8 && sd / mean < 0.06 && hz > 100 && hz < 5000;
      const loud = rms > 0.06; // about -24 dBFS
      if (tonal && loud && rms >= this.fbLastRms * 0.97) {
        if (this.fbStreak === 0) this.fbFirstRms = rms;
        this.fbStreak++;
      } else {
        this.fbStreak = 0;
      }
      this.fbLastRms = rms;
      this.fbCount = 0;
      this.fbSumSq = 0;
      this.fbIntervals = 0;
      this.fbIntervalSum = 0;
      this.fbIntervalSumSq = 0;
      const windowsPerSecond = this.sampleRate / FEEDBACK_WINDOW;
      // Growing for half a second, or holding loud for a full second.
      const growing = this.fbStreak >= windowsPerSecond * 0.5 && rms > this.fbFirstRms * 1.6;
      const holding = this.fbStreak >= windowsPerSecond * 1.0 && rms > 0.25;
      if (growing || holding) {
        this.fbStreak = 0;
        return true;
      }
    }
    return false;
  }

  reset(): void {
    this.alcGain = 1;
    this.gateEnv = 0;
    this.gateGain = 0;
    this.gateHold = 0;
    this.fbStreak = 0;
    this.fbCount = 0;
    this.fbSumSq = 0;
  }
}
