/**
 * Recorded input on its way from the audio thread to the UI: a single-producer,
 * single-consumer ring of float records [slot, frames, channels, posHigh, posLow,
 * ...interleaved samples]. Positions are split in two floats so they stay exact.
 */
const HEADER = 5;
const SPLIT = 65536;

export class CaptureRing {
  readonly buffer: SharedArrayBuffer | ArrayBuffer;
  private readonly head: Int32Array; // [write, read, overruns]
  private readonly data: Float32Array;
  private readonly capacity: number;

  constructor(buffer?: SharedArrayBuffer | ArrayBuffer, capacity = 1 << 22) {
    const bytes = 16 + capacity * 4;
    this.buffer = buffer ?? (typeof SharedArrayBuffer !== 'undefined' ? new SharedArrayBuffer(bytes) : new ArrayBuffer(bytes));
    this.head = new Int32Array(this.buffer, 0, 4);
    this.capacity = (this.buffer.byteLength - 16) / 4;
    this.data = new Float32Array(this.buffer, 16, this.capacity);
  }

  /** Audio thread. Returns false (and counts an overrun) when the UI has fallen too far behind. */
  write(slot: number, pos: number, l: Float32Array, r: Float32Array | null, offset: number, frames: number): boolean {
    const channels = r ? 2 : 1;
    const size = HEADER + frames * channels;
    const w = Atomics.load(this.head, 0);
    const rd = Atomics.load(this.head, 1);
    const used = (w - rd + this.capacity) % this.capacity;
    if (used + size >= this.capacity - 1) {
      Atomics.add(this.head, 2, 1);
      return false;
    }
    const d = this.data;
    const cap = this.capacity;
    let o = w;
    const put = (v: number) => {
      d[o] = v;
      o = o + 1 === cap ? 0 : o + 1;
    };
    put(slot);
    put(frames);
    put(channels);
    put(Math.floor(pos / SPLIT));
    put(pos - Math.floor(pos / SPLIT) * SPLIT);
    for (let i = 0; i < frames; i++) {
      put(l[offset + i]!);
      if (r) put(r[offset + i]!);
    }
    Atomics.store(this.head, 0, o);
    return true;
  }

  overruns(): number {
    return Atomics.load(this.head, 2);
  }

  /** UI thread: hands each record (samples copied, interleaved) to `sink`. */
  drain(sink: (slot: number, pos: number, channels: number, samples: Float32Array) => void): void {
    const d = this.data;
    const cap = this.capacity;
    let o = Atomics.load(this.head, 1);
    const w = Atomics.load(this.head, 0);
    const get = () => {
      const v = d[o]!;
      o = o + 1 === cap ? 0 : o + 1;
      return v;
    };
    while (o !== w) {
      const slot = get();
      const frames = get();
      const channels = get();
      const pos = get() * SPLIT + get();
      const samples = new Float32Array(frames * channels);
      for (let i = 0; i < samples.length; i++) samples[i] = get();
      sink(slot, pos, channels, samples);
    }
    Atomics.store(this.head, 1, o);
  }
}
