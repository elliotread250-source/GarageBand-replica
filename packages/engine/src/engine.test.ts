import { PPQ } from '@gbr/shared';
import { describe, expect, it } from 'vitest';
import { peak, rms, toneLevel } from './analysis';
import { type Engine } from './engine';
import { notesToEvents, renderOffline } from './offline';
import { CMD, METRO, STRIP, TARGET } from './queue';
import { MASTER_SLOT, TRANSPORT } from './shared-state';
import { checkGolden } from './test/golden';
import { decodeWav, encodeWav } from './wav';

const SR = 44100;
/** A plain sine patch: one oscillator, no filter movement, instant envelope. */
const SINE = { osc1Wave: 3, osc1Level: 1, ampAttack: 0.0005, ampDecay: 0.05, ampSustain: 1, ampRelease: 0.005, drift: 0, velAmp: 0, level: 0 };

function sineTrack(engine: Engine, slot = 0, extra: Record<string, unknown> = {}): void {
  engine.handleMessage({ type: 'setTrack', slot, config: { instrument: { typeId: 'analog', state: SINE }, liveInput: true, ...extra } });
}

describe('Engine', () => {
  it('is silent with no input', () => {
    const out = renderOffline({ seconds: 0.5, setup: (e) => sineTrack(e) });
    expect(peak(out.left)).toBe(0);
    expect(peak(out.right)).toBe(0);
  });

  it('plays a live note at the right pitch and level', () => {
    const out = renderOffline({
      seconds: 1,
      setup: (e) => {
        sineTrack(e);
        e.queue.push(CMD.noteOn, -1, 69, 1);
      },
    });
    const from = SR * 0.2;
    expect(toneLevel(out.left, SR, 440, from)).toBeGreaterThan(0.9);
    expect(toneLevel(out.left, SR, 440, from)).toBeLessThan(1.1);
    expect(toneLevel(out.left, SR, 880, from)).toBeLessThan(0.01);
    // Centred mono source: identical on both channels, unity at centre.
    expect(rms(out.right, from)).toBeCloseTo(rms(out.left, from), 6);
  });

  it('starts scheduled notes on their exact sample', () => {
    // One beat at 120 BPM = 0.5 s = sample 22050.
    const out = renderOffline({
      seconds: 1,
      setup: (e) => {
        sineTrack(e, 0, { events: notesToEvents([{ tick: PPQ, length: PPQ / 2, note: 69, velocity: 127 }]) });
        e.queue.push(CMD.play);
      },
    });
    const first = out.left.findIndex((x) => Math.abs(x) > 1e-6);
    expect(first).toBeGreaterThanOrEqual(22050);
    expect(first).toBeLessThanOrEqual(22052);
    expect(peak(out.left, 0, 22050)).toBe(0);
    // The note is released after half a beat (0.25 s) and fades quickly.
    expect(rms(out.left, SR * 0.85, SR * 0.95)).toBeLessThan(1e-3);
  });

  it('follows tempo changes', () => {
    const run = (bpm: number) =>
      renderOffline({
        seconds: 1.5,
        setup: (e) => {
          sineTrack(e, 0, { events: notesToEvents([{ tick: PPQ * 2, length: PPQ, note: 69, velocity: 100 }]) });
          e.queue.push(CMD.setTempo, 0, bpm);
          e.queue.push(CMD.play);
        },
      }).left.findIndex((x) => Math.abs(x) > 1e-6);
    expect(run(120)).toBeGreaterThanOrEqual(44100);
    expect(run(120)).toBeLessThanOrEqual(44102);
    expect(run(240)).toBeGreaterThanOrEqual(22050);
    expect(run(240)).toBeLessThanOrEqual(22052);
  });

  it('applies gain, pan, mute and solo', () => {
    const level = (configure: (e: Engine) => void) => {
      const out = renderOffline({
        seconds: 0.6,
        setup: (e) => {
          sineTrack(e, 0);
          sineTrack(e, 1, { instrument: { typeId: 'analog', state: { ...SINE, osc1Octave: 1 } } });
          configure(e);
          e.queue.push(CMD.noteOn, -1, 69, 1);
        },
      });
      const from = SR * 0.3;
      return {
        lowL: toneLevel(out.left, SR, 440, from),
        lowR: toneLevel(out.right, SR, 440, from),
        highL: toneLevel(out.left, SR, 880, from),
      };
    };
    const both = level(() => undefined);
    expect(both.lowL).toBeGreaterThan(0.9);
    expect(both.highL).toBeGreaterThan(0.9);

    const half = level((e) => e.queue.push(CMD.setStrip, 0, STRIP.gain, 0.5));
    expect(half.lowL / both.lowL).toBeCloseTo(0.5, 2);

    const hardLeft = level((e) => e.queue.push(CMD.setStrip, 0, STRIP.pan, -1));
    // 0.01 allows for Goertzel leakage from the 880 Hz tone on the other track.
    expect(hardLeft.lowR).toBeLessThan(0.01);
    expect(hardLeft.lowL / both.lowL).toBeCloseTo(Math.SQRT2, 2);

    const muted = level((e) => e.queue.push(CMD.setStrip, 0, STRIP.mute, 1));
    expect(muted.lowL).toBeLessThan(0.01);
    expect(muted.highL).toBeGreaterThan(0.9);

    const soloed = level((e) => e.queue.push(CMD.setStrip, 0, STRIP.solo, 1));
    expect(soloed.lowL).toBeGreaterThan(0.9);
    expect(soloed.highL).toBeLessThan(0.01);
  });

  it('mutes without a click', () => {
    const out = renderOffline({
      seconds: 0.5,
      setup: (e) => {
        sineTrack(e);
        e.queue.push(CMD.noteOn, -1, 45, 1);
      },
      onBlock: (e, time) => {
        if (Math.abs(time - 0.25) < 0.0015) e.queue.push(CMD.setStrip, 0, STRIP.mute, 1);
      },
    });
    // A 110 Hz sine changes by at most ~0.016 per sample; an abrupt mute would jump by up to 1.0.
    let maxStep = 0;
    for (let i = 1; i < out.left.length; i++) maxStep = Math.max(maxStep, Math.abs(out.left[i]! - out.left[i - 1]!));
    expect(maxStep).toBeLessThan(0.05);
    expect(rms(out.left, SR * 0.4)).toBeLessThan(1e-4);
  });

  it('loops the cycle area without gaps', () => {
    // Cycle the first bar at 240 BPM (1 bar = 1 s). A note on beat 1 must come round again.
    const out = renderOffline({
      seconds: 2.5,
      setup: (e) => {
        sineTrack(e, 0, { events: notesToEvents([{ tick: 0, length: PPQ / 4, note: 69, velocity: 127 }]) });
        e.queue.push(CMD.setTempo, 0, 240);
        e.queue.push(CMD.setCycle, 0, 1, 0, PPQ * 4);
        e.queue.push(CMD.play);
      },
    });
    for (const start of [0, 1, 2]) {
      expect(rms(out.left, SR * start + 200, SR * start + 2000)).toBeGreaterThan(0.3);
      expect(rms(out.left, SR * (start + 0.4), SR * (start + 0.45))).toBeLessThan(1e-3);
    }
  });

  it('counts in before recording and reports the recording state', () => {
    let recordingDuringCountIn = -1;
    let recordingAfter = -1;
    let countInBars = -1;
    const out = renderOffline({
      seconds: 3,
      setup: (e) => {
        sineTrack(e);
        e.queue.push(CMD.setMetronome, 0, METRO.enabled | METRO.whileRecording | METRO.accentBar, 0.8, 0);
        e.queue.push(CMD.playWithCountIn, 0, 1, 1);
      },
      onBlock: (e, time) => {
        if (Math.abs(time - 1) < 0.002) {
          recordingDuringCountIn = e.shared.transport[TRANSPORT.recording]!;
          countInBars = e.shared.transport[TRANSPORT.countIn]!;
        }
        if (Math.abs(time - 2.5) < 0.002) recordingAfter = e.shared.transport[TRANSPORT.recording]!;
      },
    });
    // One bar of 4/4 at 120 BPM lasts 2 s: four count-in clicks, then recording starts at bar 1.
    expect(recordingDuringCountIn).toBe(0);
    expect(countInBars).toBe(1);
    expect(recordingAfter).toBe(1);
    for (const beat of [0, 0.5, 1, 1.5, 2, 2.5]) {
      expect(peak(out.left, SR * beat, SR * beat + 400)).toBeGreaterThan(0.05);
      expect(peak(out.left, SR * (beat + 0.3), SR * (beat + 0.4))).toBeLessThan(0.01);
    }
    // The bar accent is louder than the other beats.
    expect(peak(out.left, 0, 400)).toBeGreaterThan(peak(out.left, SR * 0.5, SR * 0.5 + 400) * 1.2);
  });

  it('keeps the metronome silent when it is off', () => {
    const out = renderOffline({
      seconds: 1,
      setup: (e) => {
        sineTrack(e);
        e.queue.push(CMD.setMetronome, 0, METRO.whilePlaying, 0.8, 0);
        e.queue.push(CMD.play);
      },
    });
    expect(peak(out.left)).toBe(0);
  });

  it('feeds the shared echo and reverb through sends', () => {
    const run = (echo: number, reverb: number) =>
      renderOffline({
        seconds: 2,
        setup: (e) => {
          sineTrack(e, 0, { echoSend: echo, reverbSend: reverb, events: notesToEvents([{ tick: 0, length: 120, note: 69, velocity: 127 }]) });
          e.queue.push(CMD.play);
        },
      });
    const dry = run(0, 0);
    const withEcho = run(0.8, 0);
    const withReverb = run(0, 0.8);
    // The note lasts ~60 ms. The default eighth-note echo at 120 BPM returns 250 ms later.
    expect(rms(dry.left, SR * 0.3)).toBeLessThan(1e-4);
    expect(rms(dry.left, SR * 0.25, SR * 0.31)).toBeLessThan(1e-4);
    expect(rms(withEcho.left, SR * 0.25, SR * 0.31)).toBeGreaterThan(0.05);
    expect(rms(withReverb.left, SR * 0.2, SR * 0.6)).toBeGreaterThan(0.005);
    // Reverb decorrelates the channels; the dry sine is identical left and right.
    let diff = 0;
    for (let i = Math.floor(SR * 0.2); i < SR * 0.6; i++) diff += Math.abs(withReverb.left[i]! - withReverb.right[i]!);
    expect(diff).toBeGreaterThan(1);
  });

  it('changes instrument parameters through the command queue', () => {
    const out = renderOffline({
      seconds: 1,
      setup: (e) => {
        sineTrack(e);
        e.queue.push(CMD.noteOn, -1, 69, 1);
      },
      onBlock: (e, time) => {
        const index = e.track(0)!.instrument!.params.findIndex((p) => p.id === 'osc1Octave');
        if (Math.abs(time - 0.5) < 0.0015) e.queue.push(CMD.setParam, 0, TARGET.instrument, index, 1);
      },
    });
    expect(toneLevel(out.left, SR, 440, SR * 0.2, SR * 0.45)).toBeGreaterThan(0.9);
    expect(toneLevel(out.left, SR, 880, SR * 0.7, SR * 0.95)).toBeGreaterThan(0.9);
  });

  it('publishes meters and transport position', () => {
    let masterPeak = 0;
    let ticks = 0;
    renderOffline({
      seconds: 1,
      setup: (e) => {
        sineTrack(e);
        e.queue.push(CMD.noteOn, -1, 69, 1);
        e.queue.push(CMD.play);
      },
      onBlock: (e, time) => {
        if (time > 0.9) {
          const m = [0, 0, 0, 0];
          e.shared.readMeter(MASTER_SLOT, m);
          masterPeak = Math.max(masterPeak, m[0]!);
          ticks = e.shared.transport[TRANSPORT.positionTicks]!;
        }
      },
    });
    expect(masterPeak).toBeGreaterThan(0.9);
    expect(masterPeak).toBeLessThan(1.1);
    // ~1 s at 120 BPM = 2 beats.
    expect(ticks).toBeGreaterThan(PPQ * 1.9);
    expect(ticks).toBeLessThan(PPQ * 2.01);
  });

  it('chases sustain but does not retrigger notes when starting mid-song', () => {
    const out = renderOffline({
      seconds: 0.5,
      setup: (e) => {
        sineTrack(e, 0, { events: notesToEvents([{ tick: 0, length: PPQ * 8, note: 69, velocity: 127 }]) });
        e.queue.push(CMD.locate, 0, PPQ * 2);
        e.queue.push(CMD.play);
      },
    });
    expect(peak(out.left)).toBe(0);
  });

  it('publishes live events with the playhead tick for recording', () => {
    const seen: [number, boolean, number, number][] = [];
    let recording = 0;
    renderOffline({
      seconds: 1.5,
      setup: (e) => {
        sineTrack(e);
        e.queue.push(CMD.play);
      },
      onBlock: (e, time) => {
        // One beat (0.5 s at 120 BPM) after starting, punch in and play a note.
        if (Math.abs(time - 0.5) < 0.0015) {
          e.queue.push(CMD.setRecording, 0, 1);
          e.queue.push(CMD.noteOn, -1, 64, 0.5);
        }
        if (Math.abs(time - 1) < 0.0015) e.queue.push(CMD.noteOff, -1, 64);
        if (time > 0.75 && time < 0.8) recording = e.shared.transport[TRANSPORT.recording]!;
        e.shared.drainLive((tick, _s, playing, kind, d1) => seen.push([Math.round(tick), playing, kind, d1]));
      },
    });
    expect(recording).toBe(1);
    expect(seen).toHaveLength(2);
    expect(seen[0]![2]).toBe(0);
    expect(seen[1]![2]).toBe(1);
    // Within one 128-frame block (about 6 ticks at 120 BPM) of beat 2 and beat 3.
    expect(Math.abs(seen[0]![0] - PPQ)).toBeLessThan(8);
    expect(Math.abs(seen[1]![0] - PPQ * 2)).toBeLessThan(8);
    expect(seen.every((s) => s[1])).toBe(true);
  });

  it('renders identically twice (deterministic)', () => {
    const run = () =>
      renderOffline({
        seconds: 1,
        setup: (e) => {
          e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: { typeId: 'analog', state: { unisonVoices: 4, noiseLevel: 0.2, filter1Cutoff: 1500, filter1Res: 0.4 } }, reverbSend: 0.3, events: notesToEvents([{ tick: 0, length: PPQ, note: 57, velocity: 100 }, { tick: 0, length: PPQ, note: 64, velocity: 90 }]) } });
          e.queue.push(CMD.play);
        },
      });
    const a = run();
    const b = run();
    expect(Buffer.from(a.left.buffer).equals(Buffer.from(b.left.buffer))).toBe(true);
    expect(Buffer.from(a.right.buffer).equals(Buffer.from(b.right.buffer))).toBe(true);
  });

  it('matches the golden render of a short arrangement', () => {
    const out = renderOffline({
      seconds: 4,
      setup: (e) => {
        const bass = { osc1Wave: 0, osc1Octave: -1, subLevel: 0.5, filter1Type: 2, filter1Cutoff: 300, filter1Res: 0.3, filter1Env: 0.5, fenvDecay: 0.2, fenvSustain: 0.1, ampSustain: 0.7, level: -8 };
        const pad = { osc1Wave: 0, osc2Wave: 1, osc2Level: 0.6, osc2Fine: 8, unisonVoices: 3, unisonDetune: 0.3, filter1Cutoff: 2200, ampAttack: 0.25, ampRelease: 0.6, chorusMix: 0.4, level: -14 };
        e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: { typeId: 'analog', state: bass }, events: notesToEvents([0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ tick: i * PPQ, length: PPQ * 0.8, note: i % 4 === 3 ? 43 : 36, velocity: 100 }))) } });
        e.handleMessage({ type: 'setTrack', slot: 1, config: { instrument: { typeId: 'analog', state: pad }, pan: 0.2, reverbSend: 0.4, echoSend: 0.15, events: notesToEvents([60, 64, 67, 71].map((note) => ({ tick: 0, length: PPQ * 7, note, velocity: 80 }))) } });
        e.queue.push(CMD.play);
      },
    });
    expect(peak(out.left)).toBeLessThan(1);
    expect(checkGolden('arrangement-bass-pad', out)).toEqual([]);
  });
});

describe('WAV codec', () => {
  it('round-trips 16, 24 and 32-bit audio', () => {
    const l = new Float32Array(1000).map((_, i) => Math.sin(i / 10) * 0.8);
    const r = new Float32Array(1000).map((_, i) => Math.cos(i / 7) * 0.5);
    for (const bitDepth of [16, 24, 32] as const) {
      const decoded = decodeWav(encodeWav([l, r], 44100, { bitDepth }));
      expect(decoded.sampleRate).toBe(44100);
      expect(decoded.bitDepth).toBe(bitDepth);
      expect(decoded.channels).toHaveLength(2);
      const tolerance = bitDepth === 16 ? 2 / 32768 : bitDepth === 24 ? 1 / 8000000 : 1e-7;
      for (let i = 0; i < 1000; i += 37) {
        expect(Math.abs(decoded.channels[0]![i]! - l[i]!)).toBeLessThan(tolerance);
        expect(Math.abs(decoded.channels[1]![i]! - r[i]!)).toBeLessThan(tolerance);
      }
    }
  });
  it('dithers 16-bit output without exceeding one LSB of error', () => {
    const quiet = new Float32Array(2000).fill(0.00001);
    const decoded = decodeWav(encodeWav([quiet], 44100, { bitDepth: 16, dither: true }));
    const values = new Set(decoded.channels[0]);
    expect(values.size).toBeGreaterThan(1);
    expect(peak(decoded.channels[0]!)).toBeLessThanOrEqual(2 / 32768);
  });
  it('rejects files that are not WAV', () => {
    expect(() => decodeWav(new Uint8Array(64))).toThrow('Not a WAV file');
  });
});
