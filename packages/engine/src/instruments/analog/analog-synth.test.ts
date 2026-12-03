import { describe, expect, it } from 'vitest';
import { averageSpectrum, peak, rms, toneLevel, toneLevelWindowed } from '../../analysis';
import type { ProcessContext } from '../../types';
import { setState } from '../../types';
import { AnalogSynth } from './analog-synth';
import { ANALOG_PARAMS } from './params';

const SR = 44100;
const ctx: ProcessContext = { sampleRate: SR, tempo: 120, playing: false, beat: 0 };
const BASE = { osc1Level: 1, ampAttack: 0.0005, ampDecay: 0.05, ampSustain: 1, ampRelease: 0.01, drift: 0, velAmp: 0, level: 0 };

function render(state: Record<string, number>, seconds: number, play: (synth: AnalogSynth, block: number, time: number) => void) {
  const synth = new AnalogSynth(SR);
  setState(synth, { ...BASE, ...state });
  const frames = Math.ceil((seconds * SR) / 128) * 128;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let pos = 0, block = 0; pos < frames; pos += 128, block++) {
    play(synth, block, pos / SR);
    synth.process(left, right, pos, 128, ctx);
  }
  return { left, right, synth };
}

const at = (block: number, target: number) => block === target;

describe('AnalogSynth', () => {
  it('declares unique parameter ids with defaults inside their ranges', () => {
    const ids = new Set(ANALOG_PARAMS.map((p) => p.id));
    expect(ids.size).toBe(ANALOG_PARAMS.length);
    for (const p of ANALOG_PARAMS) {
      expect(p.default).toBeGreaterThanOrEqual(p.min);
      expect(p.default).toBeLessThanOrEqual(p.max);
    }
  });

  it('plays every waveform in tune', () => {
    for (const wave of [0, 1, 2, 3]) {
      const { left } = render({ osc1Wave: wave }, 0.6, (s, b) => at(b, 0) && s.noteOn(57, 1));
      // A3 = 220 Hz. The fundamental dominates and neighbours a quarter-tone away are far weaker.
      const fundamental = toneLevel(left, SR, 220, SR * 0.1);
      expect(fundamental).toBeGreaterThan(0.5);
      expect(toneLevel(left, SR, 226.4, SR * 0.1)).toBeLessThan(fundamental * 0.25);
      expect(toneLevel(left, SR, 213.7, SR * 0.1)).toBeLessThan(fundamental * 0.25);
    }
  });

  it('tunes oscillators by octave, semitone and fine', () => {
    const { left } = render({ osc1Wave: 3, osc1Octave: 1, osc1Semi: 7, osc1Fine: 0 }, 0.5, (s, b) => at(b, 0) && s.noteOn(57, 1));
    // A3 up an octave and a fifth = E5 = 659.26 Hz
    expect(toneLevel(left, SR, 659.26, SR * 0.1)).toBeGreaterThan(0.9);
  });

  it('keeps aliasing low for a high saw note', () => {
    const { left } = render({ osc1Wave: 0 }, 0.75, (s, b) => at(b, 0) && s.noteOn(96, 1));
    // C7 = 2093 Hz. Energy that is not on a harmonic is aliasing.
    const size = 16384;
    const spectrum = averageSpectrum(left.subarray(4096), size);
    const binHz = SR / size;
    let harmonic = 0;
    let other = 0;
    for (let i = 2; i < spectrum.length; i++) {
      const hz = i * binHz;
      const nearest = Math.round(hz / 2093) * 2093;
      const power = spectrum[i]! * spectrum[i]!;
      if (nearest > 0 && Math.abs(hz - nearest) < binHz * 4) harmonic += power;
      else other += power;
    }
    expect(10 * Math.log10(other / harmonic)).toBeLessThan(-30);
  });

  it('low-pass filter removes highs and resonance adds a peak at the cutoff', () => {
    const open = render({ osc1Wave: 0 }, 0.5, (s, b) => at(b, 0) && s.noteOn(45, 1));
    const closed = render({ osc1Wave: 0, filter1Type: 2, filter1Cutoff: 400 }, 0.5, (s, b) => at(b, 0) && s.noteOn(45, 1));
    const resonant = render({ osc1Wave: 0, filter1Type: 0, filter1Cutoff: 880, filter1Res: 0.85 }, 0.5, (s, b) => at(b, 0) && s.noteOn(45, 1));
    const flat = render({ osc1Wave: 0, filter1Type: 0, filter1Cutoff: 880, filter1Res: 0 }, 0.5, (s, b) => at(b, 0) && s.noteOn(45, 1));
    // 110 Hz saw: harmonic 30 = 3300 Hz, harmonic 8 = 880 Hz. 3300 Hz is three octaves above the 400 Hz cutoff.
    const h30open = toneLevelWindowed(open.left, SR, 3300, SR * 0.1);
    const h30closed = toneLevelWindowed(closed.left, SR, 3300, SR * 0.1);
    expect(20 * Math.log10(h30closed / h30open)).toBeLessThan(-60);
    expect(toneLevel(closed.left, SR, 110, SR * 0.1) / toneLevel(open.left, SR, 110, SR * 0.1)).toBeGreaterThan(0.8);
    expect(toneLevelWindowed(resonant.left, SR, 880, SR * 0.1)).toBeGreaterThan(toneLevelWindowed(flat.left, SR, 880, SR * 0.1) * 2);
  });

  it('high-pass and band-pass shape the spectrum', () => {
    const open = render({ osc1Wave: 0 }, 0.5, (s, b) => at(b, 0) && s.noteOn(45, 1));
    const hp = render({ osc1Wave: 0, filter1Type: 3, filter1Cutoff: 2000 }, 0.5, (s, b) => at(b, 0) && s.noteOn(45, 1));
    const bp = render({ osc1Wave: 0, filter1Type: 4, filter1Cutoff: 1100, filter1Res: 0.6 }, 0.5, (s, b) => at(b, 0) && s.noteOn(45, 1));
    const gain = (x: Float32Array, hz: number) => 20 * Math.log10(toneLevelWindowed(x, SR, hz, SR * 0.1) / toneLevelWindowed(open.left, SR, hz, SR * 0.1));
    // 12 dB/octave high-pass: 110 Hz is over four octaves below the cutoff; 4400 Hz passes.
    expect(gain(hp.left, 110)).toBeLessThan(-40);
    expect(Math.abs(gain(hp.left, 4400))).toBeLessThan(3);
    // Band-pass: the centre passes (with a resonant lift), a decade below is cut by its 6 dB/octave skirt.
    expect(gain(bp.left, 1100)).toBeGreaterThan(-1);
    expect(gain(bp.left, 110)).toBeLessThan(-12);
  });

  it('follows attack, sustain and release times', () => {
    const { left } = render({ osc1Wave: 3, ampAttack: 0.2, ampDecay: 0.1, ampSustain: 0.5, ampRelease: 0.3 }, 1.6, (s, b) => {
      if (at(b, 0)) s.noteOn(69, 1);
      if (at(b, Math.round((0.8 * SR) / 128))) s.noteOff(69);
    });
    const level = (t: number) => rms(left, SR * t, SR * (t + 0.02)) * Math.SQRT2;
    expect(level(0.02)).toBeLessThan(0.35); // still rising
    expect(level(0.18)).toBeGreaterThan(0.85); // attack nearly complete
    expect(level(0.7)).toBeCloseTo(0.5, 1); // sustain
    expect(level(0.95)).toBeLessThan(0.05); // released (-60 dB in 0.3 s)
    expect(level(1.4)).toBeLessThan(1e-4);
  });

  it('goes idle after release and produces exact silence', () => {
    const { left, synth } = render({}, 1, (s, b) => {
      if (at(b, 0)) s.noteOn(60, 1);
      if (at(b, 20)) s.noteOff(60);
    });
    expect(synth.isIdle()).toBe(true);
    expect(peak(left, SR * 0.8)).toBe(0);
  });

  it('plays chords polyphonically and respects the sustain pedal', () => {
    const { left } = render({ osc1Wave: 3 }, 1, (s, b) => {
      if (at(b, 0)) {
        s.controlChange(64, 127);
        s.noteOn(57, 1);
        s.noteOn(61, 1);
        s.noteOn(64, 1);
      }
      if (at(b, 40)) {
        s.noteOff(57);
        s.noteOff(61);
        s.noteOff(64);
      }
      if (at(b, 200)) s.controlChange(64, 0);
    });
    for (const hz of [220, 277.18, 329.63]) {
      expect(toneLevel(left, SR, hz, SR * 0.05, SR * 0.1)).toBeGreaterThan(0.8);
      expect(toneLevel(left, SR, hz, SR * 0.3, SR * 0.5)).toBeGreaterThan(0.8); // held by the pedal
    }
    expect(rms(left, SR * 0.8)).toBeLessThan(1e-3); // pedal up
  });

  it('limits polyphony by stealing voices instead of growing', () => {
    const { left, synth } = render({ osc1Wave: 3, polyphony: 4, ampRelease: 0.5 }, 0.5, (s, b) => {
      if (b < 12) s.noteOn(48 + b * 2, 1);
    });
    expect(Number.isFinite(peak(left))).toBe(true);
    expect((synth as unknown as { allocator: { activeCount(): number } }).allocator.activeCount()).toBeLessThanOrEqual(4);
    // The most recent note is among those sounding.
    expect(toneLevel(left, SR, 440 * Math.pow(2, (48 + 22 - 69) / 12), SR * 0.2)).toBeGreaterThan(0.5);
  });

  it('mono legato glides between notes without retriggering', () => {
    const { left } = render({ osc1Wave: 3, voiceMode: 2, glide: 0.2, ampAttack: 0.05 }, 1.2, (s, b) => {
      if (at(b, 0)) s.noteOn(57, 1);
      if (at(b, 100)) s.noteOn(69, 1);
      if (at(b, 250)) s.noteOff(69);
    });
    const t1 = (100 * 128) / SR;
    // Level never dips at the legato transition (no envelope retrigger).
    for (let t = t1 - 0.02; t < t1 + 0.2; t += 0.02) expect(rms(left, SR * t, SR * (t + 0.02))).toBeGreaterThan(0.6);
    // Mid-glide the pitch is between the two notes; afterwards it settles on A4.
    expect(toneLevel(left, SR, 440, SR * (t1 + 0.01), SR * (t1 + 0.04))).toBeLessThan(0.3);
    expect(toneLevel(left, SR, 440, SR * (t1 + 0.3), SR * (t1 + 0.4))).toBeGreaterThan(0.9);
    // Releasing the top note falls back to the held lower note.
    expect(toneLevel(left, SR, 220, SR * 1.05, SR * 1.15)).toBeGreaterThan(0.5);
  });

  it('pitch bend moves by the bend range', () => {
    const { left } = render({ osc1Wave: 3, bendRange: 12 }, 0.6, (s, b) => {
      if (at(b, 0)) {
        s.pitchBend(1);
        s.noteOn(57, 1);
      }
    });
    expect(toneLevel(left, SR, 440, SR * 0.2)).toBeGreaterThan(0.9);
  });

  it('unison with spread is stereo; a single voice is mono', () => {
    const mono = render({}, 0.5, (s, b) => at(b, 0) && s.noteOn(57, 1));
    const wide = render({ unisonVoices: 5, unisonDetune: 0.4, unisonSpread: 1 }, 0.5, (s, b) => at(b, 0) && s.noteOn(57, 1));
    let dMono = 0;
    let dWide = 0;
    for (let i = 4410; i < mono.left.length; i++) {
      dMono += Math.abs(mono.left[i]! - mono.right[i]!);
      dWide += Math.abs(wide.left[i]! - wide.right[i]!);
    }
    expect(dMono).toBe(0);
    expect(dWide).toBeGreaterThan(100);
    // Unison is gain-compensated: it does not get five times louder.
    expect(rms(wide.left, 4410) / rms(mono.left, 4410)).toBeLessThan(1.6);
  });

  it('velocity controls loudness when velocity sensitivity is on', () => {
    const soft = render({ osc1Wave: 3, velAmp: 1 }, 0.3, (s, b) => at(b, 0) && s.noteOn(69, 0.3));
    const loud = render({ osc1Wave: 3, velAmp: 1 }, 0.3, (s, b) => at(b, 0) && s.noteOn(69, 1));
    expect(rms(loud.left, 4410) / rms(soft.left, 4410)).toBeGreaterThan(5);
  });

  it('LFO modulation through the matrix produces vibrato sidebands', () => {
    const { left } = render({ osc1Wave: 3, lfo1Rate: 6, mod1Source: 1, mod1Dest: 1, mod1Amount: 0.05 }, 1, (s, b) => at(b, 0) && s.noteOn(69, 1));
    expect(toneLevel(left, SR, 446, SR * 0.2)).toBeGreaterThan(0.05);
    expect(toneLevel(left, SR, 434, SR * 0.2)).toBeGreaterThan(0.05);
  });

  it('stays finite and bounded at extreme settings', () => {
    const { left, right } = render(
      { osc1Wave: 1, osc2Level: 1, osc3Level: 1, sync: 1, ringMod: 1, fm: 1, unisonVoices: 8, unisonDetune: 1, filter1Type: 2, filter1Cutoff: 20000, filter1Res: 1, filter1Drive: 1, filter2Type: 0, filter2Res: 1, filterRouting: 1, noiseLevel: 1, subLevel: 1, drive: 1, chorusMix: 1, level: 12 },
      0.6,
      (s, b) => b % 8 === 0 && s.noteOn(24 + ((b * 7) % 90), 1),
    );
    for (const x of [left, right]) {
      const p = peak(x);
      expect(Number.isFinite(p)).toBe(true);
      expect(p).toBeLessThan(40);
    }
  });

  it('renders a 16-voice chord many times faster than real time', () => {
    const synth = new AnalogSynth(SR);
    setState(synth, { osc2Level: 0.7, osc2Fine: 7, filter1Type: 2, filter1Cutoff: 1800, filter1Res: 0.3, filter1Env: 0.4, polyphony: 16, ampRelease: 0.5 });
    for (let n = 0; n < 16; n++) synth.noteOn(40 + n * 3, 0.9);
    const l = new Float32Array(128);
    const r = new Float32Array(128);
    const blocks = Math.round((2 * SR) / 128);
    const start = performance.now();
    for (let b = 0; b < blocks; b++) synth.process(l, r, 0, 128, ctx);
    const realtimeFactor = (performance.now() - start) / 2000;
    // 16 two-oscillator voices with a 24 dB filter must use well under a quarter of one core.
    expect(realtimeFactor).toBeLessThan(0.25);
  });
});
