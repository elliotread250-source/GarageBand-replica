import { describe, expect, it } from 'vitest';
import { averageSpectrum, peak, rms, spectralCentroid, toneLevel } from '../../analysis';
import { SR, renderInstrument } from '../testing/render';
import { DRUM_MAP, DrumMachine } from './drum-machine';

const hit = (note: number, vel = 1) => (d: { noteOn(n: number, v: number): void; noteOff(n: number): void }, b: number) => {
  if (b === 0) d.noteOn(note, vel);
  if (b === 2) d.noteOff(note);
};

describe('DrumMachine (E10)', () => {
  it('every General MIDI drum note sounds, stays bounded and ends', () => {
    for (const note of Object.keys(DRUM_MAP).map(Number)) {
      const dm = new DrumMachine(SR);
      const { left, right } = renderInstrument(dm, { roomLevel: 0 }, 6, hit(note));
      expect(rms(left, 0, 4410) + rms(right, 0, 4410), `note ${note}`).toBeGreaterThan(0.002);
      expect(Math.max(peak(left), peak(right)), `note ${note}`).toBeLessThan(1.5);
      expect(dm.isIdle(), `note ${note} idle`).toBe(true);
    }
  });

  it('the kick is a low, dropping sine; tune raises it', () => {
    const kick = renderInstrument(new DrumMachine(SR), { click: 0 }, 0.5, hit(36)).left;
    const centroid = spectralCentroid(averageSpectrum(kick.subarray(0, 8192), 8192), SR);
    expect(centroid).toBeLessThan(200);
    expect(toneLevel(kick, SR, 50, 4410, 13230)).toBeGreaterThan(toneLevel(kick, SR, 100, 4410, 13230));
    const tuned = renderInstrument(new DrumMachine(SR), { click: 0, p0Tune: 12 }, 0.5, hit(36)).left;
    expect(toneLevel(tuned, SR, 100, 4410, 13230)).toBeGreaterThan(toneLevel(tuned, SR, 50, 4410, 13230));
  });

  it('hats are bright; the closed hat chokes a ringing open hat', () => {
    const open = renderInstrument(new DrumMachine(SR), {}, 1, hit(46)).left;
    expect(spectralCentroid(averageSpectrum(open.subarray(0, 8192), 8192), SR)).toBeGreaterThan(5000);
    const choked = renderInstrument(new DrumMachine(SR), {}, 1, (d, b) => {
      if (b === 0) d.noteOn(46, 1);
      if (b === 40) d.noteOn(42, 0.01);
    }).left;
    expect(rms(choked, 9000, 13000)).toBeLessThan(rms(open, 9000, 13000) * 0.3);
  });

  it('decay, level and pan work per pad', () => {
    const short = renderInstrument(new DrumMachine(SR), { roomLevel: 0, p7Decay: 0.3 }, 1, hit(45)).left;
    const long = renderInstrument(new DrumMachine(SR), { roomLevel: 0, p7Decay: 3 }, 1, hit(45)).left;
    expect(rms(long, 22050, 33075)).toBeGreaterThan(rms(short, 22050, 33075) * 5);
    const linear = { punch: 0, saturation: 0 };
    const quiet = renderInstrument(new DrumMachine(SR), { ...linear, p1Level: -20 }, 0.3, hit(38)).left;
    const loud = renderInstrument(new DrumMachine(SR), { ...linear, p1Level: 0 }, 0.3, hit(38)).left;
    expect(20 * Math.log10(rms(loud) / rms(quiet))).toBeCloseTo(20, 0);
    const panned = renderInstrument(new DrumMachine(SR), { p11Pan: 1, roomLevel: 0 }, 0.3, hit(56));
    expect(rms(panned.right)).toBeGreaterThan(rms(panned.left) * 10);
  });

  it('kit-wide crush, saturation, punch, room and delay stay bounded', () => {
    const dm = new DrumMachine(SR);
    const { left } = renderInstrument(dm, { crush: 1, saturation: 1, punch: 1, roomLevel: 1, delayLevel: 1, p1Send: 1, p0Send: 1 }, 8, (d, b) => {
      if (b % 40 === 0 && b < 400) for (const n of [36, 38, 42, 49]) d.noteOn(n, 1);
    });
    expect(peak(left)).toBeLessThan(2);
    expect(rms(left, 0, 44100)).toBeGreaterThan(0.01);
    expect(dm.isIdle()).toBe(true);
  });
});
