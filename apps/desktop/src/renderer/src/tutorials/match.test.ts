import { describe, expect, it } from 'vitest';
import { heldTogether, movedBothWays, pitchClass, playedInOrder, playedTune } from './match';

describe('tutorial checks', () => {
  it('pitch classes wrap below zero', () => {
    expect(pitchClass(60)).toBe(0);
    expect(pitchClass(-1)).toBe(11);
  });

  it('a scale counts with wrong notes in between, not out of order', () => {
    const scale = [0, 2, 4, 5, 7, 9, 11, 0];
    expect(playedInOrder([60, 62, 64, 65, 67, 69, 71, 72], scale)).toBe(true);
    expect(playedInOrder([60, 61, 62, 64, 65, 66, 67, 69, 71, 72], scale)).toBe(true);
    expect(playedInOrder([72, 71, 69, 67, 65, 64, 62, 60], scale)).toBe(false);
  });

  it('a tune is recognised in any octave, allowing a slip', () => {
    const twinkle = [60, 60, 67, 67, 69, 69, 67, 65, 65, 64, 64, 62, 62, 60];
    expect(playedTune(twinkle, twinkle)).toBe(true);
    expect(playedTune(twinkle.map((n) => n + 12), twinkle)).toBe(true);
    expect(playedTune([55, 57, ...twinkle], twinkle)).toBe(true);
    const slipped = [...twinkle.slice(0, 5), 70, ...twinkle.slice(5)];
    expect(playedTune(slipped, twinkle)).toBe(true);
    expect(playedTune(twinkle.slice(0, 10), twinkle)).toBe(false);
    expect(playedTune(twinkle.map((n) => n + 2), twinkle)).toBe(false);
  });

  it('chords need every note held at once', () => {
    expect(heldTogether([[60, 64], [60, 64, 67]], [0, 4, 7])).toBe(true);
    expect(heldTogether([[48, 64, 79]], [0, 4, 7])).toBe(true);
    expect(heldTogether([[60, 64], [64, 67]], [0, 4, 7])).toBe(false);
  });

  it('octave and velocity changes must go both ways', () => {
    expect(movedBothWays([60, 72, 60])).toBe(true);
    expect(movedBothWays([60, 72, 84])).toBe(false);
    expect(movedBothWays([60])).toBe(false);
  });
});
