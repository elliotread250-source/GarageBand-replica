import type { Effect, ParamValues } from '../types';
import { Compressor, DeEsser, Enveloper, Limiter, Multipressor, NoiseGate } from './dynamics';
import { DelayDesigner, SampleDelay, StereoDelay, TapeDelay } from './delays';
import { Bitcrusher, ClipDistortion, Distortion, Distortion2, Overdrive, PhaseDistortion } from './distortion';
import { Echo } from './echo';
import { ChannelEq, GraphicEq, SingleBandEq } from './eq';
import { AutoFilter, FuzzWah, SpectralGate } from './filters';
import { DirectionMixer, StereoSpread } from './imaging';
import { Chorus, Ensemble, Flanger, Microphaser, ModulationDelay, Phaser, Ringshifter, RotorCabinet, ScannerVibrato, Spreader, Tremolo } from './modulation';
import { PitchCorrectionFx, PitchShifter, VocalTransformer } from './pitch-fx';
import { Reverb } from './reverb';
import { EnvelopeReverb, PlateReverb } from './reverbs';
import { SpaceDesigner } from './convolution';
import { Exciter, SubBass } from './special';
import { CorrelationMeter, Gain, LevelMeter, TestOscillator } from './utility';
import { EFFECT_PRESETS } from './presets';
import { AmpDesigner, BassAmpDesigner } from './amp';
import { AMP_PRESETS, BASS_AMP_PRESETS } from './amp-presets';
import { PEDALBOARD_PRESETS, pedalboardInfo } from './pedalboard';

EFFECT_PRESETS['amp-designer'] = AMP_PRESETS;
EFFECT_PRESETS.pedalboard = PEDALBOARD_PRESETS;
EFFECT_PRESETS['bass-amp-designer'] = BASS_AMP_PRESETS;

export const EFFECT_CATEGORIES = ['Amps and Pedals', 'Delay', 'Distortion', 'Dynamics', 'EQ', 'Filter', 'Imaging', 'Modulation', 'Pitch', 'Reverb', 'Specialized', 'Utility'] as const;
export type EffectCategory = (typeof EFFECT_CATEGORIES)[number];

export interface EffectPreset {
  name: string;
  values: ParamValues;
}

export interface EffectInfo {
  typeId: string;
  name: string;
  category: EffectCategory;
  create: (sampleRate: number) => Effect;
  /** Makes sound on its own (no silence-in, silence-out rule). */
  generator?: boolean;
}

const e = (typeId: string, name: string, category: EffectCategory, create: (sr: number) => Effect, generator = false): EffectInfo => ({ typeId, name, category, create, generator });

/** Every built-in effect (spec 16.2). Amp Designer, Bass Amp Designer and Pedalboard are registered with the amps. */
export const EFFECT_CATALOG: EffectInfo[] = [
  e('amp-designer', 'Amp Designer', 'Amps and Pedals', (sr) => new AmpDesigner(sr)),
  e('bass-amp-designer', 'Bass Amp Designer', 'Amps and Pedals', (sr) => new BassAmpDesigner(sr)),
  e('echo', 'Echo', 'Delay', (sr) => new Echo(sr)),
  e('stereo-delay', 'Stereo Delay', 'Delay', (sr) => new StereoDelay(sr)),
  e('tape-delay', 'Tape Delay', 'Delay', (sr) => new TapeDelay(sr)),
  e('delay-designer', 'Delay Designer', 'Delay', (sr) => new DelayDesigner(sr)),
  e('sample-delay', 'Sample Delay', 'Delay', () => new SampleDelay()),
  e('overdrive', 'Overdrive', 'Distortion', (sr) => new Overdrive(sr)),
  e('distortion', 'Distortion', 'Distortion', (sr) => new Distortion(sr)),
  e('distortion-2', 'Distortion II', 'Distortion', (sr) => new Distortion2(sr)),
  e('clip-distortion', 'Clip Distortion', 'Distortion', (sr) => new ClipDistortion(sr)),
  e('phase-distortion', 'Phase Distortion', 'Distortion', (sr) => new PhaseDistortion(sr)),
  e('bitcrusher', 'Bitcrusher', 'Distortion', () => new Bitcrusher()),
  e('compressor', 'Compressor', 'Dynamics', (sr) => new Compressor(sr)),
  e('limiter', 'Limiter', 'Dynamics', (sr) => new Limiter(sr)),
  e('noise-gate', 'Noise Gate', 'Dynamics', (sr) => new NoiseGate(sr)),
  e('de-esser', 'DeEsser', 'Dynamics', (sr) => new DeEsser(sr)),
  e('enveloper', 'Enveloper', 'Dynamics', (sr) => new Enveloper(sr)),
  e('multipressor', 'Multipressor', 'Dynamics', (sr) => new Multipressor(sr)),
  e('channel-eq', 'Channel EQ', 'EQ', (sr) => new ChannelEq(sr)),
  e('single-eq', 'Single Band EQ', 'EQ', (sr) => new SingleBandEq(sr)),
  e('graphic-eq', 'Graphic EQ', 'EQ', (sr) => new GraphicEq(sr)),
  e('auto-filter', 'AutoFilter', 'Filter', (sr) => new AutoFilter(sr)),
  e('fuzz-wah', 'Fuzz-Wah', 'Filter', (sr) => new FuzzWah(sr)),
  e('spectral-gate', 'Spectral Gate', 'Filter', (sr) => new SpectralGate(sr)),
  e('stereo-spread', 'Stereo Spread', 'Imaging', (sr) => new StereoSpread(sr)),
  e('direction-mixer', 'Direction Mixer', 'Imaging', () => new DirectionMixer()),
  e('chorus', 'Chorus', 'Modulation', (sr) => new Chorus(sr)),
  e('ensemble', 'Ensemble', 'Modulation', (sr) => new Ensemble(sr)),
  e('flanger', 'Flanger', 'Modulation', (sr) => new Flanger(sr)),
  e('phaser', 'Phaser', 'Modulation', (sr) => new Phaser(sr)),
  e('microphaser', 'Microphaser', 'Modulation', (sr) => new Microphaser(sr)),
  e('mod-delay', 'Modulation Delay', 'Modulation', (sr) => new ModulationDelay(sr)),
  e('tremolo', 'Tremolo', 'Modulation', (sr) => new Tremolo(sr)),
  e('rotor', 'Rotor Cabinet', 'Modulation', (sr) => new RotorCabinet(sr)),
  e('scanner-vibrato', 'Scanner Vibrato', 'Modulation', (sr) => new ScannerVibrato(sr)),
  e('ringshifter', 'Ringshifter', 'Modulation', (sr) => new Ringshifter(sr)),
  e('spreader', 'Spreader', 'Modulation', (sr) => new Spreader(sr)),
  e('pitch-correction', 'Pitch Correction', 'Pitch', (sr) => new PitchCorrectionFx(sr)),
  e('pitch-shifter', 'Pitch Shifter', 'Pitch', (sr) => new PitchShifter(sr)),
  e('vocal-transformer', 'Vocal Transformer', 'Pitch', (sr) => new VocalTransformer(sr)),
  e('reverb', 'Room Reverb', 'Reverb', (sr) => new Reverb(sr)),
  e('plate-reverb', 'Plate/Hall Reverb', 'Reverb', (sr) => new PlateReverb(sr)),
  e('envelope-reverb', 'Envelope Reverb', 'Reverb', (sr) => new EnvelopeReverb(sr)),
  e('space-designer', 'Space Designer', 'Reverb', (sr) => new SpaceDesigner(sr)),
  e('exciter', 'Exciter', 'Specialized', (sr) => new Exciter(sr)),
  e('sub-bass', 'SubBass', 'Specialized', (sr) => new SubBass(sr)),
  e('gain', 'Gain', 'Utility', () => new Gain()),
  e('test-oscillator', 'Test Oscillator', 'Utility', (sr) => new TestOscillator(sr), true),
  e('level-meter', 'Level Meter', 'Utility', () => new LevelMeter()),
  e('correlation-meter', 'Correlation Meter', 'Utility', () => new CorrelationMeter()),
];

// The Pedalboard builds its pedals from the other effects.
const byType = (typeId: string, sr: number): Effect | null => EFFECT_CATALOG.find((x) => x.typeId === typeId)?.create(sr) ?? null;
EFFECT_CATALOG.splice(2, 0, pedalboardInfo(byType));

export function effectInfo(typeId: string): EffectInfo | undefined {
  return EFFECT_CATALOG.find((x) => x.typeId === typeId) ?? extraInfo.get(typeId);
}

const extraInfo = new Map<string, EffectInfo>();
/** Effects defined elsewhere (amps, pedalboard) join the catalogue here. */
export function addToCatalog(info: EffectInfo): void {
  extraInfo.set(info.typeId, info);
}

export function allEffectInfo(): EffectInfo[] {
  return [...EFFECT_CATALOG, ...extraInfo.values()];
}

/** Factory presets of an effect (the default settings always come first). */
export function effectPresets(typeId: string): EffectPreset[] {
  return [{ name: 'Default', values: {} }, ...(EFFECT_PRESETS[typeId] ?? [])];
}
