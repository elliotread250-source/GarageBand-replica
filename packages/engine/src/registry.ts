import { Arpeggiator } from './arp';
import { allEffectInfo } from './effects/catalog';
import { AnalogSynth } from './instruments/analog/analog-synth';
import { Sampler } from './instruments/sampler/sampler';
import { FmSynth } from './instruments/fm/fm-synth';
import { EPiano } from './instruments/epiano/epiano';
import { Organ } from './instruments/organ/organ';
import { Clav, PluckedString } from './instruments/string/pluck';
import { DrumMachine } from './instruments/drums/drum-machine';
import { DrumKit } from './instruments/drums/drum-kit';
import { WavetableSynth } from './instruments/wavetable/wavetable-synth';
import { VocalSynth } from './instruments/vocal/vocal-synth';
import { TapeKeys } from './instruments/tape/tape-keys';
import { StudioHorns, StudioStrings } from './instruments/studio/studio';
import type { Effect, Instrument, ParamSpec } from './types';

type InstrumentFactory = (sampleRate: number) => Instrument;
type EffectFactory = (sampleRate: number) => Effect;

const instruments = new Map<string, InstrumentFactory>([
  ['analog', (sr) => new AnalogSynth(sr)],
  ['sampler', (sr) => new Sampler(sr)],
  ['fm', (sr) => new FmSynth(sr)],
  ['epiano', (sr) => new EPiano(sr)],
  ['organ', (sr) => new Organ(sr)],
  ['pluck', (sr) => new PluckedString(sr)],
  ['clav', (sr) => new Clav(sr)],
  ['drum-machine', (sr) => new DrumMachine(sr)],
  ['drumkit', (sr) => new DrumKit(sr)],
  ['wavetable', (sr) => new WavetableSynth(sr)],
  ['vocal', (sr) => new VocalSynth(sr)],
  ['tapekeys', (sr) => new TapeKeys(sr)],
  ['studio-strings', (sr) => new StudioStrings(sr)],
  ['studio-horns', (sr) => new StudioHorns(sr)],
]);
const effects = new Map<string, EffectFactory>();
for (const info of allEffectInfo()) effects.set(info.typeId, info.create);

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
  const make = effects.get(typeId) ?? allEffectInfo().find((x) => x.typeId === typeId)?.create;
  return make?.(sampleRate) ?? null;
}

export function instrumentTypes(): string[] {
  return [...instruments.keys()];
}

export function effectTypes(): string[] {
  return [...effects.keys()];
}

const specCache = new Map<string, readonly ParamSpec[]>();

/** Parameter list of an instrument or effect type, for editors and automation menus (cached). */
export function processorSpecs(typeId: string): readonly ParamSpec[] {
  const cached = specCache.get(typeId);
  if (cached) return cached;
  const proc = typeId === 'arpeggiator' ? new Arpeggiator() : (createInstrument(typeId, 44100) ?? createEffect(typeId, 44100));
  const specs = proc?.params ?? [];
  specCache.set(typeId, specs);
  return specs;
}
