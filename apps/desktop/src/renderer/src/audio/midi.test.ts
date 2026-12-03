import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: unknown[][] = [];
vi.mock('./engine-client', () => ({
  audio: {
    noteOn: (...a: unknown[]) => calls.push(['noteOn', ...a]),
    noteOff: (...a: unknown[]) => calls.push(['noteOff', ...a]),
    controlChange: (...a: unknown[]) => calls.push(['cc', ...a]),
    pitchBend: (...a: unknown[]) => calls.push(['bend', ...a]),
    aftertouch: (...a: unknown[]) => calls.push(['pressure', ...a]),
    allNotesOff: () => calls.push(['allNotesOff']),
  },
}));

const { handleMidiMessage } = await import('./midi');
const { setKeyboardSensitivity, shapeVelocity, useLiveNotes } = await import('./live-notes');

describe('MIDI input decoding', () => {
  beforeEach(() => {
    calls.length = 0;
    useLiveNotes.setState({ held: {} });
    setKeyboardSensitivity(0.5);
  });

  it('plays note on and off from any channel', () => {
    handleMidiMessage([0x93, 60, 127]);
    expect(calls[0]).toEqual(['noteOn', 60, 1]);
    expect(useLiveNotes.getState().held[60]).toBe(1);
    handleMidiMessage([0x83, 60, 0]);
    expect(calls[1]).toEqual(['noteOff', 60]);
    expect(useLiveNotes.getState().held[60]).toBeUndefined();
  });

  it('treats note-on with velocity 0 as note-off', () => {
    handleMidiMessage([0x90, 64, 100]);
    handleMidiMessage([0x90, 64, 0]);
    expect(calls.map((c) => c[0])).toEqual(['noteOn', 'noteOff']);
  });

  it('passes controllers, pitch bend and pressure through', () => {
    handleMidiMessage([0xb0, 64, 127]);
    handleMidiMessage([0xb0, 1, 50]);
    handleMidiMessage([0xe0, 0, 64]); // centre
    handleMidiMessage([0xe0, 127, 127]); // full up
    handleMidiMessage([0xe0, 0, 0]); // full down
    handleMidiMessage([0xd0, 127]);
    expect(calls[0]).toEqual(['cc', 64, 127]);
    expect(calls[1]).toEqual(['cc', 1, 50]);
    expect(calls[2]).toEqual(['bend', 0]);
    expect(calls[3]![1]).toBeCloseTo(1, 3);
    expect(calls[4]).toEqual(['bend', -1]);
    expect(calls[5]).toEqual(['pressure', 1]);
  });

  it('ignores program change and system messages', () => {
    handleMidiMessage([0xc0, 5]);
    handleMidiMessage([0xf8]);
    handleMidiMessage([0xfe]);
    expect(calls).toEqual([]);
  });

  it('applies the keyboard sensitivity curve', () => {
    expect(shapeVelocity(0.5)).toBeCloseTo(0.5, 6);
    setKeyboardSensitivity(1);
    expect(shapeVelocity(0.5)).toBeGreaterThan(0.69);
    setKeyboardSensitivity(0);
    expect(shapeVelocity(0.5)).toBeCloseTo(0.25, 6);
    expect(shapeVelocity(1)).toBe(1);
  });
});
