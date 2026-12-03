import { MAX_TRACKS } from '@gbr/shared';

/**
 * Engine -> UI state published through shared memory (no messages, no locks).
 * Meters hold the running maximum since the UI last read them; the UI zeroes a
 * slot after reading so short peaks are never missed between frames.
 */
export const METER_SLOTS = MAX_TRACKS + 1;
export const MASTER_SLOT = MAX_TRACKS;
/** Capture records with this slot carry raw input recorded for latency calibration. */
export const CALIBRATION_SLOT = MAX_TRACKS + 1;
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
  /** Cycle range in effect (ticks), so the UI can fold cycle passes. */
  cycleStartTick: 13,
  cycleEndTick: 14,
  cycleOn: 15,
  /** Track slot + 1 whose monitoring the feedback detector just switched off (the UI clears it). */
  feedback: 16,
  /** Capture-ring overruns since start (recorded audio was dropped). */
  captureOverruns: 17,
  /** Engine sample (engineSamples clock) where the calibration burst starts; -1 when not calibrating. */
  calibrateAt: 18,
  /** Plug-in delay compensation in samples (slowest track chain plus master inserts). */
  pdcLatency: 19,
} as const;
const TRANSPORT_FIELDS = 24;

/**
 * Live MIDI the engine actually played, stamped with the playhead position.
 * Single producer (audio thread), single consumer (UI). Each record:
 * [tick, engineSamples, playing(0/1), kind, d1, d2].
 */
export const LIVE_RECORD_FIELDS = 6;
export const LIVE_RING_CAPACITY = 8192;

export class SharedState {
  readonly buffer: ArrayBufferLike;
  readonly meters: Float32Array;
  readonly transport: Float64Array;
  /** [writeIndex] in records; the reader keeps its own read index. */
  private readonly liveHeader: Int32Array;
  private readonly live: Float64Array;
  private liveRead = 0;

  constructor(buffer?: ArrayBufferLike) {
    const meterBytes = METER_SLOTS * METER_FIELDS * 4;
    const transportBytes = TRANSPORT_FIELDS * 8;
    const headerBytes = 8;
    const liveBytes = LIVE_RING_CAPACITY * LIVE_RECORD_FIELDS * 8;
    const bytes = meterBytes + transportBytes + headerBytes + liveBytes;
    this.buffer = buffer ?? (typeof SharedArrayBuffer !== 'undefined' ? new SharedArrayBuffer(bytes) : new ArrayBuffer(bytes));
    this.meters = new Float32Array(this.buffer, 0, METER_SLOTS * METER_FIELDS);
    this.transport = new Float64Array(this.buffer, meterBytes, TRANSPORT_FIELDS);
    this.liveHeader = new Int32Array(this.buffer, meterBytes + transportBytes, 2);
    this.live = new Float64Array(this.buffer, meterBytes + transportBytes + headerBytes, LIVE_RING_CAPACITY * LIVE_RECORD_FIELDS);
    this.liveRead = Atomics.load(this.liveHeader, 0);
  }

  /** Audio thread: publish one live event. Old events are overwritten if the UI falls far behind. */
  pushLive(tick: number, samples: number, playing: boolean, kind: number, d1: number, d2: number): void {
    const w = Atomics.load(this.liveHeader, 0);
    const o = (w % LIVE_RING_CAPACITY) * LIVE_RECORD_FIELDS;
    const l = this.live;
    l[o] = tick;
    l[o + 1] = samples;
    l[o + 2] = playing ? 1 : 0;
    l[o + 3] = kind;
    l[o + 4] = d1;
    l[o + 5] = d2;
    Atomics.store(this.liveHeader, 0, (w + 1) | 0);
  }

  /** UI thread: calls `fn` for every live event published since the last call. */
  drainLive(fn: (tick: number, samples: number, playing: boolean, kind: number, d1: number, d2: number) => void): void {
    const w = Atomics.load(this.liveHeader, 0);
    if (w - this.liveRead > LIVE_RING_CAPACITY) this.liveRead = w - LIVE_RING_CAPACITY;
    const l = this.live;
    for (; this.liveRead !== w; this.liveRead = (this.liveRead + 1) | 0) {
      const o = (this.liveRead % LIVE_RING_CAPACITY) * LIVE_RECORD_FIELDS;
      fn(l[o]!, l[o + 1]!, l[o + 2]! > 0.5, l[o + 3]!, l[o + 4]!, l[o + 5]!);
    }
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
