import { BLOCK_SIZE } from '@gbr/shared';
import { Engine, type EngineOptions } from './engine';
import { CMD } from './queue';

export interface RenderResult {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
}

export interface RenderOptions extends EngineOptions {
  /** Prepare the engine: add tracks, queue commands, start the transport. */
  setup: (engine: Engine) => void;
  /** Fixed length in seconds. */
  seconds: number;
  /** Called before each block, e.g. to queue timed commands. `time` is in seconds. */
  onBlock?: (engine: Engine, time: number) => void;
}

/** Runs the engine faster than real time and returns the rendered audio. Used by export, freeze and tests. */
export function renderOffline(options: RenderOptions): RenderResult {
  const engine = new Engine({ ...options, realtime: false });
  options.setup(engine);
  const sampleRate = engine.sampleRate;
  const total = Math.ceil((options.seconds * sampleRate) / BLOCK_SIZE) * BLOCK_SIZE;
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  for (let pos = 0; pos < total; pos += BLOCK_SIZE) {
    options.onBlock?.(engine, pos / sampleRate);
    engine.process(left, right, pos, BLOCK_SIZE);
  }
  return { left, right, sampleRate };
}

/** Builds a sorted engine event list from notes given in ticks. */
export function notesToEvents(notes: readonly { tick: number; length: number; note: number; velocity: number }[]): Int32Array {
  const rows: [number, number, number, number][] = [];
  for (const n of notes) {
    rows.push([Math.round(n.tick), 0, n.note, Math.max(1, Math.min(127, Math.round(n.velocity)))]);
    rows.push([Math.round(n.tick + Math.max(1, n.length)), 1, n.note, 0]);
  }
  // Note-offs sort before note-ons at the same tick so repeated notes retrigger cleanly.
  rows.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out = new Int32Array(rows.length * 4);
  rows.forEach((row, i) => out.set(row, i * 4));
  return out;
}

export interface SongRenderOptions {
  /** Timeline range in ticks. Rendering always starts at `startTick`. */
  startTick: number;
  endTick: number;
  /** Keep rendering after the range until the output stays below `silenceDb` for `silenceSeconds`, up to `maxTailSeconds`. */
  includeTail?: boolean;
  maxTailSeconds?: number;
  silenceDb?: number;
  silenceSeconds?: number;
  onProgress?: (fraction: number) => void;
  isCancelled?: () => boolean;
}

export class RenderCancelled extends Error {
  constructor() {
    super('Export cancelled');
  }
}

/**
 * Renders a prepared engine from startTick to endTick (plus effect tails), faster than real time.
 * The metronome is never part of an export. Returns null if cancelled.
 */
export function renderSong(engine: Engine, options: SongRenderOptions): RenderResult {
  const sr = engine.sampleRate;
  const startSec = engine.tempoMap.ticksToSeconds(options.startTick);
  const endSec = engine.tempoMap.ticksToSeconds(Math.max(options.startTick + 1, options.endTick));
  const main = Math.ceil(((endSec - startSec) * sr) / BLOCK_SIZE) * BLOCK_SIZE;
  const maxTail = options.includeTail === false ? 0 : Math.ceil(((options.maxTailSeconds ?? 10) * sr) / BLOCK_SIZE) * BLOCK_SIZE;
  const silence = Math.pow(10, (options.silenceDb ?? -90) / 20);
  const holdBlocks = Math.ceil(((options.silenceSeconds ?? 0.5) * sr) / BLOCK_SIZE);
  // Plug-in delay compensation delays everything by the same amount: render it, then drop it.
  const latency = engine.outputLatency();
  const latencyBlocks = Math.ceil(latency / BLOCK_SIZE) * BLOCK_SIZE;
  const left = new Float32Array(main + latencyBlocks + maxTail);
  const right = new Float32Array(main + latencyBlocks + maxTail);
  engine.metronome.volume = 0;
  engine.queue.push(CMD.setMetronome, 0, 0, 0, 0);
  engine.queue.push(CMD.locate, 0, options.startTick);
  engine.queue.push(CMD.play);
  let pos = 0;
  let quietBlocks = 0;
  const total = main + latencyBlocks + maxTail;
  const settled = main + latencyBlocks;
  for (; pos < total; pos += BLOCK_SIZE) {
    if (options.isCancelled?.()) throw new RenderCancelled();
    if (pos === main) engine.queue.push(CMD.stop);
    engine.process(left, right, pos, BLOCK_SIZE);
    if (pos >= settled) {
      let p = 0;
      for (let i = pos; i < pos + BLOCK_SIZE; i++) p = Math.max(p, Math.abs(left[i]!), Math.abs(right[i]!));
      quietBlocks = p < silence ? quietBlocks + 1 : 0;
      if (quietBlocks >= holdBlocks) {
        pos += BLOCK_SIZE;
        break;
      }
    }
    if (options.onProgress && (pos / BLOCK_SIZE) % 256 === 0) options.onProgress(Math.min(1, pos / main));
  }
  // Trim the trailing silence the tail detector waited through.
  const length = pos >= settled ? Math.max(settled, pos - quietBlocks * BLOCK_SIZE) : pos;
  options.onProgress?.(1);
  return { left: left.slice(latency, Math.max(latency, length)), right: right.slice(latency, Math.max(latency, length)), sampleRate: sr };
}

/** Auto Normalize: raises the level so the peak is -0.1 dBFS. Never lowers it, never clips. Returns the gain applied. */
export function normalizeInPlace(left: Float32Array, right: Float32Array, ceilingDb = -0.1): number {
  let peak = 0;
  for (let i = 0; i < left.length; i++) peak = Math.max(peak, Math.abs(left[i]!), Math.abs(right[i]!));
  const ceiling = Math.pow(10, ceilingDb / 20);
  if (peak <= 0 || peak >= ceiling) return 1;
  const gain = ceiling / peak;
  for (let i = 0; i < left.length; i++) {
    left[i] = left[i]! * gain;
    right[i] = right[i]! * gain;
  }
  return gain;
}

/**
 * Renders a loop so it repeats without a seam: the events hold two passes, both are played from tick 0, and the
 * second is kept, so whatever rings past the end of the first pass (releases, echoes, reverb) is already there
 * when the loop starts again. Returns exactly one loop length.
 */
export function renderLoop(engine: Engine, lengthTicks: number): RenderResult {
  const sr = engine.sampleRate;
  const len = Math.max(1, Math.round(engine.tempoMap.ticksToSeconds(lengthTicks) * sr));
  const latency = engine.outputLatency();
  const total = Math.ceil((2 * len + latency) / BLOCK_SIZE) * BLOCK_SIZE;
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  engine.metronome.volume = 0;
  engine.queue.push(CMD.setMetronome, 0, 0, 0, 0);
  engine.queue.push(CMD.locate, 0, 0);
  engine.queue.push(CMD.play);
  for (let pos = 0; pos < total; pos += BLOCK_SIZE) engine.process(left, right, pos, BLOCK_SIZE);
  return { left: left.slice(latency + len, latency + 2 * len), right: right.slice(latency + len, latency + 2 * len), sampleRate: sr };
}
