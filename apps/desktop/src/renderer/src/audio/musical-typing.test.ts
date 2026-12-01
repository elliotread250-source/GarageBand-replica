import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: unknown[][] = [];
vi.mock('./engine-client', () => ({
  audio: {
    noteOn: (...a: unknown[]) => calls.push(['noteOn', ...a]),
    noteOff: (...a: unknown[]) => calls.push(['noteOff', ...a]),
    controlChange: (...a: unknown[]) => calls.push(['cc', ...a]),
    pitchBend: (...a: unknown[]) => calls.push(['bend', ...a]),
    allNotesOff: () => calls.push(['allNotesOff']),
  },
}));

const mt = await import('./musical-typing');

const notes = () => calls.filter((c) => c[0] === 'noteOn').map((c) => c[1]);

describe('Musical Typing key map', () => {
  beforeEach(() => {
    mt.typingReleaseAll();
    calls.length = 0;
    mt.useMusicalTyping.setState({ base: 60, velocity: 98, bend: 0, modulation: 0, sustain: false, pressed: [] });
  });

  it('maps A S D F G H J K L ; \' to C D E F G A B C D E F', () => {
    for (const code of ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote']) {
      mt.typingKeyDown(code);
      mt.typingKeyUp(code);
    }
    expect(notes()).toEqual([60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77]);
  });

  it('maps W E T Y U O P to C# D# F# G# A# C# D#', () => {
    for (const code of ['KeyW', 'KeyE', 'KeyT', 'KeyY', 'KeyU', 'KeyO', 'KeyP']) {
      mt.typingKeyDown(code);
      mt.typingKeyUp(code);
    }
    expect(notes()).toEqual([61, 63, 66, 68, 70, 73, 75]);
  });

  it('uses the default velocity of 98 and steps it with C and V', () => {
    mt.typingKeyDown('KeyA');
    expect(calls[0]![2]).toBeCloseTo(98 / 127, 6);
    mt.typingKeyDown('KeyC');
    expect(mt.useMusicalTyping.getState().velocity).toBe(93);
    for (let i = 0; i < 10; i++) mt.typingKeyDown('KeyV');
    expect(mt.useMusicalTyping.getState().velocity).toBe(127);
    for (let i = 0; i < 40; i++) mt.typingKeyDown('KeyC');
    expect(mt.useMusicalTyping.getState().velocity).toBe(1);
  });

  it('changes octave with Z and X within C-2 to C8', () => {
    mt.typingKeyDown('KeyX');
    mt.typingKeyDown('KeyA');
    expect(notes()).toEqual([72]);
    for (let i = 0; i < 20; i++) mt.typingKeyDown('KeyZ');
    expect(mt.useMusicalTyping.getState().base).toBe(0);
    for (let i = 0; i < 20; i++) mt.typingKeyDown('KeyX');
    expect(mt.useMusicalTyping.getState().base).toBe(120);
  });

  it('releases the note that was started even if the octave changed while held', () => {
    mt.typingKeyDown('KeyA');
    mt.typingKeyDown('KeyX');
    mt.typingKeyUp('KeyA');
    expect(calls.filter((c) => c[0] === 'noteOff')).toEqual([['noteOff', 60]]);
  });

  it('ignores auto-repeat while a key is held', () => {
    mt.typingKeyDown('KeyA');
    mt.typingKeyDown('KeyA');
    mt.typingKeyDown('KeyA');
    expect(notes()).toEqual([60]);
  });

  it('bends with 1 and 2 and springs back on release', () => {
    mt.typingKeyDown('Digit1');
    mt.typingKeyUp('Digit1');
    mt.typingKeyDown('Digit2');
    mt.typingKeyUp('Digit2');
    expect(calls.filter((c) => c[0] === 'bend').map((c) => c[1])).toEqual([-1, 0, 1, 0]);
  });

  it('sets modulation with 3 to 8', () => {
    for (const code of ['Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit3']) mt.typingKeyDown(code);
    expect(calls.filter((c) => c[0] === 'cc' && c[1] === 1).map((c) => c[2])).toEqual([25, 50, 75, 100, 127, 0]);
  });

  it('holds sustain with Tab', () => {
    mt.typingKeyDown('Tab');
    mt.typingKeyDown('Tab');
    mt.typingKeyUp('Tab');
    expect(calls.filter((c) => c[0] === 'cc' && c[1] === 64).map((c) => c[2])).toEqual([127, 0]);
  });

  it('leaves Space, R and other keys to the app', () => {
    expect(mt.typingKeyDown('Space')).toBe(false);
    expect(mt.typingKeyDown('KeyR')).toBe(false);
    expect(mt.typingKeyDown('KeyB')).toBe(false);
    expect(mt.typingKeyDown('Enter')).toBe(false);
  });

  it('releases everything on close', () => {
    mt.typingKeyDown('KeyA');
    mt.typingKeyDown('KeyD');
    mt.typingKeyDown('Tab');
    calls.length = 0;
    mt.typingReleaseAll();
    expect(calls.filter((c) => c[0] === 'noteOff').map((c) => c[1]).sort()).toEqual([60, 64]);
    expect(calls).toContainEqual(['cc', 64, 0]);
    expect(mt.useMusicalTyping.getState().pressed).toEqual([]);
  });
});
