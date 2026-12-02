import { describe, expect, it } from 'vitest';
import { averageSpectrum, peak, rms, spectralCentroid, toneLevel } from '../../analysis';
import { SR, playNote, renderInstrument } from '../testing/render';
import { FM_ALGORITHMS, FmSynth } from './fm-synth';

const PURE = { algorithm: 7, op1Level: 1, op2Level: 0, op3Level: 0, op4Level: 0, op1Sustain: 1, op1Velocity: 0, spread: 0 };

describe('FmSynth (E3)', () => {
  it('a lone carrier is a sine in tune at A4', () => {
    const { left } = renderInstrument(new FmSynth(SR), PURE, 0.5, playNote(69, 1, 0.4));
    const at440 = toneLevel(left, SR, 440, 4410, 17640);
    expect(at440).toBeGreaterThan(0.1);
    expect(toneLevel(left, SR, 880, 4410, 17640)).toBeLessThan(at440 * 0.01);
  });

  it('modulation adds harmonics, more with modulator level and with velocity', () => {
    const base = { algorithm: 0, op1Level: 1, op2Ratio: 1, op2Level: 0.4, op3Level: 0, op4Level: 0, op1Sustain: 1, op2Sustain: 1, op2Velocity: 1, spread: 0 };
    const centroid = (state: Record<string, number>, vel: number) => spectralCentroid(averageSpectrum(renderInstrument(new FmSynth(SR), state, 0.5, playNote(57, vel, 0.45)).left.subarray(4410, 17640)), SR);
    const soft = centroid(base, 0.3);
    const hard = centroid(base, 1);
    const more = centroid({ ...base, op2Level: 0.9 }, 1);
    expect(hard).toBeGreaterThan(soft * 1.3);
    expect(more).toBeGreaterThan(hard);
  });

  it('feedback on operator 4 turns its sine towards a saw', () => {
    const solo = { algorithm: 7, op1Level: 0, op2Level: 0, op3Level: 0, op4Level: 1, op4Ratio: 1, op4Sustain: 1, op4Velocity: 0, spread: 0 };
    const plain = renderInstrument(new FmSynth(SR), solo, 0.4, playNote(57, 1, 0.35)).left;
    const fed = renderInstrument(new FmSynth(SR), { ...solo, feedback: 0.6 }, 0.4, playNote(57, 1, 0.35)).left;
    expect(toneLevel(fed, SR, 440, 4410, 13230)).toBeGreaterThan(toneLevel(plain, SR, 440, 4410, 13230) * 5 + 0.005);
  });

  it('every algorithm sounds, stays bounded and goes idle after release', () => {
    for (let a = 0; a < FM_ALGORITHMS.length; a++) {
      const synth = new FmSynth(SR);
      const { left } = renderInstrument(synth, { algorithm: a, feedback: 0.5, op1Release: 0.05, op2Release: 0.05, op3Release: 0.05, op4Release: 0.05 }, 1, (s, b) => {
        if (b === 0) for (const n of [48, 55, 60, 64]) s.noteOn(n, 0.9);
        if (b === 100) for (const n of [48, 55, 60, 64]) s.noteOff(n);
      });
      expect(rms(left, 0, 12800), `algorithm ${a + 1}`).toBeGreaterThan(0.01);
      expect(peak(left)).toBeLessThan(2);
      expect(synth.isIdle(), `algorithm ${a + 1} idle`).toBe(true);
    }
  });

  it('fixed-frequency operators ignore the key', () => {
    const state = { ...PURE, op1Fixed: 1, op1Freq: 1000 };
    const a = renderInstrument(new FmSynth(SR), state, 0.3, playNote(40, 1, 0.25)).left;
    const b = renderInstrument(new FmSynth(SR), state, 0.3, playNote(80, 1, 0.25)).left;
    expect(toneLevel(a, SR, 1000, 2205, 11025)).toBeGreaterThan(0.1);
    expect(toneLevel(b, SR, 1000, 2205, 11025)).toBeGreaterThan(0.1);
  });

  it('mono glide slides between notes', () => {
    const { left } = renderInstrument(new FmSynth(SR), { ...PURE, voiceMode: 2, glide: 0.2 }, 1, (s, b) => {
      if (b === 0) s.noteOn(57, 1);
      if (b === 100) s.noteOn(69, 1);
    });
    // Mid-glide the pitch is between 220 and 440 Hz; at the end it is 440.
    const end = toneLevel(left, SR, 440, 30000, 40000);
    expect(end).toBeGreaterThan(0.1);
    expect(toneLevel(left, SR, 220, 30000, 40000)).toBeLessThan(end * 0.05);
  });
});
