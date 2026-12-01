import { MAX_TRACKS } from '@gbr/shared';

/**
 * Engine -> UI state published through shared memory (no messages, no locks).
 * Meters hold the running maximum since the UI last read them; the UI zeroes a
 * slot after reading so short peaks are never missed between frames.
 */
export const METER_SLOTS = MAX_TRACKS + 1;
export const MASTER_SLOT = MAX_TRACKS;
const METER_FIELDS = 4; // peakL, peakR, rmsL, rmsR

export const TRANSPORT = {
  positionSamples: 0,
  positionTicks: 1,
  playing: 2,
  recording: 3,
  tempo: 4,
  cpuLoad: 5,
  dropouts: 6,
  /** Bars of count-in still to go (0 when not counting in). */
  countIn: 7,
  /** Increments each time the cycle wraps. */
  cyclePass: 8,
  /** Samples processed since the engine started (monotonic clock). */
  engineSamples: 9,
  /** 1 while the pre-limiter output exceeded 0 dBFS; cleared by the UI. */
  clipped: 10,
  /** Counter bumped whenever a live MIDI event is consumed (drives the activity dot). */
  midiActivity: 11,
  /** Tick at which the current recording pass started (after count-in). */
  recordStartTick: 12,
} as const;
const TRANSPORT_FIELDS = 16;

export class SharedState {
  readonly buffer: ArrayBufferLike;
  readonly meters: Float32Array;
  readonly transport: Float64Array;

  constructor(buffer?: ArrayBufferLike) {
    const meterBytes = METER_SLOTS * METER_FIELDS * 4;
    const bytes = meterBytes + TRANSPORT_FIELDS * 8;
    this.buffer = buffer ?? (typeof SharedArrayBuffer !== 'undefined' ? new SharedArrayBuffer(bytes) : new ArrayBuffer(bytes));
    this.meters = new Float32Array(this.buffer, 0, METER_SLOTS * METER_FIELDS);
    this.transport = new Float64Array(this.buffer, meterBytes, TRANSPORT_FIELDS);
  }

  /** Audio thread: fold one block's levels into a slot. */
  writeMeter(slot: number, peakL: number, peakR: number, rmsL: number, rmsR: number): void {
    const o = slot * METER_FIELDS;
    const m = this.meters;
    if (peakL > m[o]!) m[o] = peakL;
    if (peakR > m[o + 1]!) m[o + 1] = peakR;
    if (rmsL > m[o + 2]!) m[o + 2] = rmsL;
    if (rmsR > m[o + 3]!) m[o + 3] = rmsR;
  }

  /** UI thread: read a slot into `out` [peakL, peakR, rmsL, rmsR] and clear it. */
  readMeter(slot: number, out: Float32Array | number[]): void {
    const o = slot * METER_FIELDS;
    const m = this.meters;
    for (let i = 0; i < METER_FIELDS; i++) {
      out[i] = m[o + i]!;
      m[o + i] = 0;
    }
  }
}
