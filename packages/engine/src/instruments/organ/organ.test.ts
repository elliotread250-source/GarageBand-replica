import { describe, expect, it } from 'vitest';
import { peak, rms, toneLevel } from '../../analysis';
import { SR, playNote, renderInstrument } from '../testing/render';
import { Organ } from './organ';

const DRY = { rotaryOn: 0, drive: 0, vibratoOn: 0, click: 0, leakage: 0 };
const bars = (values: number[]) => Object.fromEntries(values.map((v, i) => [`drawbar${i + 1}`, v]));

describe('Organ (E5)', () => {
  it('each drawbar adds its footage: 8\' is the fundamental, 4\' an octave, 2⅔\' a twelfth', () => {
    const { left } = renderInstrument(new Organ(SR), { ...DRY, ...bars([0, 0, 8, 8, 8, 0, 0, 0, 0]) }, 0.5, playNote(57, 1, 0.45));
    const f = 220;
    const h1 = toneLevel(left, SR, f, 2205, 17640);
    expect(h1).toBeGreaterThan(0.02);
    expect(toneLevel(left, SR, 2 * f, 2205, 17640)).toBeGreaterThan(h1 * 0.7);
    expect(toneLevel(left, SR, 3 * f, 2205, 17640)).toBeGreaterThan(h1 * 0.7);
    expect(toneLevel(left, SR, 4 * f, 2205, 17640)).toBeLessThan(h1 * 0.05);
  });

  it('drawbar steps are about 3 dB apart', () => {
    const level = (bar: number) => toneLevel(renderInstrument(new Organ(SR), { ...DRY, ...bars([0, 0, bar, 0, 0, 0, 0, 0, 0]) }, 0.4, playNote(57, 1, 0.35)).left, SR, 220, 2205, 13230);
    expect(20 * Math.log10(level(8) / level(6))).toBeCloseTo(6, 0);
  });

  it('sustains at a steady level while held and stops quickly on release (no decay)', () => {
    const { left } = renderInstrument(new Organ(SR), DRY, 2, playNote(60, 1, 1.5));
    expect(rms(left, 60000, 66000) / rms(left, 5000, 11000)).toBeGreaterThan(0.95);
    expect(rms(left, 70000, 80000)).toBeLessThan(1e-4);
  });

  it('percussion decays and only fires on the first key of a legato phrase (single trigger)', () => {
    const third = 220 * 3;
    const { left } = renderInstrument(new Organ(SR), { ...DRY, ...bars([0, 0, 8, 0, 0, 0, 0, 0, 0]), percussion: 1, percHarmonic: 1, percFast: 1 }, 2, (o, b) => {
      if (b === 0) o.noteOn(57, 1);
      if (b === 200) o.noteOn(64, 1);
    });
    const early = toneLevel(left, SR, third, 0, 4410);
    const later = toneLevel(left, SR, third, 17640, 22050);
    expect(early).toBeGreaterThan(later * 8);
    // E4's third harmonic (≈ 988 Hz) never appears: the second key was played legato.
    const e4third = 329.63 * 3;
    expect(toneLevel(left, SR, e4third, 25600, 30000)).toBeLessThan(early * 0.05);
  });

  it('key click adds a short burst at the start', () => {
    const plain = renderInstrument(new Organ(SR), DRY, 0.3, playNote(60, 1, 0.25)).left;
    const clicky = renderInstrument(new Organ(SR), { ...DRY, click: 1 }, 0.3, playNote(60, 1, 0.25)).left;
    let diff = 0;
    for (let i = 0; i < 256; i++) diff = Math.max(diff, Math.abs(clicky[i]! - plain[i]!));
    expect(diff).toBeGreaterThan(0.01);
  });

  it('a split plays the lower manual with its own drawbars, and pedals below', () => {
    const state = { ...DRY, split: 60, pedalSplit: 48, ...bars([0, 0, 0, 8, 0, 0, 0, 0, 0]), lower1: 0, lower3: 8, lower4: 0, pedal16: 8, pedal8: 0 };
    const upper = renderInstrument(new Organ(SR), state, 0.3, playNote(69, 1, 0.25)).left;
    expect(toneLevel(upper, SR, 880, 2205, 11025)).toBeGreaterThan(toneLevel(upper, SR, 440, 2205, 11025) * 10);
    const lower = renderInstrument(new Organ(SR), state, 0.3, playNote(57, 1, 0.25)).left;
    expect(toneLevel(lower, SR, 220, 2205, 11025)).toBeGreaterThan(toneLevel(lower, SR, 440, 2205, 11025) * 10);
    const pedal = renderInstrument(new Organ(SR), state, 0.4, playNote(45, 1, 0.35)).left;
    expect(toneLevel(pedal, SR, 55, 2205, 15000)).toBeGreaterThan(0.01);
  });

  it('the transistor and pipe models, vibrato, drive and rotary stay bounded and go idle', () => {
    for (const model of [0, 1, 2]) {
      const organ = new Organ(SR);
      const { left, right } = renderInstrument(organ, { model, vibratoOn: 1, drive: 0.8, rotaryOn: 1, rotarySpeed: 2, ...bars([8, 8, 8, 8, 8, 8, 8, 8, 8]) }, 4, (o, b) => {
        if (b === 0) for (const n of [48, 52, 55, 60, 64, 67]) o.noteOn(n, 1);
        if (b === 100) for (const n of [48, 52, 55, 60, 64, 67]) o.noteOff(n);
      });
      expect(rms(left, 0, 12800), `model ${model}`).toBeGreaterThan(0.01);
      expect(peak(left) + peak(right)).toBeLessThan(4);
      expect(organ.isIdle(), `model ${model} idle`).toBe(true);
    }
  });
});
