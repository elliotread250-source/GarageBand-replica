import type { Instrument, ParamValues, ProcessContext } from '../../types';
import { setState } from '../../types';

export const SR = 44100;
export const CTX: ProcessContext = { sampleRate: SR, tempo: 120, playing: false, beat: 0 };

/** Renders an instrument for `seconds`, calling `play` before every 128-sample block. */
export function renderInstrument(inst: Instrument, state: ParamValues, seconds: number, play: (inst: Instrument, block: number, time: number) => void) {
  setState(inst, state);
  const frames = Math.ceil((seconds * SR) / 128) * 128;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let pos = 0, block = 0; pos < frames; pos += 128, block++) {
    play(inst, block, pos / SR);
    inst.process(left, right, pos, 128, CTX);
  }
  return { left, right };
}

/** One note held from block 0 for `holdSeconds`. */
export function playNote(note: number, velocity: number, holdSeconds: number) {
  const off = Math.round((holdSeconds * SR) / 128);
  return (inst: Instrument, block: number) => {
    if (block === 0) inst.noteOn(note, velocity);
    if (block === off) inst.noteOff(note);
  };
}
