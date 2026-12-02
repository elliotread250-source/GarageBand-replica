import { describe, expect, it } from 'vitest';
import { averageSpectrum, peak, rms, spectralCentroid, toneLevel } from '../../analysis';
import { SR, playNote, renderInstrument } from '../testing/render';
import { FRAMES, MIP_HARMONICS, TABLE_SIZE, TABLE_STRIDE, WAVETABLES, wavetable } from './tables';
import { WavetableSynth } from './wavetable-synth';

const OPEN = { filterType: 5, ampAttack: 0.001, ampSustain: 1 };

describe('wavetables', () => {
  it('has 64 tables whose frames are normalised and finite', () => {
    expect(WAVETABLES).toHaveLength(64);
    for (let i = 0; i < 64; i++) {
      const t = wavetable(i);
      expect(t.length).toBe(FRAMES * MIP_HARMONICS.length * TABLE_STRIDE);
      let max = 0;
      for (let n = 0; n < TABLE_SIZE; n++) max = Math.max(max, Math.abs(t[n]!));
      expect(max, WAVETABLES[i]!.name).toBeGreaterThan(0.5);
      expect(max, WAVETABLES[i]!.name).toBeLessThan(1.01);
      expect(t.every(Number.isFinite), WAVETABLES[i]!.name).toBe(true);
    }
  });
});

describe('WavetableSynth (E4)', () => {
  it('plays in tune: the first frame of "Sine to Saw" is a sine at A3', () => {
    const { left } = renderInstrument(new WavetableSynth(SR), { ...OPEN, osc1Table: 0, osc1Position: 0 }, 0.4, playNote(57, 1, 0.35));
    const f = toneLevel(left, SR, 220, 2205, 13230);
    expect(f).toBeGreaterThan(0.05);
    expect(toneLevel(left, SR, 440, 2205, 13230)).toBeLessThan(f * 0.02);
  });

  it('moving the position morphs the timbre (sine → saw adds harmonics)', () => {
    const centroid = (position: number) => spectralCentroid(averageSpectrum(renderInstrument(new WavetableSynth(SR), { ...OPEN, osc1Table: 0, osc1Position: position }, 0.4, playNote(57, 1, 0.35)).left.subarray(4410, 15000)), SR);
    expect(centroid(1)).toBeGreaterThan(centroid(0) * 3);
  });

  it('stays alias-free at the top of the keyboard', () => {
    const { left } = renderInstrument(new WavetableSynth(SR), { ...OPEN, osc1Table: 3, osc1Position: 1 }, 0.3, playNote(108, 1, 0.25));
    // C8 ≈ 4186 Hz: nothing should land below the fundamental (aliases would).
    const fundamental = toneLevel(left, SR, 4186, 2205, 11025);
    expect(toneLevel(left, SR, 1500, 2205, 11025)).toBeLessThan(fundamental * 0.01);
  });

  it('unison widens the stereo image and the filter closes with its cutoff', () => {
    const wide = renderInstrument(new WavetableSynth(SR), { ...OPEN, osc1Table: 2, osc1Position: 1, osc1Unison: 7, osc1Detune: 0.4, osc1Spread: 1 }, 0.5, playNote(57, 1, 0.45));
    let diff = 0;
    for (let i = 4410; i < 15000; i++) diff += Math.abs(wide.left[i]! - wide.right[i]!);
    expect(diff / 10590).toBeGreaterThan(0.01);
    const open = renderInstrument(new WavetableSynth(SR), { osc1Table: 2, osc1Position: 1, filterType: 1, cutoff: 18000 }, 0.4, playNote(57, 1, 0.35)).left;
    const closed = renderInstrument(new WavetableSynth(SR), { osc1Table: 2, osc1Position: 1, filterType: 1, cutoff: 300, keytrack: 0 }, 0.4, playNote(57, 1, 0.35)).left;
    const c = (x: Float32Array) => spectralCentroid(averageSpectrum(x.subarray(4410, 15000)), SR);
    expect(c(closed)).toBeLessThan(c(open) * 0.5);
  });

  it('chords with every feature stay bounded and go idle', () => {
    const synth = new WavetableSynth(SR);
    const { left } = renderInstrument(synth, { osc1Table: 40, osc2Table: 20, osc2Level: 0.7, osc1Unison: 5, osc2Unison: 3, noise: 0.2, drive: 0.7, resonance: 0.9, envPosition: 1, lfoPosition: 1, lfoCutoff: 1, lfoAmp: 0.5, ampRelease: 0.1 }, 2, (s, b) => {
      if (b === 0) for (const n of [48, 55, 60, 64, 67]) s.noteOn(n, 1);
      if (b === 100) for (const n of [48, 55, 60, 64, 67]) s.noteOff(n);
    });
    expect(rms(left, 0, 12800)).toBeGreaterThan(0.01);
    expect(peak(left)).toBeLessThan(2.5);
    expect(synth.isIdle()).toBe(true);
  });
});
