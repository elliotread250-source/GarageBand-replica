import { Echo } from './effects/echo';
import { Reverb } from './effects/reverb';
import { AnalogSynth } from './instruments/analog/analog-synth';
import { Sampler } from './instruments/sampler/sampler';
import type { Effect, Instrument } from './types';

type InstrumentFactory = (sampleRate: number) => Instrument;
type EffectFactory = (sampleRate: number) => Effect;

const instruments = new Map<string, InstrumentFactory>([
  ['analog', (sr) => new AnalogSynth(sr)],
  ['sampler', (sr) => new Sampler(sr)],
]);
const effects = new Map<string, EffectFactory>([
  ['echo', (sr) => new Echo(sr)],
  ['reverb', (sr) => new Reverb(sr)],
]);

export function registerInstrument(typeId: string, factory: InstrumentFactory): void {
  instruments.set(typeId, factory);
}

export function registerEffect(typeId: string, factory: EffectFactory): void {
  effects.set(typeId, factory);
}

export function createInstrument(typeId: string, sampleRate: number): Instrument | null {
  return instruments.get(typeId)?.(sampleRate) ?? null;
}

export function createEffect(typeId: string, sampleRate: number): Effect | null {
  return effects.get(typeId)?.(sampleRate) ?? null;
}

export function instrumentTypes(): string[] {
  return [...instruments.keys()];
}

export function effectTypes(): string[] {
  return [...effects.keys()];
}
