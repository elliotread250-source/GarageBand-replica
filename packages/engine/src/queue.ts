/**
 * Lock-free single-producer / single-consumer ring of fixed-size commands.
 * The UI thread writes, the audio thread reads. Backed by a SharedArrayBuffer
 * in the app and by a plain ArrayBuffer in tests and offline renders.
 *
 * Each record is RECORD_SIZE doubles: [type, track, a, b, c, d].
 */
export const RECORD_SIZE = 6;
const HEADER_INTS = 2; // write index, read index (in records)

export const CMD = {
  noteOn: 1, // track, note, velocity(0..1)
  noteOff: 2, // track, note
  controlChange: 3, // track, controller, value(0..127)
  pitchBend: 4, // track, value(-1..1)
  aftertouch: 5, // track, value(0..1)
  allNotesOff: 6, // track (-1 = every track)
  /** track, target (see TARGET), paramIndex, value */
  setParam: 7,
  /** track, STRIP field, value */
  setStrip: 8,
  play: 10,
  stop: 11,
  /** a = position in ticks */
  locate: 12,
  /** a = bpm (only for projects without a tempo track) */
  setTempo: 13,
  /** a = on(0/1), b = start tick, c = end tick */
  setCycle: 14,
  /** a = bit flags (see METRO), b = volume 0..1, c = sound index */
  setMetronome: 15,
  /** a = gain */
  setOutputGain: 16,
  /** a = count-in bars (0 = none), b = record (0/1); starts playback with pre-roll */
  playWithCountIn: 17,
  /** Punch in: start recording at the current position while playing (a = 1) or stop recording (a = 0). */
  setRecording: 18,
  /** Latency calibration: plays a short burst and captures the raw input around it. */
  calibrate: 19,
} as const;

/** setParam targets: the instrument, or effect slot n as TARGET.effect + n. */
export const TARGET = { instrument: 0, effect: 16, masterEffect: 64, masterEcho: 96, masterReverb: 97 } as const;

export const STRIP = { gain: 0, pan: 1, mute: 2, solo: 3, echoSend: 4, reverbSend: 5, liveInput: 6 } as const;

export const METRO = { enabled: 1, whilePlaying: 2, whileRecording: 4, accentBar: 8 } as const;

export class CommandQueue {
  readonly buffer: ArrayBufferLike;
  private readonly header: Int32Array;
  private readonly data: Float64Array;
  private readonly capacity: number;

  constructor(bufferOrCapacity: ArrayBufferLike | number = 4096) {
    if (typeof bufferOrCapacity === 'number') {
      const bytes = CommandQueue.byteLength(bufferOrCapacity);
      this.buffer = typeof SharedArrayBuffer !== 'undefined' ? new SharedArrayBuffer(bytes) : new ArrayBuffer(bytes);
    } else {
      this.buffer = bufferOrCapacity;
    }
    this.header = new Int32Array(this.buffer, 0, HEADER_INTS);
    this.data = new Float64Array(this.buffer, 8);
    this.capacity = Math.floor(this.data.length / RECORD_SIZE);
  }

  static byteLength(capacity: number): number {
    return 8 + capacity * RECORD_SIZE * 8;
  }

  /** Producer side. Returns false if the queue is full (the command is dropped). */
  push(type: number, track = 0, a = 0, b = 0, c = 0, d = 0): boolean {
    const write = Atomics.load(this.header, 0);
    const next = (write + 1) % this.capacity;
    if (next === Atomics.load(this.header, 1)) return false;
    const o = write * RECORD_SIZE;
    const data = this.data;
    data[o] = type;
    data[o + 1] = track;
    data[o + 2] = a;
    data[o + 3] = b;
    data[o + 4] = c;
    data[o + 5] = d;
    Atomics.store(this.header, 0, next);
    return true;
  }

  /**
   * Consumer side. Copies the next record into `out` (length >= RECORD_SIZE)
   * and returns true, or returns false when the queue is empty.
   */
  pop(out: Float64Array): boolean {
    const read = Atomics.load(this.header, 1);
    if (read === Atomics.load(this.header, 0)) return false;
    const o = read * RECORD_SIZE;
    const data = this.data;
    out[0] = data[o]!;
    out[1] = data[o + 1]!;
    out[2] = data[o + 2]!;
    out[3] = data[o + 3]!;
    out[4] = data[o + 4]!;
    out[5] = data[o + 5]!;
    Atomics.store(this.header, 1, (read + 1) % this.capacity);
    return true;
  }
}
