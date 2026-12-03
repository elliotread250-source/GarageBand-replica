import { describe, expect, it } from 'vitest';
import { PitchDetector } from '../pitch';
import { correctionRatio, psolaShift } from './psola';
import { resample } from './wsola';

const SR = 44100;

/** A sung "ah": harmonics of f0 shaped by formants at 700 and 1200 Hz. */
function vowel(f0: number, seconds: number): Float32Array {
  const x = new Float32Array(Math.round(seconds * SR));
  const formant = (f: number) => 1 / (1 + ((f - 700) / 90) ** 2) + 0.5 / (1 + ((f - 1200) / 110) ** 2) + 0.02;
  for (let h = 1; h * f0 < 5000; h++) {
    const amp = formant(h * f0) * 0.15;
    for (let i = 0; i < x.length; i++) x[i] = x[i]! + amp * Math.sin((2 * Math.PI * h * f0 * i) / SR);
  }
  return x;
}

function pitchOf(x: Float32Array, at = 0.5): number {
  const det = new PitchDetector(SR, 4096);
  return det.detect(x.subarray(Math.round(at * SR), Math.round(at * SR) + 4096))!.hz;
}

/** Energy of a band, by correlation with sines across it. */
function band(x: Float32Array, lo: number, hi: number): number {
  let e = 0;
  const from = Math.round(0.3 * SR);
  const n = 8192;
  for (let f = lo; f <= hi; f += 10) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i++) {
      re += x[from + i]! * Math.cos((2 * Math.PI * f * i) / SR);
      im += x[from + i]! * Math.sin((2 * Math.PI * f * i) / SR);
    }
    e += re * re + im * im;
  }
  return e;
}

const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

describe('PSOLA pitch shifting', () => {
  it('transposes a voice by +5 semitones, keeping its length and its formants', () => {
    const x = vowel(150, 1);
    const ratio = 2 ** (5 / 12);
    const y = psolaShift(x, SR, () => ratio);
    expect(y.length).toBe(x.length);
    expect(Math.abs(cents(pitchOf(y), 150 * ratio))).toBeLessThan(8);
    // A plain speed-up would move the 700 Hz formant to about 935 Hz; PSOLA keeps it near 700.
    const naive = resample(x, ratio);
    const keep = band(y, 640, 760) / band(y, 880, 1000);
    const moved = band(naive, 640, 760) / band(naive, 880, 1000);
    expect(keep).toBeGreaterThan(moved * 3);
  });

  it('transposes down an octave', () => {
    const y = psolaShift(vowel(220, 1), SR, () => 0.5);
    expect(Math.abs(cents(pitchOf(y), 110))).toBeLessThan(10);
  });
});

describe('Pitch Correction', () => {
  it('pulls a sharp note onto the semitone at 100, and leaves it alone at 0', () => {
    const sharp = 220 * 2 ** (35 / 1200);
    const x = vowel(sharp, 1.2);
    const fixed = psolaShift(x, SR, correctionRatio(100, null));
    expect(Math.abs(cents(pitchOf(fixed, 0.7), 220))).toBeLessThan(6);
    const untouched = psolaShift(x, SR, correctionRatio(0, null));
    expect(Math.abs(cents(pitchOf(untouched, 0.7), sharp))).toBeLessThan(6);
  });

  it('Limit to Key snaps to the nearest note of the scale', () => {
    // 230 Hz sits between A3 (in C major) and A#3 (not in it).
    const x = vowel(230, 1.2);
    const chromatic = pitchOf(psolaShift(x, SR, correctionRatio(100, null)), 0.7);
    const inKey = pitchOf(psolaShift(x, SR, correctionRatio(100, { root: 0, mode: 'major' })), 0.7);
    expect(Math.abs(cents(chromatic, 233.08))).toBeLessThan(8);
    expect(Math.abs(cents(inKey, 220))).toBeLessThan(8);
  });
});
