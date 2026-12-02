import { EV } from '@gbr/shared';
import { describe, expect, it } from 'vitest';
import { Arpeggiator, renderArpeggio } from './arp';
import { setState } from './types';

const SR = 44100;
/** Runs the arpeggiator for `seconds` at 120 BPM; `play` adds input events per block. Returns note-ons with times. */
function run(state: Record<string, number>, seconds: number, play: (block: number, push: (offset: number, kind: number, d1: number, d2: number) => void) => void, playing = true) {
  const arp = new Arpeggiator();
  setState(arp, state);
  const input = new Int32Array(64 * 4);
  const out = new Int32Array(256 * 4);
  const ons: { t: number; note: number; vel: number }[] = [];
  const offs: { t: number; note: number }[] = [];
  const blocks = Math.ceil((seconds * SR) / 128);
  for (let b = 0; b < blocks; b++) {
    let count = 0;
    play(b, (offset, kind, d1, d2) => {
      input.set([offset, kind, d1, d2], count * 4);
      count++;
    });
    const beat = ((b * 128) / SR) * 2; // 120 BPM: two beats per second
    const n = arp.process(input, count, out, 128, { sampleRate: SR, tempo: 120, playing, beat });
    for (let i = 0; i < n; i++) {
      const t = (b * 128 + out[i * 4]!) / SR;
      if (out[i * 4 + 1] === EV.noteOn) ons.push({ t, note: out[i * 4 + 2]!, vel: out[i * 4 + 3]! });
      else if (out[i * 4 + 1] === EV.noteOff) offs.push({ t, note: out[i * 4 + 2]! });
    }
  }
  return { ons, offs, arp };
}
const chord = (notes: number[], offBlock = 10_000) => (b: number, push: (o: number, k: number, d1: number, d2: number) => void) => {
  if (b === 0) for (const n of notes) push(0, EV.noteOn, n, 100);
  if (b === offBlock) for (const n of notes) push(0, EV.noteOff, n, 0);
};

describe('Arpeggiator (E14)', () => {
  it('plays held notes upwards in sixteenths, locked to the beat', () => {
    const { ons } = run({ order: 0, rate: 6 }, 1, chord([64, 60, 67]));
    expect(ons.slice(0, 6).map((o) => o.note)).toEqual([60, 64, 67, 60, 64, 67]);
    // A sixteenth at 120 BPM is 125 ms.
    expect(ons[1]!.t - ons[0]!.t).toBeCloseTo(0.125, 2);
    expect(ons[0]!.t).toBeCloseTo(0, 2);
  });

  it('down, up/down, as played, octave range and chord orders', () => {
    expect(run({ order: 1 }, 0.5, chord([60, 64, 67])).ons.slice(0, 3).map((o) => o.note)).toEqual([67, 64, 60]);
    expect(run({ order: 2 }, 1, chord([60, 64, 67])).ons.slice(0, 6).map((o) => o.note)).toEqual([60, 64, 67, 64, 60, 64]);
    expect(run({ order: 4 }, 0.5, chord([67, 60, 64])).ons.slice(0, 3).map((o) => o.note)).toEqual([67, 60, 64]);
    expect(run({ order: 0, octaves: 2 }, 1, chord([60, 64])).ons.slice(0, 4).map((o) => o.note)).toEqual([60, 64, 72, 76]);
    const chordStep = run({ order: 5 }, 0.2, chord([60, 64, 67])).ons;
    expect(chordStep.filter((o) => o.t < 0.01).map((o) => o.note).sort()).toEqual([60, 64, 67]);
  });

  it('gate sets note length; releasing the keys stops it; latch keeps it going', () => {
    const { ons, offs } = run({ rate: 6, gate: 0.5 }, 0.5, chord([60]));
    expect(offs[0]!.t - ons[0]!.t).toBeCloseTo(0.0625, 2);
    const stopped = run({}, 1, chord([60, 64], 100));
    expect(stopped.ons.every((o) => o.t < 0.3)).toBe(true);
    expect(stopped.arp.busy).toBe(false);
    const latched = run({ latch: 1 }, 1, chord([60, 64], 100));
    expect(latched.ons.some((o) => o.t > 0.6)).toBe(true);
  });

  it('starts on the first key while the transport is stopped', () => {
    const { ons } = run({ rate: 3 }, 1, (b, push) => {
      if (b === 37) push(50, EV.noteOn, 60, 90);
    }, false);
    expect(ons[0]!.t).toBeCloseTo((37 * 128 + 50) / SR, 3);
    expect(ons[1]!.t - ons[0]!.t).toBeCloseTo(0.25, 2);
  });

  it('a step pattern rests, accents and ties', () => {
    const state: Record<string, number> = { pattern: 1, patternLength: 4, step2On: 0, step3Tie: 0, step1Vel: 1, step4Vel: 0.5, velocityMode: 2 };
    const { ons } = run(state, 0.5, chord([60]));
    const times = ons.map((o) => Math.round(o.t / 0.125));
    expect(times.slice(0, 3)).toEqual([0, 2, 3]);
    expect(ons[0]!.vel).toBe(127);
    expect(ons[2]!.vel).toBe(64);
  });

  it('Render Arpeggio to Region turns held notes into explicit notes', () => {
    const notes = renderArpeggio([{ tick: 0, length: 960, note: 60, velocity: 100 }, { tick: 0, length: 960, note: 64, velocity: 100 }], { order: 0, rate: 3 }, 960);
    // One beat of held notes at eighth-note rate: two notes.
    expect(notes.map((n) => n.note)).toEqual([60, 64]);
    expect(notes[1]!.tick).toBe(480);
  });
});

describe('Arpeggiator in the engine', () => {
  it('a track with the arpeggiator on plays its held chord as an arpeggio during playback', async () => {
    const { registerInstrument } = await import('./registry');
    const { notesToEvents, renderOffline } = await import('./offline');
    const { CMD } = await import('./queue');
    const { AnalogSynth } = await import('./instruments/analog/analog-synth');
    const heard: { t: number; note: number }[] = [];
    let now = 0;
    registerInstrument('spy', (sr) => {
      const synth = new AnalogSynth(sr);
      const on = synth.noteOn.bind(synth);
      synth.noteOn = (note: number, v: number) => {
        heard.push({ t: now, note });
        on(note, v);
      };
      return synth;
    });
    renderOffline({
      seconds: 1,
      setup: (e) => {
        e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: { typeId: 'spy', state: {} }, arp: { typeId: 'arpeggiator', state: { rate: 6 } }, events: notesToEvents([60, 64, 67].map((note) => ({ tick: 0, length: 3840, note, velocity: 100 }))) } });
        e.queue.push(CMD.play);
      },
      onBlock: (_e, t) => {
        now = t;
      },
    });
    expect(heard.slice(0, 4).map((h) => h.note)).toEqual([60, 64, 67, 60]);
    expect(heard[1]!.t - heard[0]!.t).toBeCloseTo(0.125, 2);
  });
});
