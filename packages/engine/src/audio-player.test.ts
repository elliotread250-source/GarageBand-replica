import { type AudioSegment, PPQ } from '@gbr/shared';
import { describe, expect, it } from 'vitest';
import { peak, toneLevel } from './analysis';
import type { ClipData } from './audio-player';
import { Engine } from './engine';
import { CMD } from './queue';

const SR = 44100;
/** 120 BPM: one quarter note is half a second. */
const samplesAt = (tick: number) => Math.round((tick / PPQ) * 0.5 * SR);

function noiseClip(id: string, seconds: number, sampleRate = SR, stereo = false): ClipData {
  let seed = 12345;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff - 0.5;
  };
  const n = Math.round(seconds * sampleRate);
  const left = new Float32Array(n);
  for (let i = 0; i < n; i++) left[i] = rand();
  const channels = [left];
  if (stereo) channels.push(left.map((v) => -v));
  return { id, sampleRate, channels };
}

function seg(over: Partial<AudioSegment>): AudioSegment {
  return { clip: 'a', start: 0, end: PPQ * 4, origin: 0, gain: 1, reverse: false, fadeIn: true, fadeOut: true, ...over };
}

function engineWith(clip: ClipData | null, segments: AudioSegment[]): Engine {
  const e = new Engine({ sampleRate: SR });
  if (clip) e.handleMessage({ type: 'loadClip', clip });
  e.handleMessage({ type: 'setTrack', slot: 0, config: { audio: segments } });
  return e;
}

function play(e: Engine, seconds: number, fromTick = 0): { left: Float32Array; right: Float32Array } {
  e.queue.push(CMD.locate, 0, fromTick);
  e.queue.push(CMD.play);
  const n = Math.round(seconds * SR);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  e.process(left, right);
  return { left, right };
}

describe('audio region playback', () => {
  it('plays the clip sample-exact from the region start, at unity through a centred fader', () => {
    const clip = noiseClip('a', 2);
    const start = PPQ; // 0.5 s
    const out = play(engineWith(clip, [seg({ start, end: start + PPQ * 2, origin: start })]), 2);
    const s0 = samplesAt(start);
    expect(peak(out.left, 0, s0)).toBe(0);
    for (const k of [300, 1000, 20000]) {
      expect(out.left[s0 + k]).toBeCloseTo(clip.channels[0]![k]!, 6);
      expect(out.right[s0 + k]).toBeCloseTo(clip.channels[0]![k]!, 6);
    }
  });

  it('fades the edges over 5 ms so cuts never click', () => {
    const clip = noiseClip('a', 2);
    const out = play(engineWith(clip, [seg({ start: PPQ, end: PPQ * 2, origin: PPQ })]), 1.5);
    const s0 = samplesAt(PPQ);
    const s1 = samplesAt(PPQ * 2);
    expect(Math.abs(out.left[s0]!)).toBeLessThan(1e-6);
    expect(Math.abs(out.left[s0 + 10]!)).toBeLessThan(0.03);
    expect(Math.abs(out.left[s1 - 1]!)).toBeLessThan(1e-6);
    expect(peak(out.left, s1, out.left.length)).toBe(0);
  });

  it('plays hidden material from a left trim, loops each pass from the trimmed start, and applies gain', () => {
    const clip = noiseClip('a', 4);
    const offset = PPQ / 2; // 0.25 s hidden
    const segments = [0, 1].map((pass) => seg({ start: pass * PPQ, end: (pass + 1) * PPQ, origin: pass * PPQ - offset, gain: 0.5 }));
    const out = play(engineWith(clip, segments), 1.2);
    const hidden = samplesAt(offset);
    for (const pass of [0, 1]) {
      const k = samplesAt(pass * PPQ) + 5000;
      expect(out.left[k]).toBeCloseTo(clip.channels[0]![hidden + 5000]! * 0.5, 6);
    }
  });

  it('plays the visible span backwards when reversed', () => {
    const clip = noiseClip('a', 2);
    const out = play(engineWith(clip, [seg({ start: 0, end: PPQ, origin: 0, reverse: true })]), 0.6);
    const len = samplesAt(PPQ);
    expect(out.left[1000]).toBeCloseTo(clip.channels[0]![len - 1 - 1000]!, 6);
  });

  it('starts mid-region at the matching clip position after a locate', () => {
    const clip = noiseClip('a', 4);
    const out = play(engineWith(clip, [seg({ start: 0, end: PPQ * 6, origin: 0 })]), 0.5, PPQ * 3);
    const at = samplesAt(PPQ * 3);
    expect(out.left[2000]).toBeCloseTo(clip.channels[0]![at + 2000]!, 6);
  });

  it('keeps stereo clips in stereo', () => {
    const clip = noiseClip('a', 1, SR, true);
    const out = play(engineWith(clip, [seg({ start: 0, end: PPQ, origin: 0 })]), 0.4);
    expect(out.right[3000]).toBeCloseTo(-out.left[3000]!, 6);
  });

  it('resamples clips recorded at another rate to the right pitch', () => {
    const rate = 22050;
    const tone = new Float32Array(rate);
    for (let i = 0; i < tone.length; i++) tone[i] = 0.5 * Math.sin((2 * Math.PI * 441 * i) / rate);
    const out = play(engineWith({ id: 'a', sampleRate: rate, channels: [tone] }, [seg({ start: 0, end: PPQ, origin: 0 })]), 0.5);
    const at441 = toneLevel(out.left, SR, 441, 2000, 20000);
    expect(at441).toBeGreaterThan(0.3);
    expect(toneLevel(out.left, SR, 882, 2000, 20000)).toBeLessThan(at441 / 100);
  });

  it('wraps a cycle seamlessly: the second pass matches the first', () => {
    const clip = noiseClip('a', 4);
    const e = engineWith(clip, [seg({ start: 0, end: PPQ * 8, origin: 0 })]);
    e.queue.push(CMD.setCycle, 0, 1, PPQ, PPQ * 3);
    const out = play(e, 2.2, PPQ);
    const pass = samplesAt(PPQ * 2);
    for (const k of [100, 5000, 30000]) expect(out.left[pass + k]).toBeCloseTo(out.left[k]!, 6);
  });

  it('fades out over one block after Stop instead of cutting off', () => {
    const clip = noiseClip('a', 4);
    const e = engineWith(clip, [seg({ start: 0, end: PPQ * 8, origin: 0 })]);
    play(e, 0.5);
    e.queue.push(CMD.stop);
    const l = new Float32Array(256);
    const r = new Float32Array(256);
    e.process(l, r);
    expect(peak(l, 0, 16)).toBeGreaterThan(0.01);
    expect(Math.abs(l[127]!)).toBeLessThan(0.01);
    expect(peak(l, 128, 256)).toBe(0);
  });

  it('follows tempo changes: a region at bar 2 starts later at a slower tempo', () => {
    const clip = noiseClip('a', 2);
    const e = engineWith(clip, [seg({ start: PPQ * 4, end: PPQ * 6, origin: PPQ * 4 })]);
    e.handleMessage({ type: 'setTempoMap', points: [{ tick: 0, bpm: 60, ramp: false }] });
    const out = play(e, 4.5);
    expect(peak(out.left, 0, 4 * SR)).toBe(0);
    expect(out.left[4 * SR + 1000]).toBeCloseTo(clip.channels[0]![1000]!, 6);
  });

  it('is silent until its clip loads, then plays it', () => {
    const clip = noiseClip('a', 2);
    const e = engineWith(null, [seg({ start: 0, end: PPQ * 4, origin: 0 })]);
    expect(peak(play(e, 0.3).left)).toBe(0);
    e.queue.push(CMD.stop);
    e.handleMessage({ type: 'loadClip', clip });
    const out = play(e, 0.3);
    expect(out.left[1000]).toBeCloseTo(clip.channels[0]![1000]!, 6);
  });
});
