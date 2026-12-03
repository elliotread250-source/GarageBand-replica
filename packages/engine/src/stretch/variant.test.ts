import { PPQ } from '@gbr/shared';
import { describe, expect, it } from 'vitest';
import { PitchDetector } from '../pitch';
import { detectOnsets } from './onsets';
import { renderVariant, type VariantRequest } from './variant';

const SR = 44100;
const tone = (hz: number, seconds: number) => new Float32Array(Math.round(seconds * SR)).map((_, i) => 0.4 * Math.sin((2 * Math.PI * hz * i) / SR));
function clicksAt(seconds: number, times: number[]): Float32Array {
  const x = new Float32Array(Math.round(seconds * SR));
  for (const t of times) {
    const o = Math.round(t * SR);
    for (let i = 0; i < 0.03 * SR; i++) x[o + i] = 0.8 * Math.exp(-i / (0.004 * SR)) * Math.sin((2 * Math.PI * 3000 * i) / SR);
  }
  return x;
}
const base = (channels: Float32Array[], over: Partial<VariantRequest> = {}): VariantRequest => ({
  channels,
  sampleRate: SR,
  tempo: [{ tick: 0, bpm: 120, ramp: false }],
  origin: 0,
  followTempo: false,
  sourceTempo: 120,
  flex: [],
  quantize: null,
  transpose: 0,
  correction: null,
  ...over,
});
const pitch = (x: Float32Array, at: number) => new PitchDetector(SR, 4096).detect(x.subarray(Math.round(at * SR), Math.round(at * SR) + 4096))!.hz;

describe('region variants', () => {
  it('Follow Tempo: material recorded at 120 BPM fills twice the time at 60 BPM, same pitch', () => {
    const [y] = renderVariant(base([tone(330, 1)], { followTempo: true, tempo: [{ tick: 0, bpm: 60, ramp: false }] }));
    expect(y!.length / SR).toBeCloseTo(2, 1);
    expect(Math.abs(1200 * Math.log2(pitch(y!, 1) / 330))).toBeLessThan(5);
  });

  it('a flex marker moves a transient to its new place, stretching the audio either side', () => {
    const x = clicksAt(2, [0.5, 1.5]);
    // Move the click at 0.5 s to 0.6 s (beat 1.2 at 120 BPM).
    const [y] = renderVariant(base([x], { flex: [{ src: 0.5, dst: 1.2 * PPQ }] }));
    const found = detectOnsets(y!, SR).map((o) => o / SR);
    expect(found.some((t) => Math.abs(t - 0.6) < 0.008)).toBe(true);
    // The click after the next anchor (the end) keeps its time relative to the stretch: still present.
    expect(found.length).toBe(2);
  });

  it('audio Time Quantize pulls late hits onto the beat', () => {
    // Hits 30 ms late on beats 2, 3 and 4 (0.5 s apart at 120 BPM).
    const x = clicksAt(2.2, [0.53, 1.03, 1.53]);
    const [y] = renderVariant(base([x], { quantize: (c) => Math.round(c / PPQ) * PPQ }));
    const found = detectOnsets(y!, SR).map((o) => o / SR);
    for (const beat of [0.5, 1.0, 1.5]) expect(found.some((t) => Math.abs(t - beat) < 0.008)).toBe(true);
  });

  it('Transpose raises the pitch by semitones without changing the length', () => {
    const x = tone(220, 1);
    const [y] = renderVariant(base([x], { transpose: 3 }));
    expect(y!.length).toBe(x.length);
    expect(Math.abs(1200 * Math.log2(pitch(y!, 0.5) / (220 * 2 ** (3 / 12))))).toBeLessThan(8);
  });
});
