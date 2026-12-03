import { pedalboardState } from '@gbr/engine';
import { describe, expect, it } from 'vitest';
import { insertPedal, movePedal, parallelSection, readBoard, readMacros, removePedal, writeBoard } from './pedalboard-model';

describe('pedalboard model', () => {
  const state = { ...pedalboardState([['Clean Boost', [0.2]], ['Blue Echo'], ['Classic Wah', [0.9]]]), m0slot: 3, m0knob: 0 };
  it('reads the pedals in order', () => {
    expect(readBoard(state).map((p) => p.type)).toEqual([12, 27, 33]);
    expect(readBoard(state)[0]!.knobs[0]).toBe(0.2);
  });
  it('moves a pedal and keeps its macro pointing at it', () => {
    const next = writeBoard(state, movePedal(readBoard(state), 2, 0));
    expect(readBoard(next).map((p) => p.type)).toEqual([33, 12, 27]);
    expect(readMacros(next)[0]!.slot).toBe(1);
  });
  it('clears a macro whose pedal is removed and frees the slot', () => {
    const next = writeBoard(state, removePedal(readBoard(state), 2));
    expect(readBoard(next)).toHaveLength(2);
    expect(next.s2type).toBe(0);
    expect(readMacros(next)[0]!.slot).toBe(0);
  });
  it('inserts new pedals with default controls', () => {
    const next = writeBoard(state, insertPedal(readBoard(state), 1, 1));
    expect(readBoard(next).map((p) => p.type)).toEqual([12, 1, 27, 33]);
    expect(readBoard(next)[1]!.knobs[0]).toBe(0.7);
    expect(readMacros(next)[0]!.slot).toBe(4);
  });
  it('knows which pedals are inside a Splitter/Mixer section', () => {
    const par = readBoard(pedalboardState([['Clean Boost'], ['Splitter'], ['Blue Echo'], ['Mixer'], ['Gate Keeper']]));
    expect(parallelSection(par)).toEqual([false, false, true, false, false]);
  });
});
