import { describe, expect, it } from 'vitest';
import { peak, rms, toneLevel } from '../../analysis';
import { CMD } from '../../queue';
import { notesToEvents, renderOffline } from '../../offline';
import { buildSf2, sineSample } from '../../soundfont/build-sf2';
import { registerSoundFont, unregisterSoundFont } from '../../soundfont/bank';
import { GEN, parseSf2 } from '../../soundfont/sf2';
import { setState } from '../../types';
import { Sampler } from './sampler';

const SR = 44100;
const ctx = { sampleRate: SR, tempo: 120, playing: false, beat: 0 };

function font() {
  const samples = [sineSample('A440', 440, 69, 0.5), sineSample('A220', 220, 57, 0.5), sineSample('A880', 880, 81, 0.5), sineSample('Short', 440, 69, 0.2)];
  return buildSf2(samples, [
    { name: 'Sine Lead', bank: 0, program: 0, zones: [{ sample: 0, gens: [[GEN.sampleModes, 1], [GEN.releaseVolEnv, -1200]] }] },
    { name: 'Split', bank: 0, program: 1, zones: [{ sample: 1, keyLo: 0, keyHi: 63, gens: [[GEN.sampleModes, 1]] }, { sample: 2, keyLo: 64, keyHi: 127, gens: [[GEN.sampleModes, 1]] }] },
    { name: 'One Shot', bank: 0, program: 2, zones: [{ sample: 3 }] },
    { name: 'Octave Up', bank: 0, program: 3, zones: [{ sample: 0, gens: [[GEN.sampleModes, 1]] }], presetGens: [[GEN.coarseTune, 12]] },
    {
      name: 'Hats',
      bank: 128,
      program: 0,
      zones: [
        { sample: 0, keyLo: 42, keyHi: 42, gens: [[GEN.exclusiveClass, 1], [GEN.sampleModes, 1], [GEN.overridingRootKey, 42]] },
        { sample: 2, keyLo: 46, keyHi: 46, gens: [[GEN.exclusiveClass, 1], [GEN.sampleModes, 1], [GEN.overridingRootKey, 46]] },
      ],
    },
  ]);
}

function load() {
  const parsed = parseSf2(font());
  registerSoundFont('gm', parsed.meta, parsed.data);
  return parsed;
}

function play(program: number, schedule: (s: Sampler, block: number) => void, seconds: number, extra: Record<string, number> = {}, bank = 0) {
  const s = new Sampler(SR);
  setState(s, { bank, program, ...extra });
  const frames = Math.ceil((seconds * SR) / 128) * 128;
  const l = new Float32Array(frames);
  const r = new Float32Array(frames);
  for (let pos = 0, b = 0; pos < frames; pos += 128, b++) {
    schedule(s, b);
    s.process(l, r, pos, 128, ctx);
  }
  return { l, r, s };
}
const blockAt = (sec: number) => Math.round((sec * SR) / 128);

describe('SF2 parser', () => {
  it('reads presets, regions, samples and merges preset generators', () => {
    const { meta, data } = load();
    expect(meta.name).toBe('Test Font');
    expect(meta.presets.map((p) => [p.name, p.bank, p.program])).toEqual([
      ['Sine Lead', 0, 0], ['Split', 0, 1], ['One Shot', 0, 2], ['Octave Up', 0, 3], ['Hats', 128, 0],
    ]);
    expect(meta.samples.map((s) => [s.name, s.originalPitch])).toEqual([['A440', 69], ['A220', 57], ['A880', 81], ['Short', 69]]);
    const split = meta.presets[1]!.regions;
    expect(split.map((r) => [r.keyLo, r.keyHi, r.sample])).toEqual([[0, 63, 1], [64, 127, 2]]);
    expect(meta.presets[3]!.regions[0]!.gens[GEN.coarseTune]).toBe(12);
    expect(meta.presets[0]!.regions[0]!.gens[GEN.initialFilterFc]).toBe(13500);
    expect(data.length).toBeGreaterThan(40000);
  });

  it('rejects files that are not SoundFonts', () => {
    expect(() => parseSf2(new Uint8Array(100))).toThrow('Not a SoundFont 2 file');
  });
});

describe('Sampler', () => {
  it('plays in tune and repitches across a key split', () => {
    load();
    const a = play(0, (s, b) => b === 0 && s.noteOn(69, 1), 0.4);
    expect(toneLevel(a.l, SR, 440, 4000)).toBeGreaterThan(0.5);
    const up = play(0, (s, b) => b === 0 && s.noteOn(76, 1), 0.4);
    expect(toneLevel(up.l, SR, 659.26, 4000)).toBeGreaterThan(0.5);
    const low = play(1, (s, b) => b === 0 && s.noteOn(57, 1), 0.4);
    expect(toneLevel(low.l, SR, 220, 4000)).toBeGreaterThan(0.5);
    const high = play(1, (s, b) => b === 0 && s.noteOn(84, 1), 0.4);
    expect(toneLevel(high.l, SR, 1046.5, 4000)).toBeGreaterThan(0.5);
    const octave = play(3, (s, b) => b === 0 && s.noteOn(69, 1), 0.4);
    expect(toneLevel(octave.l, SR, 880, 4000)).toBeGreaterThan(0.5);
  });

  it('loops seamlessly while held and stops one-shots at the sample end', () => {
    load();
    const held = play(0, (s, b) => b === 0 && s.noteOn(69, 1), 1.6);
    expect(rms(held.l, SR * 1.3, SR * 1.5)).toBeGreaterThan(0.3);
    let maxStep = 0;
    for (let i = 2000; i < held.l.length; i++) maxStep = Math.max(maxStep, Math.abs(held.l[i]! - held.l[i - 1]!));
    // A 440 Hz sine at this level moves at most ~0.06 per sample; a loop glitch would jump much further.
    expect(maxStep).toBeLessThan(0.08);
    const shot = play(2, (s, b) => b === 0 && s.noteOn(69, 1), 0.6);
    expect(rms(shot.l, SR * 0.05, SR * 0.15)).toBeGreaterThan(0.3);
    expect(peak(shot.l, SR * 0.25)).toBe(0);
    expect(shot.s.isIdle()).toBe(true);
  });

  it('releases after note-off using the SoundFont release time', () => {
    load();
    const out = play(0, (s, b) => {
      if (b === 0) s.noteOn(69, 1);
      if (b === blockAt(0.3)) s.noteOff(69);
    }, 1.2);
    expect(rms(out.l, SR * 0.2, SR * 0.3)).toBeGreaterThan(0.3);
    // Release -1200 timecents = 0.5 s to -100 dB.
    expect(rms(out.l, SR * 0.5, SR * 0.55)).toBeLessThan(rms(out.l, SR * 0.2, SR * 0.3) * 0.2);
    expect(peak(out.l, SR * 0.9)).toBe(0);
  });

  it('follows the SoundFont velocity curve (about -12 dB at velocity 64)', () => {
    load();
    const loud = play(0, (s, b) => b === 0 && s.noteOn(69, 1), 0.4);
    const soft = play(0, (s, b) => b === 0 && s.noteOn(69, 64 / 127), 0.4);
    const db = 20 * Math.log10(rms(soft.l, 4000) / rms(loud.l, 4000));
    expect(db).toBeGreaterThan(-14);
    expect(db).toBeLessThan(-10);
    const flat = play(0, (s, b) => b === 0 && s.noteOn(69, 64 / 127), 0.4, { velSens: 0 });
    expect(Math.abs(20 * Math.log10(rms(flat.l, 4000) / rms(loud.l, 4000)))).toBeLessThan(0.5);
  });

  it('chokes notes in the same exclusive class (open and closed hi-hat)', () => {
    load();
    const out = play(0, (s, b) => {
      if (b === 0) s.noteOn(46, 1);
      if (b === blockAt(0.2)) s.noteOn(42, 1);
    }, 0.5, {}, 128);
    expect(toneLevel(out.l, SR, 880, SR * 0.05, SR * 0.18)).toBeGreaterThan(0.3);
    expect(toneLevel(out.l, SR, 880, SR * 0.3, SR * 0.45)).toBeLessThan(0.01);
    expect(toneLevel(out.l, SR, 440, SR * 0.3, SR * 0.45)).toBeGreaterThan(0.3);
  });

  it('holds notes with the sustain pedal', () => {
    load();
    const out = play(0, (s, b) => {
      if (b === 0) {
        s.controlChange(64, 127);
        s.noteOn(69, 1);
      }
      if (b === blockAt(0.1)) s.noteOff(69);
      if (b === blockAt(0.6)) s.controlChange(64, 0);
    }, 1.4);
    expect(rms(out.l, SR * 0.4, SR * 0.55)).toBeGreaterThan(0.3);
    expect(peak(out.l, SR * 1.25)).toBe(0);
  });

  it('is silent and idle when the SoundFont is not loaded', () => {
    unregisterSoundFont('gm');
    const out = play(0, (s, b) => b === 0 && s.noteOn(69, 1), 0.2);
    expect(peak(out.l)).toBe(0);
    expect(out.s.isIdle()).toBe(true);
    expect(out.s.available()).toBe(false);
  });

  it('plays through the engine after a loadSoundFont message', () => {
    const parsed = parseSf2(font());
    const out = renderOffline({
      seconds: 1,
      setup: (e) => {
        e.handleMessage({ type: 'loadSoundFont', id: 'gm', meta: parsed.meta, data: parsed.data });
        e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: { typeId: 'sampler', state: { bank: 0, program: 0 } }, events: notesToEvents([{ tick: 0, length: 960, note: 69, velocity: 127 }]) } });
        e.queue.push(CMD.play);
      },
    });
    expect(toneLevel(out.left, SR, 440, 4000, SR * 0.4)).toBeGreaterThan(0.5);
  });
});
