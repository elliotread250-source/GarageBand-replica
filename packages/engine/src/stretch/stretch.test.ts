import { describe, expect, it } from 'vitest';
import { peak, toneLevel } from '../analysis';
import { PitchDetector } from '../pitch';
import { detectOnsets } from './onsets';
import { stretchByMap } from './wsola';

const SR = 44100;
const sine = (hz: number, seconds: number, amp = 0.5) => new Float32Array(Math.round(seconds * SR)).map((_, i) => amp * Math.sin((2 * Math.PI * hz * i) / SR));

/** Clicks: 2 ms bursts of a 3 kHz tone every `period` seconds, over quiet noise. */
function clicks(seconds: number, period: number): { x: Float32Array; at: number[] } {
  const x = new Float32Array(Math.round(seconds * SR));
  let seed = 3;
  for (let i = 0; i < x.length; i++) {
    seed = (seed * 16807) % 2147483647;
    x[i] = (seed / 2147483647 - 0.5) * 0.002;
  }
  const at: number[] = [];
  for (let t = 0.1; t < seconds - 0.1; t += period) {
    const o = Math.round(t * SR);
    at.push(o);
    for (let i = 0; i < 0.03 * SR; i++) x[o + i] = x[o + i]! + 0.8 * Math.exp(-i / (0.004 * SR)) * Math.sin((2 * Math.PI * 3000 * i) / SR);
  }
  return { x, at };
}

describe('transient detection', () => {
  it('finds every click within 10 ms and nothing on a steady tone', () => {
    const { x, at } = clicks(3, 0.25);
    const found = detectOnsets(x, SR);
    expect(found.length).toBe(at.length);
    found.forEach((f, i) => expect(Math.abs(f - at[i]!) / SR).toBeLessThan(0.01));
    expect(detectOnsets(sine(440, 2), SR).length).toBeLessThanOrEqual(1);
  });
});

describe('WSOLA time-stretch', () => {
  it('stretches a tone to 1.5x its length at the same pitch, without dropouts', () => {
    const x = sine(440, 1);
    const outLength = Math.round(x.length * 1.5);
    const [y] = stretchByMap([x], outLength, (n) => n / 1.5);
    expect(y!.length).toBe(outLength);
    const det = new PitchDetector(SR);
    const r = det.detect(y!.subarray(SR / 2, SR / 2 + 4096));
    expect(Math.abs(1200 * Math.log2(r!.hz / 440))).toBeLessThan(3);
    // Level stays steady (no gaps or bursts at frame joins).
    for (let s = 2048; s < outLength - 4096; s += 2048) {
      const level = toneLevel(y!, SR, 440, s, s + 2048);
      expect(level).toBeGreaterThan(0.4);
      expect(level).toBeLessThan(0.6);
    }
  });

  it('compresses to 0.75x and keeps clicks sharp and on their mapped positions', () => {
    const { x, at } = clicks(2, 0.2);
    const ratio = 0.75;
    const outLength = Math.round(x.length * ratio);
    const [y] = stretchByMap([x], outLength, (n) => n / ratio, { transients: detectOnsets(x, SR), sampleRate: SR });
    for (const a of at) {
      const expected = Math.round(a * ratio);
      // The attack is within 3 ms of where the map puts it, and still loud.
      const lo = Math.max(0, expected - Math.round(0.003 * SR));
      expect(peak(y!, lo, expected + Math.round(0.006 * SR))).toBeGreaterThan(0.5);
    }
  });

  it('is transparent with an identity map', () => {
    const x = sine(330, 0.5);
    const [y] = stretchByMap([x], x.length, (n) => n);
    let err = 0;
    for (let i = 2048; i < x.length - 2048; i++) err = Math.max(err, Math.abs(y![i]! - x[i]!));
    expect(err).toBeLessThan(1e-3);
  });
});
