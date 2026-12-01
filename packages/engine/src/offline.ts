import { BLOCK_SIZE } from '@gbr/shared';
import { Engine, type EngineOptions } from './engine';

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
