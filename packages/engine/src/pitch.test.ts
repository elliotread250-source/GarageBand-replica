import { describe, expect, it } from 'vitest';
import { PitchDetector, noteOf } from './pitch';

const SR = 44100;
function tone(hz: number, harmonics = [1], n = 4096, phase = 0.3): Float32Array {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    harmonics.forEach((amp, h) => {
      x[i] = x[i]! + amp * 0.3 * Math.sin((2 * Math.PI * hz * (h + 1) * i) / SR + phase * (h + 1));
    });
  }
  return x;
}

describe('pitch detection (tuner)', () => {
  const det = new PitchDetector(SR);
  it('is accurate to a cent across the range, on pure and harmonic-rich tones', () => {
    for (const hz of [27.5, 41.2, 82.41, 110, 196, 329.63, 440, 659.26, 1046.5, 1975.5]) {
      for (const harmonics of [[1], [1, 0.8, 0.6, 0.4, 0.3, 0.2], [0.4, 1, 0.5]]) {
        const r = det.detect(tone(hz, harmonics));
        expect(r, `${hz} Hz`).not.toBeNull();
        const cents = 1200 * Math.log2(r!.hz / hz);
        expect(Math.abs(cents), `${hz} Hz with ${harmonics.length} partials`).toBeLessThan(1);
      }
    }
  });

  it('reports nothing for silence or noise', () => {
    expect(det.detect(new Float32Array(4096))).toBeNull();
    let seed = 1;
    const noise = new Float32Array(4096).map(() => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647 - 0.5) * 0.5;
    });
    expect(det.detect(noise)).toBeNull();
  });

  it('names notes and cents against an adjustable A4', () => {
    expect(noteOf(440)).toMatchObject({ name: 'A', octave: 4, midi: 69 });
    expect(noteOf(82.41).name).toBe('E');
    expect(noteOf(82.41).octave).toBe(2);
    expect(noteOf(446).cents).toBeCloseTo(23.45, 1);
    expect(noteOf(432, 432)).toMatchObject({ name: 'A', octave: 4 });
    expect(Math.abs(noteOf(432, 432).cents)).toBeLessThan(1e-9);
  });
});
