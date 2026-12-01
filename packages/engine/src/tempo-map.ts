import { PPQ } from '@gbr/shared';

export interface TempoPoint {
  tick: number;
  bpm: number;
  /** True if the tempo ramps linearly (in ticks) from this point to the next. */
  ramp?: boolean;
}

/**
 * Converts between musical time (ticks) and real time (seconds) for a tempo
 * map made of constant segments and linear ramps. All lookups are exact
 * closed-form expressions, so playback and offline export agree to the sample.
 */
export class TempoMap {
  private ticks: Float64Array = new Float64Array(1);
  private bpms: Float64Array = new Float64Array([120]);
  private ramps: Uint8Array = new Uint8Array(1);
  private seconds: Float64Array = new Float64Array(1);
  private count = 1;

  constructor(points: readonly TempoPoint[] = [{ tick: 0, bpm: 120 }]) {
    this.set(points);
  }

  /** Replaces the map. Allocates; call from a message handler, not from process(). */
  set(points: readonly TempoPoint[]): void {
    const sorted = [...points].filter((p) => p.bpm > 0 && p.tick >= 0).sort((a, b) => a.tick - b.tick);
    if (sorted.length === 0 || sorted[0]!.tick > 0) sorted.unshift({ tick: 0, bpm: sorted[0]?.bpm ?? 120 });
    const n = sorted.length;
    this.ticks = new Float64Array(n);
    this.bpms = new Float64Array(n);
    this.ramps = new Uint8Array(n);
    this.seconds = new Float64Array(n);
    this.count = n;
    for (let i = 0; i < n; i++) {
      this.ticks[i] = sorted[i]!.tick;
      this.bpms[i] = sorted[i]!.bpm;
      this.ramps[i] = sorted[i]!.ramp && i < n - 1 ? 1 : 0;
    }
    let acc = 0;
    for (let i = 0; i < n; i++) {
      this.seconds[i] = acc;
      if (i < n - 1) acc += this.segmentSeconds(i, this.ticks[i + 1]! - this.ticks[i]!);
    }
  }

  /** Sets a single constant tempo without allocating (for projects with no tempo track). */
  setConstant(bpm: number): void {
    if (this.count !== 1) this.set([{ tick: 0, bpm }]);
    else this.bpms[0] = bpm;
  }

  /** Seconds taken to travel `dTicks` into segment i. */
  private segmentSeconds(i: number, dTicks: number): number {
    const b0 = this.bpms[i]!;
    if (!this.ramps[i]) return (dTicks * 60) / (b0 * PPQ);
    const b1 = this.bpms[i + 1]!;
    const length = this.ticks[i + 1]! - this.ticks[i]!;
    if (Math.abs(b1 - b0) < 1e-9 || length <= 0) return (dTicks * 60) / (b0 * PPQ);
    const slope = (b1 - b0) / length; // bpm per tick
    return (60 / (PPQ * slope)) * Math.log((b0 + slope * dTicks) / b0);
  }

  private segmentAtTick(tick: number): number {
    let lo = 0;
    let hi = this.count - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.ticks[mid]! <= tick) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  private segmentAtSeconds(sec: number): number {
    let lo = 0;
    let hi = this.count - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.seconds[mid]! <= sec) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /** Negative ticks (count-in before bar 1) extend the opening tempo backwards. */
  ticksToSeconds(tick: number): number {
    if (tick < 0) return (tick * 60) / (this.bpms[0]! * PPQ);
    const i = this.segmentAtTick(tick);
    return this.seconds[i]! + this.segmentSeconds(i, tick - this.ticks[i]!);
  }

  secondsToTicks(sec: number): number {
    if (sec < 0) return (sec * this.bpms[0]! * PPQ) / 60;
    const s = sec;
    const i = this.segmentAtSeconds(s);
    const ds = s - this.seconds[i]!;
    const b0 = this.bpms[i]!;
    if (this.ramps[i]) {
      const b1 = this.bpms[i + 1]!;
      const length = this.ticks[i + 1]! - this.ticks[i]!;
      if (Math.abs(b1 - b0) >= 1e-9 && length > 0) {
        const slope = (b1 - b0) / length;
        return this.ticks[i]! + (b0 * (Math.exp((ds * PPQ * slope) / 60) - 1)) / slope;
      }
    }
    return this.ticks[i]! + (ds * b0 * PPQ) / 60;
  }

  bpmAtTick(tick: number): number {
    const t = tick < 0 ? 0 : tick;
    const i = this.segmentAtTick(t);
    if (!this.ramps[i]) return this.bpms[i]!;
    const length = this.ticks[i + 1]! - this.ticks[i]!;
    return this.bpms[i]! + ((this.bpms[i + 1]! - this.bpms[i]!) * (t - this.ticks[i]!)) / length;
  }
}
