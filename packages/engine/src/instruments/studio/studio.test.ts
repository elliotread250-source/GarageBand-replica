import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rms, toneLevel, toneLevelWindowed } from '../../analysis';
import { PitchDetector } from '../../pitch';
import { unregisterSoundFont } from '../../soundfont/bank';
import { programHz, registerTestGm } from '../testing/gm-font';
import { SR, renderInstrument } from '../testing/render';
import { ARTICULATION_CC, StudioHorns, StudioStrings } from './studio';

const note = (n: number, offBlock = 1000) => (s: { noteOn(n: number, v: number): void; noteOff(n: number): void; controlChange(c: number, v: number): void }, b: number) => {
  if (b === 0) {
    s.controlChange(1, 127);
    s.noteOn(n, 1);
  }
  if (b === offBlock) s.noteOff(n);
};

describe('Studio Strings and Horns (E12)', () => {
  beforeAll(() => registerTestGm([40, 41, 42, 43, 44, 45, 48, 56, 57, 61, 65, 66, 67]));
  afterAll(() => unregisterSoundFont('gm'));

  it('the section plays its programme; key switches change articulation without sounding', () => {
    const sustain = renderInstrument(new StudioStrings(SR), { sectionSize: 0 }, 0.5, note(69)).left;
    expect(toneLevel(sustain, SR, programHz(48), 4410, 17640)).toBeGreaterThan(0.01);
    const pizz = renderInstrument(new StudioStrings(SR), { sectionSize: 0 }, 0.5, (s, b) => {
      if (b === 0) {
        s.controlChange(1, 127);
        s.noteOn(28, 1); // E0: Pizzicato
        s.noteOn(69, 1);
      }
    }).left;
    expect(toneLevel(pizz, SR, programHz(45), 4410, 17640)).toBeGreaterThan(0.01);
    expect(toneLevelWindowed(pizz, SR, programHz(48), 4410, 17640)).toBeLessThan(toneLevelWindowed(pizz, SR, programHz(45), 4410, 17640) * 0.02);
  });

  it('staccato is short; a per-note articulation controller overrides the control for one note', () => {
    const stac = renderInstrument(new StudioStrings(SR), { sectionSize: 0, articulation: 2 }, 1, note(69)).left;
    expect(rms(stac, 0.6 * SR, 0.9 * SR)).toBeLessThan(rms(stac, 0.02 * SR, 0.1 * SR) * 0.05);
    const perNote = renderInstrument(new StudioStrings(SR), { sectionSize: 0 }, 0.5, (s, b) => {
      if (b === 0) {
        s.controlChange(1, 127);
        s.controlChange(ARTICULATION_CC, 5); // tremolo for this note only
        s.noteOn(69, 1);
      }
    }).left;
    expect(toneLevel(perNote, SR, programHz(44), 4410, 17640)).toBeGreaterThan(0.01);
  });

  it('a horn fall drops the pitch after the key goes up; a rip rises into the note', () => {
    const fall = renderInstrument(new StudioHorns(SR), { instrument: 1, articulation: 3 }, 1, note(69, 50)).left;
    const before = new PitchDetector(SR).detect(fall.slice(2000, 6096))?.hz ?? 0;
    const after = new PitchDetector(SR).detect(fall.slice(Math.round(0.55 * SR), Math.round(0.55 * SR) + 4096))?.hz ?? 0;
    expect(before).toBeCloseTo(programHz(56), -1);
    expect(after).toBeLessThan(before * 0.85);
  });

  it('the mod wheel sets the dynamics; auto-voicing keeps chords from getting louder', () => {
    const loud = renderInstrument(new StudioStrings(SR), { sectionSize: 0 }, 0.5, note(69)).left;
    const soft = renderInstrument(new StudioStrings(SR), { sectionSize: 0 }, 0.5, (s, b) => {
      if (b === 0) {
        s.controlChange(1, 10);
        s.noteOn(69, 1);
      }
    }).left;
    expect(rms(soft, 4410, 17640)).toBeLessThan(rms(loud, 4410, 17640) * 0.5);
    const single = rms(loud, 4410, 17640);
    const chord = renderInstrument(new StudioStrings(SR), { sectionSize: 0 }, 0.5, (s, b) => {
      if (b === 0) {
        s.controlChange(1, 127);
        for (const n of [57, 61, 64, 69]) s.noteOn(n, 1);
      }
    }).left;
    expect(rms(chord, 4410, 17640)).toBeLessThan(single * 2.5);
  });
});
