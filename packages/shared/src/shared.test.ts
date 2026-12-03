import { describe, expect, it } from 'vitest';
import {
  APP_NAME, DISCLAIMER, applySettingsPatch, barPositionToTicks, defaultSettings, formatBarPosition, formatTimecode,
  ipcArgSchemas, keyLabel, midiNoteName, midiToHz, parseSettings, secondsToTimecode, ticksToBarPosition,
} from './index';

describe('branding', () => {
  it('uses one product name constant and carries the Apple disclaimer', () => {
    expect(APP_NAME).toBe('GarageBand Replica');
    expect(DISCLAIMER).toContain(APP_NAME);
    expect(DISCLAIMER).toContain('not affiliated with');
    expect(DISCLAIMER).toContain('GarageBand is a trademark of Apple Inc.');
  });
});

describe('time', () => {
  const fourFour = { numerator: 4, denominator: 4 };
  it('formats the LCD example 0005 . 3 . 2 . 120', () => {
    const ticks = barPositionToTicks({ bar: 5, beat: 3, division: 2, tick: 120 }, fourFour);
    expect(ticks).toBe(4 * 3840 + 2 * 960 + 240 + 119);
    expect(formatBarPosition(ticksToBarPosition(ticks, fourFour))).toBe('0005 . 3 . 2 . 120');
  });
  it('round-trips positions in compound metre', () => {
    const sixEight = { numerator: 6, denominator: 8 };
    for (const t of [0, 1, 479, 480, 2879, 2880, 123456]) {
      expect(barPositionToTicks(ticksToBarPosition(t, sixEight), sixEight)).toBe(t);
    }
    expect(ticksToBarPosition(2880, sixEight).bar).toBe(2);
  });
  it('formats timecode in frames', () => {
    expect(formatTimecode(secondsToTimecode(3725.5))).toBe('01:02:05.15');
  });
});

describe('music', () => {
  it('names keys and notes', () => {
    expect(keyLabel({ root: 0, mode: 'major' })).toBe('Cmaj');
    expect(keyLabel({ root: 9, mode: 'minor' })).toBe('Amin');
    expect(keyLabel({ root: 3, mode: 'major' })).toBe('E♭maj');
    expect(midiNoteName(60)).toBe('C3');
    expect(midiNoteName(0)).toBe('C-2');
    expect(midiToHz(69)).toBeCloseTo(440, 6);
  });
});

describe('settings', () => {
  it('returns defaults for garbage input', () => {
    expect(parseSettings(null)).toEqual(defaultSettings);
    expect(parseSettings('nope')).toEqual(defaultSettings);
  });
  it('keeps valid sections when another section is damaged', () => {
    const s = parseSettings({ metronome: { volume: 99 }, myInfo: { artist: 'Ada' } });
    expect(s.metronome).toEqual(defaultSettings.metronome);
    expect(s.myInfo.artist).toBe('Ada');
  });
  it('applies partial patches', () => {
    const s = applySettingsPatch(defaultSettings, { metronome: { sound: 'cowbell' } });
    expect(s.metronome.sound).toBe('cowbell');
    expect(s.metronome.volume).toBe(defaultSettings.metronome.volume);
  });
  it('ignores prototype pollution keys', () => {
    const s = applySettingsPatch(defaultSettings, JSON.parse('{"__proto__":{"polluted":true}}'));
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(s).toEqual(defaultSettings);
  });
});

describe('ipc validation', () => {
  it('rejects free-form URLs for openExternal', () => {
    expect(ipcArgSchemas['app.openExternal'].safeParse(['https://evil.example']).success).toBe(false);
    expect(ipcArgSchemas['app.openExternal'].safeParse(['issues']).success).toBe(true);
  });
});
