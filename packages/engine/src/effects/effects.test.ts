import { BLOCK_SIZE } from '@gbr/shared';
import { describe, expect, it } from 'vitest';
import { peak, toneLevel } from '../analysis';
import { PitchDetector } from '../pitch';
import type { Effect, ProcessContext } from '../types';
import { EFFECT_CATALOG, effectPresets } from './catalog';
import { PartitionedConvolver } from './convolution';
import type { ChannelEq } from './eq';

const SR = 44100;
const ctx: ProcessContext = { sampleRate: SR, tempo: 120, playing: true, beat: 0 };

function run(fx: Effect, left: Float32Array, right: Float32Array = left.slice()): { l: Float32Array; r: Float32Array } {
  const l = left.slice();
  const r = right.slice();
  for (let o = 0; o < l.length; o += BLOCK_SIZE) {
    const n = Math.min(BLOCK_SIZE, l.length - o);
    const bl = l.subarray(o, o + n);
    const br = r.subarray(o, o + n);
    fx.process(bl, br, n, ctx);
  }
  return { l, r };
}

function noise(n: number, amp = 0.5, seed = 7): Float32Array<ArrayBuffer> {
  let s = seed;
  return new Float32Array(n).map(() => {
    s = (s * 16807) % 2147483647;
    return (s / 2147483647 - 0.5) * 2 * amp;
  });
}
const sine = (hz: number, seconds: number, amp = 0.5) => new Float32Array(Math.round(seconds * SR)).map((_, i) => amp * Math.sin((2 * Math.PI * hz * i) / SR));

describe('every built-in effect', () => {
  for (const info of EFFECT_CATALOG) {
    it(`${info.name}: safe on silence, noise, random settings and reset; presets are valid`, () => {
      const fx = info.create(SR);
      expect(Number.isInteger(fx.latency) && fx.latency >= 0).toBe(true);
      const ids = new Set(fx.params.map((p) => p.id));
      for (const pr of effectPresets(info.typeId)) for (const id of Object.keys(pr.values)) expect(ids, `${info.typeId} preset ${pr.name}: ${id}`).toContain(id);
      if (!info.generator) {
        const out = run(fx, new Float32Array(SR / 2));
        expect(peak(out.l), 'silence in, silence out').toBeLessThan(1e-6);
      }
      // Random settings, then loud noise: output must stay finite and bounded.
      let seed = 99;
      const rnd = () => {
        seed = (seed * 48271) % 2147483647;
        return seed / 2147483647;
      };
      for (let trial = 0; trial < 4; trial++) {
        fx.params.forEach((spec, i) => fx.setParam(i, spec.min + (spec.max - spec.min) * rnd()));
        const out = run(fx, noise(SR / 2, 0.8, trial + 1));
        for (const ch of [out.l, out.r]) {
          expect(ch.every(Number.isFinite), `${info.typeId} finite`).toBe(true);
          expect(peak(ch), `${info.typeId} bounded`).toBeLessThan(40);
        }
        expect(Number.isFinite(fx.tailSeconds())).toBe(true);
      }
      fx.reset();
      fx.params.forEach((spec, i) => fx.setParam(i, spec.default));
      if (!info.generator) {
        const out = run(fx, new Float32Array(SR / 4));
        expect(peak(out.l), 'reset clears state').toBeLessThan(1e-5);
      }
    });
  }
});

const make = (typeId: string, values: Record<string, number> = {}) => {
  const fx = EFFECT_CATALOG.find((x) => x.typeId === typeId)!.create(SR);
  for (const [k, v] of Object.entries(values)) fx.setParam(fx.params.findIndex((p) => p.id === k), v);
  return fx;
};
const db = (x: number) => 20 * Math.log10(x);

describe('effect behaviour', () => {
  it('Channel EQ: a +12 dB bell at 1 kHz lifts 1 kHz by 12 dB, leaves 100 Hz alone, and its curve matches', () => {
    const fx = make('channel-eq', { p2On: 1, p2Freq: 1000, p2Gain: 12, p2Q: 1, lsOn: 0, p1On: 0, p3On: 0, p4On: 0, hsOn: 0 }) as ChannelEq;
    const at1k = toneLevel(run(fx, sine(1000, 0.5)).l, SR, 1000, SR / 4);
    fx.reset();
    const at100 = toneLevel(run(fx, sine(100, 0.5)).l, SR, 100, SR / 4);
    expect(db(at1k / 0.5)).toBeCloseTo(12, 0);
    expect(Math.abs(db(at100 / 0.5))).toBeLessThan(0.5);
    expect(fx.responseDb(1000)).toBeCloseTo(12, 1);
  });

  it('Compressor: -6 dBFS over a -24 dB threshold at 4:1 comes down by about 13.5 dB', () => {
    const fx = make('compressor', { threshold: -24, ratio: 4, knee: 0, autoGain: 0, attack: 1, release: 50 });
    const out = run(fx, sine(200, 1, 0.5));
    const level = toneLevel(out.l, SR, 200, SR / 2);
    expect(db(level / 0.5)).toBeLessThan(-11);
    expect(db(level / 0.5)).toBeGreaterThan(-16);
  });

  it('Limiter: never exceeds its ceiling, and reports its look-ahead as latency', () => {
    const fx = make('limiter', { gain: 12, ceiling: -1 });
    expect(fx.latency).toBeGreaterThan(0);
    const out = run(fx, noise(SR, 0.9));
    expect(peak(out.l)).toBeLessThanOrEqual(Math.pow(10, -1 / 20) + 1e-6);
  });

  it('Noise Gate: mutes what is under the threshold and passes what is over it', () => {
    const quiet = run(make('noise-gate', { threshold: -40 }), sine(300, 0.5, 0.003));
    expect(peak(quiet.l, SR / 4)).toBeLessThan(0.0002);
    const loud = run(make('noise-gate', { threshold: -40 }), sine(300, 0.5, 0.3));
    expect(peak(loud.l, SR / 4)).toBeGreaterThan(0.29);
  });

  it('Tremolo: full depth swings the level from full to silence at the rate', () => {
    const out = run(make('tremolo', { rate: 4, depth: 1, smoothing: 0 }), sine(1000, 1, 0.5));
    const blocks = Array.from({ length: 40 }, (_, k) => peak(out.l, k * 1102, k * 1102 + 1102));
    expect(Math.max(...blocks)).toBeGreaterThan(0.45);
    expect(Math.min(...blocks)).toBeLessThan(0.08);
  });

  it('Stereo Delay: an impulse comes back after the left and right times', () => {
    const fx = make('stereo-delay', { sync: 0, leftTime: 100, rightTime: 200, mix: 1, feedback: 0, crossfeed: 0, lowCut: 20, highCut: 20000 });
    const x = new Float32Array(SR);
    x[0] = 1;
    const out = run(fx, x);
    const argmax = (a: Float32Array) => a.reduce((best, v, i) => (Math.abs(v) > Math.abs(a[best]!) ? i : best), 0);
    expect(argmax(out.l)).toBeCloseTo(0.1 * SR, -1);
    expect(argmax(out.r)).toBeCloseTo(0.2 * SR, -1);
  });

  it('Distortion adds odd harmonics to a sine', () => {
    const out = run(make('distortion', { drive: 30, tone: 12000 }), sine(220, 0.5, 0.5));
    expect(toneLevel(out.l, SR, 660, SR / 4)).toBeGreaterThan(toneLevel(out.l, SR, 220, SR / 4) * 0.1);
  });

  it('Bitcrusher at 1 bit leaves only two levels', () => {
    const out = run(make('bitcrusher', { bits: 1, downsample: 1, mix: 1 }), sine(100, 0.1, 0.5));
    const levels = new Set(Array.from(out.l).map((v) => Math.round(v * 100) / 100));
    expect(levels.size).toBeLessThanOrEqual(3);
  });

  it('Pitch Shifter (Vocals) raises a voice an octave, after its reported latency', () => {
    const fx = make('pitch-shifter', { semitones: 12, mode: 2, mix: 1 });
    const x = new Float32Array(SR * 1.5);
    for (let h = 1; h < 8; h++) for (let i = 0; i < x.length; i++) x[i] = x[i]! + (0.3 / h) * Math.sin((2 * Math.PI * 180 * h * i) / SR);
    const out = run(fx, x);
    const det = new PitchDetector(SR, 4096);
    const hz = det.detect(out.l.subarray(SR, SR + 4096))!.hz;
    expect(Math.abs(1200 * Math.log2(hz / 360))).toBeLessThan(15);
  });

  it('Direction Mixer with spread 0 makes mono; Gain inverts and swaps', () => {
    const l = noise(1000, 0.5, 1);
    const r = noise(1000, 0.5, 2);
    const m = run(make('direction-mixer', { spread: 0 }), l, r);
    expect(Math.max(...m.l.map((v, i) => Math.abs(v - m.r[i]!)))).toBeLessThan(1e-6);
    const g = run(make('gain', { invertL: 1, swap: 1 }), l, r);
    expect(g.l[10]).toBeCloseTo(r[10]!, 6);
    expect(g.r[10]).toBeCloseTo(-l[10]!, 6);
  });

  it('Space Designer: output starts after its block latency and rings out', () => {
    const fx = make('space-designer', { ir: 0, dry: -60, wet: 0, preDelay: 0 });
    const x = new Float32Array(SR * 2);
    x[0] = 1;
    const out = run(fx, x);
    expect(peak(out.l, 0, fx.latency - 1)).toBeLessThan(1e-6);
    expect(peak(out.l, fx.latency, fx.latency + SR / 10)).toBeGreaterThan(1e-3);
  });

  it('Plate reverb: an impulse makes a decaying, decorrelated stereo tail', () => {
    const fx = make('plate-reverb', { mix: 1 });
    const x = new Float32Array(SR * 3);
    x[0] = 1;
    const out = run(fx, x);
    const early = peak(out.l, SR * 0.1, SR * 0.4);
    const late = peak(out.l, SR * 2.5, SR * 3);
    expect(early).toBeGreaterThan(late * 3);
    let diff = 0;
    for (let i = SR / 2; i < SR; i++) diff += Math.abs(out.l[i]! - out.r[i]!);
    expect(diff).toBeGreaterThan(1);
  });

  it('partitioned convolution equals direct convolution', () => {
    const ir = noise(3000, 0.5, 3);
    const x = noise(4096, 0.5, 4);
    const conv = new PartitionedConvolver(ir, 512);
    const y = new Float32Array(x.length);
    for (let o = 0; o < x.length; o += 512) {
      const b = x.slice(o, o + 512);
      conv.process(b);
      y.set(b, o);
    }
    for (const n of [100, 1500, 3000, 4000]) {
      let direct = 0;
      for (let k = 0; k < ir.length && k <= n; k++) direct += ir[k]! * x[n - k]!;
      expect(y[n]).toBeCloseTo(direct, 4);
    }
  });
});

describe('plug-in delay compensation', () => {
  it('delays tracks without latency to line up with a track that has it, and exports drop the delay', async () => {
    const { Engine } = await import('../engine');
    const { renderSong, notesToEvents } = await import('../offline');
    const { PPQ } = await import('@gbr/shared');
    const e = new Engine({ sampleRate: SR });
    const synth = { typeId: 'analog', state: { osc1Wave: 0, ampAttack: 0.0005, ampSustain: 1, ampRelease: 0.005, drift: 0, velAmp: 0, level: -6 } };
    e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: synth, events: notesToEvents([{ tick: PPQ, length: PPQ, note: 69, velocity: 127 }]) } });
    e.handleMessage({ type: 'setTrack', slot: 1, config: { instrument: synth, effects: [{ typeId: 'limiter', state: { gain: 0, ceiling: 0 } }], events: notesToEvents([{ tick: PPQ, length: PPQ, note: 69, velocity: 127 }]) } });
    const lim = make('limiter');
    expect(e.outputLatency()).toBe(lim.latency);
    const out = renderSong(e, { startTick: 0, endTick: PPQ * 4, includeTail: false });
    // Both notes start at beat 2 (0.5 s) in the export: the first sound is there, not a latency later or earlier.
    const first = out.left.findIndex((v) => Math.abs(v) > 0.01);
    expect(first).toBeGreaterThanOrEqual(SR / 2 - 2);
    expect(first).toBeLessThan(SR / 2 + 40);
  });
});

describe('Amp Designer', () => {
  it('more gain means more harmonics; the cabinet rolls off the top; idle is silent', async () => {
    const { synthCabIr } = await import('./amp');
    const clean = run(make('amp-designer', { amp: 3, gain: 1, reverbOn: 0 }), sine(110, 0.5, 0.3));
    const dirty = run(make('amp-designer', { amp: 18, cabinet: 18, gain: 9, reverbOn: 0 }), sine(110, 0.5, 0.3));
    const ratio = (x: Float32Array) => toneLevel(x, SR, 330, SR / 4) / Math.max(1e-9, toneLevel(x, SR, 110, SR / 4));
    expect(ratio(dirty.l)).toBeGreaterThan(ratio(clean.l) * 2);
    const ir = synthCabIr(8, 3, 0.3, 0.3, SR);
    const at = (f: number) => {
      let re = 0, im = 0;
      for (let i = 0; i < ir.length; i++) {
        re += ir[i]! * Math.cos((2 * Math.PI * f * i) / SR);
        im -= ir[i]! * Math.sin((2 * Math.PI * f * i) / SR);
      }
      return Math.hypot(re, im);
    };
    expect(at(10000)).toBeLessThan(at(1000) * 0.2);
    // Edge of the cone is darker than the centre.
    const edge = synthCabIr(8, 3, 1, 0.3, SR);
    const hf = (x: Float32Array) => {
      let re = 0, im = 0;
      for (let i = 0; i < x.length; i++) {
        re += x[i]! * Math.cos((2 * Math.PI * 4000 * i) / SR);
        im -= x[i]! * Math.sin((2 * Math.PI * 4000 * i) / SR);
      }
      return Math.hypot(re, im);
    };
    expect(hf(edge)).toBeLessThan(hf(ir));
  });
});

describe('Pedalboard', () => {
  it('runs its pedals in order, bypasses with the footswitch, and mixes a parallel bus', async () => {
    const { pedalboardState } = await import('./pedalboard');
    const fx = make('pedalboard', pedalboardState([['Clean Boost', [0.5]]]));
    // Clean Boost at half is +12 dB.
    expect(db(peak(run(fx, sine(440, 0.2, 0.1)).l, SR / 10) / 0.1)).toBeCloseTo(12, 0);
    const off = make('pedalboard', pedalboardState([['Clean Boost', [0.5], false]]));
    expect(db(peak(run(off, sine(440, 0.2, 0.1)).l, SR / 10) / 0.1)).toBeCloseTo(0, 1);
    // Splitter, a boost on bus B, mixer at A 1, B 1: dry plus boosted.
    const par = make('pedalboard', pedalboardState([['Splitter', [0, 0.4]], ['Clean Boost', [0.25], true, 1], ['Mixer', [1, 1, 0.5, 0]]]));
    const level = peak(run(par, sine(440, 0.2, 0.1)).l, SR / 10);
    expect(db(level / 0.1)).toBeCloseTo(db(1 + 2), 0);
  });
});

describe('Pedalboard macros', () => {
  it('drives a pedal control from a MIDI controller', async () => {
    const { pedalboardState } = await import('./pedalboard');
    // Clean Boost with its Boost knob at 0; macro 1 (expression, CC 11) mapped to slot 1 control 1.
    const fx = make('pedalboard', { ...pedalboardState([['Clean Boost', [0]]]), m0slot: 1, m0knob: 0, m0value: 0 });
    expect(db(peak(run(fx, sine(440, 0.2, 0.1)).l, SR / 10) / 0.1)).toBeCloseTo(0, 1);
    fx.controlChange?.(11, 127);
    expect(db(peak(run(fx, sine(440, 0.2, 0.1)).l, SR / 10) / 0.1)).toBeCloseTo(24, 0);
    fx.controlChange?.(12, 0);
    expect(db(peak(run(fx, sine(440, 0.2, 0.1)).l, SR / 10) / 0.1)).toBeCloseTo(24, 0);
  });
});
