import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rms, toneLevel } from '../../analysis';
import { registerSoundFont, unregisterSoundFont } from '../../soundfont/bank';
import { buildSf2, sineSample } from '../../soundfont/build-sf2';
import { GEN, parseSf2 } from '../../soundfont/sf2';
import { SR, renderInstrument } from '../testing/render';
import { DrumKit } from './drum-kit';

/** A tiny drum library: Standard kit (kick 60 Hz, snare 200 Hz, hats) and a Room kit whose kick is 90 Hz. */
function font() {
  const one = (hz: number, root: number, s = 1.5) => sineSample(`s${hz}`, hz, root, s);
  const samples = [one(60, 36), one(200, 38), one(4000, 42, 0.3), one(5000, 46, 2), one(90, 36)];
  const zone = (sample: number, key: number, gens: [number, number][] = []) => ({ sample, keyLo: key, keyHi: key, gens: [[GEN.overridingRootKey, key] as [number, number], ...gens] });
  return buildSf2(samples, [
    { name: 'Standard', bank: 128, program: 0, zones: [zone(0, 36), zone(1, 38), zone(2, 42, [[GEN.exclusiveClass, 1]]), zone(3, 46, [[GEN.exclusiveClass, 1]])] },
    { name: 'Room', bank: 128, program: 8, zones: [zone(4, 36), zone(1, 38)] },
  ]);
}

const hit = (note: number) => (d: { noteOn(n: number, v: number): void }, b: number) => {
  if (b === 0) d.noteOn(note, 1);
};
const DRY = { room: 0, compression: 0, overheads: 0.5 };

describe('DrumKit (E9) with a sample library', () => {
  beforeAll(() => {
    const parsed = parseSf2(font());
    registerSoundFont('gm', parsed.meta, parsed.data);
  });
  afterAll(() => unregisterSoundFont('gm'));

  it('plays the kit pieces from the library', () => {
    const kick = renderInstrument(new DrumKit(SR), DRY, 0.5, hit(36)).left;
    expect(toneLevel(kick, SR, 60, 2205, 13230)).toBeGreaterThan(0.01);
    const snare = renderInstrument(new DrumKit(SR), DRY, 0.5, hit(38)).left;
    expect(toneLevel(snare, SR, 200, 2205, 13230)).toBeGreaterThan(0.01);
  });

  it('per-piece level and tuning', () => {
    const base = renderInstrument(new DrumKit(SR), DRY, 0.4, hit(36)).left;
    const quiet = renderInstrument(new DrumKit(SR), { ...DRY, k0Level: -12 }, 0.4, hit(36)).left;
    expect(20 * Math.log10(rms(base, 2205, 11025) / rms(quiet, 2205, 11025))).toBeCloseTo(12, 0);
    const up = renderInstrument(new DrumKit(SR), { ...DRY, k0Tune: 12 }, 0.4, hit(36)).left;
    expect(toneLevel(up, SR, 120, 2205, 11025)).toBeGreaterThan(toneLevel(up, SR, 60, 2205, 11025) * 5);
  });

  it('decay shortens a piece; kit select swaps one piece for another kit', () => {
    const full = renderInstrument(new DrumKit(SR), DRY, 1.2, hit(38)).left;
    const short = renderInstrument(new DrumKit(SR), { ...DRY, k1Decay: 0.3 }, 1.2, hit(38)).left;
    expect(rms(short, 22050, 33075)).toBeLessThan(rms(full, 22050, 33075) * 0.2);
    const swapped = renderInstrument(new DrumKit(SR), { ...DRY, k0Kit: 2 }, 0.4, hit(36)).left;
    expect(toneLevel(swapped, SR, 90, 2205, 11025)).toBeGreaterThan(toneLevel(swapped, SR, 60, 2205, 11025) * 5);
    const roomKit = renderInstrument(new DrumKit(SR), { ...DRY, kit: 1 }, 0.4, hit(36)).left;
    expect(toneLevel(roomKit, SR, 90, 2205, 11025)).toBeGreaterThan(0.01);
  });

  it('CC 4 opens the closed hi-hat note', () => {
    const closed = renderInstrument(new DrumKit(SR), DRY, 0.3, hit(42)).left;
    expect(toneLevel(closed, SR, 4000, 0, 4410)).toBeGreaterThan(toneLevel(closed, SR, 5000, 0, 4410) * 5);
    const open = renderInstrument(new DrumKit(SR), DRY, 0.3, (d, b) => {
      if (b === 0) {
        d.controlChange(4, 0);
        d.noteOn(42, 1);
      }
    }).left;
    expect(toneLevel(open, SR, 5000, 0, 4410)).toBeGreaterThan(toneLevel(open, SR, 4000, 0, 4410) * 5);
  });

  it('room and compression add to the kit and go idle afterwards', () => {
    const kit = new DrumKit(SR);
    const { left } = renderInstrument(kit, { room: 1, compression: 1, k1Decay: 0.3, k0Decay: 0.3 }, 5, (d, b) => {
      if (b === 0) d.noteOn(36, 1);
      if (b === 10) d.noteOn(38, 1);
    });
    expect(rms(left, 0, 22050)).toBeGreaterThan(0.01);
    expect(kit.isIdle()).toBe(true);
  });
});

describe('DrumKit (E9) without a sample library', () => {
  it('falls back to the drum synth', () => {
    const kit = new DrumKit(SR);
    const { left } = renderInstrument(kit, { room: 0 }, 1, hit(38));
    expect(rms(left, 0, 4410)).toBeGreaterThan(0.002);
  });
});
