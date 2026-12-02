import { describe, expect, it } from 'vitest';
import { averageSpectrum, peak, rms, toneLevel } from '../../analysis';
import { PitchDetector } from '../../pitch';
import { SR, playNote, renderInstrument } from '../testing/render';
import { VocalSynth } from './vocal-synth';

const DRY = { ensemble: 1, vibrato: 0, breath: 0, attack: 0.01 };
/** Energy in a band (Hz) of the average spectrum. */
function band(x: Float32Array, lo: number, hi: number): number {
  const s = averageSpectrum(x, 4096);
  let e = 0;
  for (let i = Math.round((lo * 4096) / SR); i <= Math.round((hi * 4096) / SR); i++) e += s[i]! ** 2;
  return e;
}

describe('VocalSynth (E13)', () => {
  it('a single singer is in tune', () => {
    const { left } = renderInstrument(new VocalSynth(SR), DRY, 0.6, playNote(57, 1, 0.55));
    const hz = new PitchDetector(SR).detect(left.slice(8820, 8820 + 4096))?.hz ?? 0;
    expect(Math.abs(1200 * Math.log2(hz / 220))).toBeLessThan(5);
  });

  it('vowels put their energy where their formants are: A around 650 Hz, I around 1.9 kHz', () => {
    const a = renderInstrument(new VocalSynth(SR), { ...DRY, vowel: 0 }, 0.8, playNote(45, 1, 0.75)).left.subarray(8820);
    const i = renderInstrument(new VocalSynth(SR), { ...DRY, vowel: 2 }, 0.8, playNote(45, 1, 0.75)).left.subarray(8820);
    const ratio = (x: Float32Array) => band(x, 1700, 2100) / band(x, 550, 750);
    expect(ratio(i)).toBeGreaterThan(ratio(a) * 4);
  });

  it('a larger Size raises the formants (a child against a bass)', () => {
    const low = renderInstrument(new VocalSynth(SR), { ...DRY, vowel: 0, size: 0 }, 0.8, playNote(45, 1, 0.75)).left.subarray(8820);
    const high = renderInstrument(new VocalSynth(SR), { ...DRY, vowel: 0, size: 1 }, 0.8, playNote(45, 1, 0.75)).left.subarray(8820);
    const centroid = (x: Float32Array) => band(x, 800, 1400) / band(x, 400, 700);
    expect(centroid(high)).toBeGreaterThan(centroid(low) * 1.5);
  });

  it('an ensemble spreads across the stereo field; chords stay bounded and end', () => {
    const synth = new VocalSynth(SR);
    const { left, right } = renderInstrument(synth, { ensemble: 12, spread: 1, vowelMotion: 1, motionRate: 2, breath: 1, release: 0.1 }, 2, (s, b) => {
      if (b === 0) for (const n of [48, 55, 60, 64]) s.noteOn(n, 1);
      if (b === 150) for (const n of [48, 55, 60, 64]) s.noteOff(n);
    });
    let diff = 0;
    for (let i = 8820; i < 17640; i++) diff += Math.abs(left[i]! - right[i]!);
    expect(diff / 8820).toBeGreaterThan(0.005);
    expect(rms(left, 8820, 17640)).toBeGreaterThan(0.01);
    expect(Math.max(peak(left), peak(right))).toBeLessThan(2);
    expect(toneLevel(left, SR, 130.8, 8820, 17640)).toBeGreaterThan(0);
    expect(synth.isIdle()).toBe(true);
  });
});
