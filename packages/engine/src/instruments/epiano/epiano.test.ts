import { describe, expect, it } from 'vitest';
import { peak, rms, toneLevel } from '../../analysis';
import { SR, playNote, renderInstrument } from '../testing/render';
import { EPiano } from './epiano';

const harmonics = (x: Float32Array, f: number, from: number, to: number) => {
  const h1 = toneLevel(x, SR, f, from, to);
  return (toneLevel(x, SR, 2 * f, from, to) + toneLevel(x, SR, 3 * f, from, to)) / h1;
};

describe('EPiano (E6)', () => {
  it('plays in tune with a clean fundamental when played softly', () => {
    const { left } = renderInstrument(new EPiano(SR), { hammer: 0, bell: 0 }, 1, playNote(57, 0.3, 0.9));
    const f1 = toneLevel(left, SR, 220, 4410, 22050);
    expect(f1).toBeGreaterThan(0.01);
    expect(toneLevel(left, SR, 233.08, 4410, 22050)).toBeLessThan(f1 * 0.05);
  });

  it('barks when played hard: more harmonics at higher velocity, and more with the pickup closer', () => {
    const soft = renderInstrument(new EPiano(SR), { bell: 0, hammer: 0 }, 0.6, playNote(57, 0.3, 0.5)).left;
    const hard = renderInstrument(new EPiano(SR), { bell: 0, hammer: 0 }, 0.6, playNote(57, 1, 0.5)).left;
    const close = renderInstrument(new EPiano(SR), { bell: 0, hammer: 0, pickup: 1 }, 0.6, playNote(57, 1, 0.5)).left;
    expect(harmonics(hard, 220, 2205, 13230)).toBeGreaterThan(harmonics(soft, 220, 2205, 13230) * 1.5);
    expect(harmonics(close, 220, 2205, 13230)).toBeGreaterThan(harmonics(hard, 220, 2205, 13230));
    expect(rms(hard, 2205, 13230)).toBeGreaterThan(rms(soft, 2205, 13230) * 2);
  });

  it('low notes ring longer than high ones, and the damper stops them on release', () => {
    const decayRatio = (note: number) => {
      const { left } = renderInstrument(new EPiano(SR), { hammer: 0, damper: 0 }, 2.2, playNote(note, 0.8, 2.1));
      return rms(left, 70000, 88200) / rms(left, 2205, 11025);
    };
    expect(decayRatio(40)).toBeGreaterThan(decayRatio(84) * 3);
    const { left } = renderInstrument(new EPiano(SR), { release: 0.05 }, 1, playNote(48, 0.8, 0.3));
    expect(rms(left, 30000, 44100)).toBeLessThan(rms(left, 2205, 11025) * 0.01);
  });

  it('the bell adds a short high strike tone in the Tine model', () => {
    const plain = renderInstrument(new EPiano(SR), { bell: 0, hammer: 0 }, 0.4, playNote(60, 1, 0.3)).left;
    const bell = renderInstrument(new EPiano(SR), { bell: 1, hammer: 0 }, 0.4, playNote(60, 1, 0.3)).left;
    const f = 261.63 * 7.1;
    expect(toneLevel(bell, SR, f, 0, 2205)).toBeGreaterThan(toneLevel(plain, SR, f, 0, 2205) * 4);
  });

  it('the Reed model is hollower: a stronger third harmonic than the Tine', () => {
    const tine = renderInstrument(new EPiano(SR), { model: 0, bell: 0, hammer: 0 }, 0.6, playNote(57, 0.6, 0.5)).left;
    const reed = renderInstrument(new EPiano(SR), { model: 1, bell: 0, hammer: 0 }, 0.6, playNote(57, 0.6, 0.5)).left;
    const third = (x: Float32Array) => toneLevel(x, SR, 660, 2205, 13230) / toneLevel(x, SR, 220, 2205, 13230);
    expect(third(reed)).toBeGreaterThan(third(tine) * 2);
  });

  it('stereo tremolo moves the level between the sides; everything goes idle', () => {
    const ep = new EPiano(SR);
    const { left, right } = renderInstrument(ep, { tremDepth: 1, tremRate: 4, autopan: 1, release: 0.05, phaser: 0.5, chorus: 0.5, drive: 0.5, eqHigh: 6 }, 3, playNote(60, 0.9, 1));
    const lEarly = rms(left, 0, 5512);
    const rEarly = rms(right, 0, 5512);
    expect(Math.abs(lEarly - rEarly) / (lEarly + rEarly)).toBeGreaterThan(0.1);
    expect(peak(left)).toBeLessThan(1.5);
    expect(ep.isIdle()).toBe(true);
  });
});
