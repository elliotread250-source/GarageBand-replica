import { describe, expect, it } from 'vitest';
import { averageSpectrum, peak, rms, spectralCentroid, toneLevel } from '../../analysis';
import { PitchDetector } from '../../pitch';
import { midiToHz } from '../../util/math';
import { SR, playNote, renderInstrument } from '../testing/render';
import { Clav, PluckedString } from './pluck';

const cents = (hz: number, ref: number) => 1200 * Math.log2(hz / ref);
const pitchOf = (x: Float32Array, from: number) => new PitchDetector(SR).detect(x.slice(from, from + 4096))?.hz ?? 0;

describe('PluckedString (E11)', () => {
  it('is in tune within 3 cents from a low E to a high E', () => {
    for (const note of [40, 52, 64, 76, 88]) {
      const { left } = renderInstrument(new PluckedString(SR), { sympathetic: 0, bodyMix: 0, fretNoise: 0 }, 0.5, playNote(note, 0.8, 0.45));
      expect(Math.abs(cents(pitchOf(left, 4410), midiToHz(note))), `note ${note}`).toBeLessThan(3);
    }
  });

  it('decays on its own, faster for high notes, and stops on release', () => {
    const ratio = (note: number) => {
      const { left } = renderInstrument(new PluckedString(SR), { sympathetic: 0 }, 2, playNote(note, 0.8, 1.9));
      return rms(left, 66150, 77175) / rms(left, 2205, 13230);
    };
    expect(ratio(40)).toBeGreaterThan(ratio(76) * 2);
    expect(ratio(52)).toBeLessThan(0.7);
    const { left } = renderInstrument(new PluckedString(SR), { release: 0.05, sympathetic: 0 }, 1, playNote(52, 0.8, 0.3));
    expect(rms(left, 30000, 44100)).toBeLessThan(rms(left, 2205, 11025) * 0.01);
  });

  it('a hard pick is brighter than a soft one; a palm mute is short and dark', () => {
    const centroid = (state: Record<string, number>, vel = 0.9) => spectralCentroid(averageSpectrum(renderInstrument(new PluckedString(SR), { sympathetic: 0, bodyMix: 0, ...state }, 0.4, playNote(52, vel, 0.35)).left.subarray(0, 8192)), SR);
    expect(centroid({ hardness: 1 })).toBeGreaterThan(centroid({ hardness: 0.1 }) * 1.2);
    const open = renderInstrument(new PluckedString(SR), { sympathetic: 0 }, 1, playNote(52, 0.3, 0.9)).left;
    const muted = renderInstrument(new PluckedString(SR), { sympathetic: 0, muteVelocity: 64 }, 1, playNote(52, 0.3, 0.9)).left;
    expect(rms(muted, 22050, 33075)).toBeLessThan(rms(open, 22050, 33075) * 0.2);
  });

  it('legato: a hammer-on changes pitch without a new pluck, a slide glides', () => {
    const { left } = renderInstrument(new PluckedString(SR), { voiceMode: 2, sympathetic: 0, fretNoise: 0 }, 1, (s, b) => {
      if (b === 0) s.noteOn(52, 0.9);
      if (b === 100) s.noteOn(54, 0.9);
    });
    expect(Math.abs(cents(pitchOf(left, 25000), midiToHz(54)))).toBeLessThan(5);
    const slide = renderInstrument(new PluckedString(SR), { voiceMode: 2, glide: 0.3, sympathetic: 0, fretNoise: 0 }, 1, (s, b) => {
      if (b === 0) s.noteOn(52, 0.9);
      if (b === 100) s.noteOn(57, 0.9);
    }).left;
    const mid = pitchOf(slide, 12800 + 4000);
    expect(mid).toBeGreaterThan(midiToHz(52) * 1.02);
    expect(mid).toBeLessThan(midiToHz(57) * 0.98);
  });

  it('every body and the buzz stay bounded; the voice goes idle', () => {
    for (let body = 0; body < 6; body++) {
      const s = new PluckedString(SR);
      const { left } = renderInstrument(s, { body, buzz: body === 5 ? 0.8 : 0, sympathetic: 0.8, release: 0.1 }, 3, (p, b) => {
        if (b === 0) for (const n of [40, 47, 52, 56, 59, 64]) p.noteOn(n, 1);
        if (b === 50) for (const n of [40, 47, 52, 56, 59, 64]) p.noteOff(n);
      });
      expect(rms(left, 0, 6400), `body ${body}`).toBeGreaterThan(0.005);
      expect(peak(left)).toBeLessThan(2);
      expect(s.isIdle(), `body ${body} idle`).toBe(true);
    }
  });
});

describe('Clav (E7)', () => {
  it('is in tune and the bridge pickup is brighter than the neck pickup', () => {
    const bridge = renderInstrument(new Clav(SR), { pickups: 0 }, 0.5, playNote(57, 0.8, 0.45)).left;
    const neck = renderInstrument(new Clav(SR), { pickups: 1 }, 0.5, playNote(57, 0.8, 0.45)).left;
    expect(Math.abs(cents(pitchOf(neck, 4410), 220))).toBeLessThan(5);
    // Brightness: the mean harmonic number over the first ten harmonics.
    const bright = (x: Float32Array) => {
      let sum = 0;
      let weighted = 0;
      for (let k = 1; k <= 10; k++) {
        const h = toneLevel(x, SR, 220 * k, 2205, 13230);
        sum += h;
        weighted += k * h;
      }
      return weighted / sum;
    };
    expect(bright(bridge)).toBeGreaterThan(bright(neck) * 1.2);
  });

  it('the damper shortens the note; out-of-phase pickups thin the fundamental', () => {
    const open = renderInstrument(new Clav(SR), {}, 1, playNote(57, 0.8, 0.95)).left;
    const damped = renderInstrument(new Clav(SR), { damper: 1 }, 1, playNote(57, 0.8, 0.95)).left;
    expect(rms(damped, 22050, 33075)).toBeLessThan(rms(open, 22050, 33075) * 0.3);
    const both = renderInstrument(new Clav(SR), { pickups: 2 }, 0.5, playNote(57, 0.8, 0.45)).left;
    const outPhase = renderInstrument(new Clav(SR), { pickups: 3 }, 0.5, playNote(57, 0.8, 0.45)).left;
    const fundRatio = (x: Float32Array) => toneLevel(x, SR, 220, 2205, 13230) / rms(x, 2205, 13230);
    expect(fundRatio(outPhase)).toBeLessThan(fundRatio(both));
  });

  it('wah, phaser and drive stay bounded and the clav goes idle', () => {
    const clav = new Clav(SR);
    const { left } = renderInstrument(clav, { wah: 1, phaser: 1, drive: 1 }, 2, (c, b) => {
      if (b === 0) for (const n of [48, 55, 60, 64]) c.noteOn(n, 1);
      if (b === 30) for (const n of [48, 55, 60, 64]) c.noteOff(n);
    });
    expect(rms(left, 0, 3840)).toBeGreaterThan(0.005);
    expect(peak(left)).toBeLessThan(2);
    expect(clav.isIdle()).toBe(true);
  });
});
