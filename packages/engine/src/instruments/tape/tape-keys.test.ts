import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rms, toneLevel } from '../../analysis';
import { unregisterSoundFont } from '../../soundfont/bank';
import { programHz, registerTestGm } from '../testing/gm-font';
import { SR, renderInstrument } from '../testing/render';
import { TapeKeys } from './tape-keys';

describe('TapeKeys (E8)', () => {
  beforeAll(() => registerTestGm([48, 73, 40, 52, 53, 54, 61, 42, 11, 19]));
  afterAll(() => unregisterSoundFont('gm'));

  it('plays the chosen sound and stops when the tape runs out, even with the key held', () => {
    const { left } = renderInstrument(new TapeKeys(SR), { soundA: 2, length: 2, wow: 0, flutter: 0, hiss: 0 }, 3, (t, b) => {
      if (b === 0) t.noteOn(69, 1);
    });
    expect(toneLevel(left, SR, programHz(48), 22050, 44100)).toBeGreaterThan(0.01);
    expect(rms(left, 2.2 * SR, 2.9 * SR)).toBeLessThan(1e-4);
  });

  it('the key going up stops the strip', () => {
    const { left } = renderInstrument(new TapeKeys(SR), { soundA: 2, wow: 0, flutter: 0, hiss: 0 }, 1, (t, b) => {
      if (b === 0) t.noteOn(69, 1);
      if (b === 100) t.noteOff(69);
    });
    expect(rms(left, 0.6 * SR, 0.9 * SR)).toBeLessThan(rms(left, 0.1 * SR, 0.25 * SR) * 0.01);
  });

  it('A/B blend mixes two sounds; wow moves the pitch; hiss follows the keys', () => {
    const { left } = renderInstrument(new TapeKeys(SR), { soundA: 2, soundB: 0, blend: 0.5, wow: 0, flutter: 0, hiss: 0 }, 1, (t, b) => {
      if (b === 0) t.noteOn(69, 1);
    });
    expect(toneLevel(left, SR, programHz(48), 4410, 30000)).toBeGreaterThan(0.01);
    expect(toneLevel(left, SR, programHz(73), 4410, 30000)).toBeGreaterThan(0.01);
    const steady = renderInstrument(new TapeKeys(SR), { soundA: 2, wow: 0, flutter: 0, hiss: 0 }, 2, (t, b) => b === 0 && t.noteOn(69, 1)).left;
    const wobbly = renderInstrument(new TapeKeys(SR), { soundA: 2, wow: 1, flutter: 1, hiss: 0 }, 2, (t, b) => b === 0 && t.noteOn(69, 1)).left;
    const f = programHz(48);
    expect(toneLevel(wobbly, SR, f, 4410, 80000)).toBeLessThan(toneLevel(steady, SR, f, 4410, 80000) * 0.9);
    const hissy = renderInstrument(new TapeKeys(SR), { soundA: 2, hiss: 1, wow: 0, flutter: 0 }, 0.5, (t, b) => b === 0 && t.noteOn(69, 1)).left;
    let diff = 0;
    for (let i = 4410; i < 20000; i++) diff += (hissy[i]! - steady[i]!) ** 2;
    // Full hiss is about -60 dBFS per running strip.
    expect(Math.sqrt(diff / 15590)).toBeGreaterThan(0.0003);
  });
});
