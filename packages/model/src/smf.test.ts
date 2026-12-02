import { describe, expect, it } from 'vitest';
import { SmfError, parseSmf, writeSmf } from './smf';

describe('Standard MIDI Files', () => {
  it('round-trips tempo, time signature, names, programs and notes', () => {
    const bytes = writeSmf({
      bpm: 96,
      numerator: 3,
      denominator: 4,
      tracks: [
        { name: 'Piano', channel: 0, program: 4, notes: [{ tick: 0, length: 960, pitch: 60, velocity: 100 }, { tick: 960, length: 480, pitch: 64, velocity: 80 }] },
        { name: 'Drums', channel: 9, program: null, notes: [{ tick: 0, length: 120, pitch: 36, velocity: 127 }] },
      ],
    });
    const smf = parseSmf(bytes);
    expect(smf.format).toBe(1);
    expect(smf.tempos).toEqual([{ tick: 0, bpm: 96 }]);
    expect(smf.timeSignature).toEqual({ numerator: 3, denominator: 4 });
    expect(smf.parts).toHaveLength(2);
    expect(smf.parts[0]).toMatchObject({ name: 'Piano', channel: 0, program: 4 });
    expect(smf.parts[0]!.notes).toEqual([{ tick: 0, length: 960, pitch: 60, velocity: 100 }, { tick: 960, length: 480, pitch: 64, velocity: 80 }]);
    expect(smf.parts[1]).toMatchObject({ name: 'Drums', channel: 9, program: null });
  });

  it('reads type 0 files with running status, note-on velocity 0 as note-off, other resolutions and controllers', () => {
    // Division 96, one track: tempo 120, program 33 on ch 2, notes with running status, a CC and a bend.
    const track = [
      0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20,
      0x00, 0xc2, 33,
      0x00, 0x92, 40, 90,
      0x30, 40, 0, // running status, velocity 0 = off after 48 ticks (half a beat)
      0x00, 43, 70,
      0x00, 0xb2, 1, 64,
      0x60, 0xe2, 0x00, 0x50,
      0x00, 0x92, 43, 0,
      0x00, 0xff, 0x2f, 0x00,
    ];
    const bytes = new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track]);
    const smf = parseSmf(bytes);
    expect(smf.format).toBe(0);
    expect(smf.tempos).toEqual([{ tick: 0, bpm: 120 }]);
    const part = smf.parts[0]!;
    expect(part.channel).toBe(2);
    expect(part.program).toBe(33);
    expect(part.notes).toEqual([
      { tick: 0, length: 480, pitch: 40, velocity: 90 },
      { tick: 480, length: 960, pitch: 43, velocity: 70 },
    ]);
    expect(part.controllers).toEqual([{ tick: 480, controller: 1, value: 64 }, { tick: 1440, controller: -1, value: 0x50 << 7 }]);
  });

  it('rejects files that are not MIDI, SMPTE timing and type 2', () => {
    expect(() => parseSmf(new Uint8Array(20))).toThrow(SmfError);
    const header = (format: number, division: number) => new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, format, 0, 0, division >> 8, division & 255]);
    expect(() => parseSmf(header(2, 96))).toThrow(/type 2/);
    expect(() => parseSmf(header(1, 0xe728))).toThrow(/SMPTE/);
  });
});
