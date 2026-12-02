import { PPQ } from '@gbr/shared';
import { describe, expect, it } from 'vitest';
import { peak, rms } from './analysis';
import { Engine } from './engine';
import { RenderCancelled, normalizeInPlace, notesToEvents, renderOffline, renderSong } from './offline';
import { CMD, METRO } from './queue';
import { decodeWav, encodeAiff, encodeWav } from './wav';

const SR = 44100;
function prepared(release = 0.01, reverb = 0) {
  const e = new Engine({ sampleRate: SR });
  e.handleMessage({
    type: 'setTrack',
    slot: 0,
    config: {
      instrument: { typeId: 'analog', state: { osc1Wave: 3, ampAttack: 0.001, ampSustain: 1, ampRelease: release, drift: 0, velAmp: 0, level: -6 } },
      reverbSend: reverb,
      events: notesToEvents([{ tick: 0, length: PPQ * 2, note: 69, velocity: 127 }]),
    },
  });
  return e;
}

describe('song export', () => {
  it('renders the range plus the effect tail and trims trailing silence', () => {
    const dry = renderSong(prepared(), { startTick: 0, endTick: PPQ * 4 });
    // Two beats at 120 BPM = 2 s of range; a 10 ms release adds almost nothing.
    expect(dry.left.length / SR).toBeGreaterThan(1.99);
    expect(dry.left.length / SR).toBeLessThan(2.2);
    const wet = renderSong(prepared(0.01, 0.8), { startTick: 0, endTick: PPQ * 4 });
    // The reverb tail (1.8 s decay) is kept.
    expect(wet.left.length / SR).toBeGreaterThan(3);
    expect(wet.left.length / SR).toBeLessThan(12.1);
    expect(rms(wet.left, SR * 2.05, SR * 2.4)).toBeGreaterThan(1e-4);
  });

  it('renders a cycle range from its start and never includes the metronome', () => {
    const e = prepared();
    e.queue.push(CMD.setMetronome, 0, METRO.enabled | METRO.whilePlaying | METRO.accentBar, 1, 0);
    const out = renderSong(e, { startTick: PPQ * 4, endTick: PPQ * 8, includeTail: false });
    // The note is in bar 1 only: the bar-2 range is silent, and no click leaks in.
    expect(peak(out.left)).toBe(0);
    expect(out.left.length / SR).toBeCloseTo(2, 2);
  });

  it('matches real-time playback', () => {
    const offline = renderSong(prepared(), { startTick: 0, endTick: PPQ * 4, includeTail: false });
    const live = renderOffline({ seconds: 2, setup: (e) => {
      e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: { typeId: 'analog', state: { osc1Wave: 3, ampAttack: 0.001, ampSustain: 1, ampRelease: 0.01, drift: 0, velAmp: 0, level: -6 } }, events: notesToEvents([{ tick: 0, length: PPQ * 2, note: 69, velocity: 127 }]) } });
      e.queue.push(CMD.play);
    } });
    let maxDiff = 0;
    for (let i = 0; i < Math.min(offline.left.length, live.left.length); i++) maxDiff = Math.max(maxDiff, Math.abs(offline.left[i]! - live.left[i]!));
    expect(maxDiff).toBeLessThan(1e-6);
  });

  it('can be cancelled', () => {
    let calls = 0;
    expect(() => renderSong(prepared(), { startTick: 0, endTick: PPQ * 64, isCancelled: () => ++calls > 10 })).toThrow(RenderCancelled);
  });

  it('auto-normalizes up to -0.1 dBFS, never down', () => {
    const l = Float32Array.from([0.1, -0.25, 0.05]);
    const r = Float32Array.from([0.2, 0, -0.1]);
    const gain = normalizeInPlace(l, r);
    expect(gain).toBeCloseTo(0.98855 / 0.25, 3);
    expect(Math.max(...l.map(Math.abs), ...r.map(Math.abs))).toBeCloseTo(0.98855, 4);
    const loud = Float32Array.from([1.2]);
    expect(normalizeInPlace(loud, Float32Array.from([0]))).toBe(1);
    expect(loud[0]).toBeCloseTo(1.2, 6);
  });
});

describe('file writers', () => {
  it('writes WAV with INFO tags that still decodes', () => {
    const a = new Float32Array(100).fill(0.5);
    const bytes = encodeWav([a, a], SR, { bitDepth: 24, metadata: { title: 'My Song', artist: 'Ada' } });
    const text = new TextDecoder().decode(bytes.subarray(0, 120));
    expect(text).toContain('INFO');
    expect(text).toContain('My Song');
    const back = decodeWav(bytes);
    expect(back.channels[0]![50]).toBeCloseTo(0.5, 5);
  });

  it('writes AIFF headers, the sample rate and big-endian samples', () => {
    const a = Float32Array.from([0.5, -0.5]);
    const bytes = encodeAiff([a], SR, { bitDepth: 16, metadata: { title: 'X' } });
    const v = new DataView(bytes.buffer);
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('FORM');
    expect(new TextDecoder().decode(bytes.subarray(8, 12))).toBe('AIFF');
    expect(v.getUint16(20, false)).toBe(1);
    expect(v.getUint32(22, false)).toBe(2);
    // 44100 as an 80-bit extended float: exponent 0x400E, mantissa 0xAC44000000000000.
    expect(v.getUint16(28, false)).toBe(0x400e);
    expect(v.getUint32(30, false)).toBe(0xac440000);
    const ssnd = bytes.length - 4;
    expect(v.getInt16(ssnd, false)).toBe(16384);
    expect(v.getInt16(ssnd + 2, false)).toBe(-16383);
  });
});

describe('AIFF reading', () => {
  it('decodes what encodeAiff writes, at 16 and 24 bit', async () => {
    const { decodeAiff } = await import('./wav');
    const left = new Float32Array(1000).map((_, i) => 0.5 * Math.sin(i / 7));
    const right = new Float32Array(1000).fill(-0.25);
    for (const bitDepth of [16, 24] as const) {
      const back = decodeAiff(encodeAiff([left, right], 48000, { bitDepth, metadata: { title: 'x' } }));
      expect(back.sampleRate).toBe(48000);
      expect(back.channels).toHaveLength(2);
      expect(back.channels[0]![123]).toBeCloseTo(left[123]!, bitDepth === 16 ? 4 : 6);
      expect(back.channels[1]![999]).toBeCloseTo(-0.25, 4);
    }
    expect(() => decodeAiff(new Uint8Array(20))).toThrow();
  });
});
