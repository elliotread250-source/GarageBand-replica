import { BLOCK_SIZE, PPQ } from '@gbr/shared';
import { describe, expect, it } from 'vitest';
import { peak } from './analysis';
import { CaptureRing } from './capture';
import { Engine } from './engine';
import { DEFAULT_INPUT, type InputConfig } from './input';
import { CMD } from './queue';
import { TRANSPORT } from './shared-state';

const SR = 44100;

function engineWithInput(input: Partial<InputConfig>, capture?: CaptureRing): Engine {
  const e = new Engine({ sampleRate: SR, capture });
  e.handleMessage({ type: 'setTrack', slot: 3, config: { input: { ...DEFAULT_INPUT, ...input } } });
  return e;
}

/** Feeds `source(channel, sampleIndex)` through the engine block by block; returns the output. */
function run(e: Engine, seconds: number, source: (ch: number, i: number) => number, channels = 2): { left: Float32Array; right: Float32Array } {
  const n = Math.floor((seconds * SR) / BLOCK_SIZE) * BLOCK_SIZE;
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const ins = Array.from({ length: channels }, () => new Float32Array(BLOCK_SIZE));
  for (let b = 0; b < n; b += BLOCK_SIZE) {
    for (let c = 0; c < channels; c++) for (let i = 0; i < BLOCK_SIZE; i++) ins[c]![i] = source(c, b + i);
    e.process(left, right, b, BLOCK_SIZE, ins);
  }
  return { left, right };
}

const sine = (hz: number, amp: number) => (_c: number, i: number) => amp * Math.sin((2 * Math.PI * hz * i) / SR);

describe('live audio input', () => {
  it('monitors a mono input through the track at the record level, centred', () => {
    const out = run(engineWithInput({ monitor: true, gainDb: -6 }), 0.2, sine(440, 0.5));
    const expected = 0.5 * 10 ** (-6 / 20);
    expect(peak(out.left, 4000)).toBeCloseTo(expected, 2);
    expect(peak(out.right, 4000)).toBeCloseTo(expected, 2);
  });

  it('is silent without monitoring but still meters the input', () => {
    const e = engineWithInput({ monitor: false });
    const out = run(e, 0.1, sine(440, 0.5));
    expect(peak(out.left)).toBe(0);
    const meter = [0, 0, 0, 0];
    e.shared.readMeter(3, meter);
    expect(meter[0]).toBeCloseTo(0.5, 2);
  });

  it('takes a stereo pair from the chosen channels', () => {
    const e = engineWithInput({ monitor: true, channels: [2, 3] });
    const out = run(e, 0.1, (c) => (c === 2 ? 0.3 : c === 3 ? -0.2 : 0.9), 4);
    expect(out.left[3000]).toBeCloseTo(0.3, 5);
    expect(out.right[3000]).toBeCloseTo(-0.2, 5);
  });

  it('noise gate closes below the threshold and opens above it', () => {
    const quiet = run(engineWithInput({ monitor: true, gate: true, gateDb: -40 }), 0.3, sine(200, 0.003));
    expect(peak(quiet.left, 6000)).toBeLessThan(1e-4);
    const loud = run(engineWithInput({ monitor: true, gate: true, gateDb: -40 }), 0.3, sine(200, 0.3));
    expect(peak(loud.left, 6000)).toBeGreaterThan(0.29);
  });

  it('Automatic Level Control keeps peaks near -6 dBFS', () => {
    const out = run(engineWithInput({ monitor: true, alc: true, gainDb: 6 }), 0.5, sine(300, 0.9));
    const p = peak(out.left, SR * 0.2);
    expect(p).toBeLessThan(0.56);
    expect(p).toBeGreaterThan(0.4);
  });

  it('feedback protection switches monitoring off when a tone builds up', () => {
    const e = engineWithInput({ monitor: true });
    // A 2 kHz tone that grows from -30 dBFS: what a mic in front of a speaker does.
    const out = run(e, 2, (_c, i) => Math.min(0.8, 0.03 * 10 ** (i / SR)) * Math.sin((2 * Math.PI * 2000 * i) / SR));
    expect(e.shared.transport[TRANSPORT.feedback]).toBe(4);
    expect(peak(out.left, out.left.length - 4096)).toBe(0);
  });

  it('does not mistake singing-like or plucked material for feedback', () => {
    // Vibrato voice with a varying level, then a decaying pluck.
    const voice = (_c: number, i: number) => {
      const t = i / SR;
      const f = 220 * (1 + 0.03 * Math.sin(2 * Math.PI * 5.5 * t));
      return 0.4 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 1.3 * t)) * Math.sin(2 * Math.PI * f * t + Math.sin(2 * Math.PI * 3 * f * t) * 0.8);
    };
    const e1 = engineWithInput({ monitor: true });
    run(e1, 3, voice);
    expect(e1.shared.transport[TRANSPORT.feedback]).toBe(0);
    const e2 = engineWithInput({ monitor: true });
    run(e2, 3, (_c, i) => 0.9 * Math.exp(-(i % SR) / (0.4 * SR)) * Math.sin((2 * Math.PI * 330 * i) / SR));
    expect(e2.shared.transport[TRANSPORT.feedback]).toBe(0);
    const e3 = engineWithInput({ monitor: true, feedbackProtection: false });
    run(e3, 2, (_c, i) => Math.min(0.8, 0.03 * 10 ** (i / SR)) * Math.sin((2 * Math.PI * 2000 * i) / SR));
    expect(e3.shared.transport[TRANSPORT.feedback]).toBe(0);
  });

  it('captures armed tracks while recording, tagged with the playhead, and nothing otherwise', () => {
    const ring = new CaptureRing(undefined, 1 << 18);
    const e = engineWithInput({ record: true, channels: [0, 1] }, ring);
    run(e, 0.05, sine(440, 0.5));
    let records = 0;
    ring.drain(() => records++);
    expect(records).toBe(0);
    e.queue.push(CMD.locate, 0, PPQ * 4);
    e.queue.push(CMD.play);
    e.queue.push(CMD.setRecording, 0, 1);
    run(e, 0.1, (c, i) => (c === 0 ? i / 1e6 : -i / 1e6));
    const got: { pos: number; channels: number; samples: Float32Array }[] = [];
    ring.drain((slot, pos, channels, samples) => {
      expect(slot).toBe(3);
      got.push({ pos, channels, samples });
    });
    expect(got.length).toBeGreaterThan(10);
    expect(got[0]!.pos).toBe(SR * 2); // bar 2 at 120 BPM
    expect(got[0]!.channels).toBe(2);
    expect(got[1]!.pos - got[0]!.pos).toBe(BLOCK_SIZE);
    // Interleaved left/right with the input's values.
    expect(got[0]!.samples[2]).toBeCloseTo(-got[0]!.samples[3]!, 6);
  });

  it('records only inside the cycle range when Cycle is on (punch in by cycle)', () => {
    const ring = new CaptureRing(undefined, 1 << 18);
    const e = engineWithInput({ record: true }, ring);
    e.queue.push(CMD.setCycle, 0, 1, PPQ * 2, PPQ * 4);
    e.queue.push(CMD.locate, 0, 0);
    e.queue.push(CMD.play);
    e.queue.push(CMD.setRecording, 0, 1);
    run(e, 1.5, sine(440, 0.5));
    const positions: number[] = [];
    ring.drain((_s, pos) => positions.push(pos));
    expect(Math.min(...positions)).toBeGreaterThanOrEqual(SR);
    expect(Math.max(...positions)).toBeLessThan(SR * 2);
  });
});

describe('latency calibration', () => {
  it('measures the round trip of a loopback exactly', async () => {
    const { CALIBRATION_SLOT } = await import('./shared-state');
    const ring = new CaptureRing(undefined, 1 << 18);
    const e = new Engine({ sampleRate: SR, capture: ring });
    const delay = 1234; // samples from output back to input
    const loop = new Float32Array(SR * 2 + delay);
    const outL = new Float32Array(BLOCK_SIZE);
    const outR = new Float32Array(BLOCK_SIZE);
    const input = new Float32Array(BLOCK_SIZE);
    e.queue.push(CMD.calibrate);
    let clickAt = -1;
    for (let b = 0; b < SR * 1.5; b += BLOCK_SIZE) {
      for (let i = 0; i < BLOCK_SIZE; i++) input[i] = b + i >= delay ? loop[b + i - delay]! : 0;
      e.process(outL, outR, 0, BLOCK_SIZE, [input]);
      loop.set(outL, b);
      if (clickAt < 0) clickAt = e.shared.transport[TRANSPORT.calibrateAt]!;
    }
    let onset = -1;
    ring.drain((slot, pos, _channels, samples) => {
      expect(slot).toBe(CALIBRATION_SLOT);
      for (let i = 0; i < samples.length && onset < 0; i++) if (Math.abs(samples[i]!) > 0.02) onset = pos + i;
    });
    expect(clickAt).toBeGreaterThan(0);
    // The burst starts with sin(0) = 0; the first sample over the threshold is one sample later.
    expect(onset - clickAt).toBeGreaterThanOrEqual(delay);
    expect(onset - clickAt).toBeLessThanOrEqual(delay + 2);
    expect(e.shared.transport[TRANSPORT.calibrateAt]).toBe(-1);
  });
});
