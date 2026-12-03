/**
 * SoundFont 2 parser. Resolves presets down to flat "regions" (one per preset
 * zone x instrument zone) with all generators merged, so the audio thread
 * only has to match key and velocity. Sample data stays as 16-bit integers.
 */

/** SF2 generator numbers used by the sampler. */
export const GEN = {
  startAddrsOffset: 0, endAddrsOffset: 1, startloopAddrsOffset: 2, endloopAddrsOffset: 3, startAddrsCoarseOffset: 4,
  modLfoToPitch: 5, vibLfoToPitch: 6, modEnvToPitch: 7, initialFilterFc: 8, initialFilterQ: 9, modLfoToFilterFc: 10,
  modEnvToFilterFc: 11, endAddrsCoarseOffset: 12, modLfoToVolume: 13, chorusEffectsSend: 15, reverbEffectsSend: 16,
  pan: 17, delayModLFO: 21, freqModLFO: 22, delayVibLFO: 23, freqVibLFO: 24, delayModEnv: 25, attackModEnv: 26,
  holdModEnv: 27, decayModEnv: 28, sustainModEnv: 29, releaseModEnv: 30, keynumToModEnvHold: 31, keynumToModEnvDecay: 32,
  delayVolEnv: 33, attackVolEnv: 34, holdVolEnv: 35, decayVolEnv: 36, sustainVolEnv: 37, releaseVolEnv: 38,
  keynumToVolEnvHold: 39, keynumToVolEnvDecay: 40, instrument: 41, keyRange: 43, velRange: 44, startloopAddrsCoarseOffset: 45,
  keynum: 46, velocity: 47, initialAttenuation: 48, endloopAddrsCoarseOffset: 50, coarseTune: 51, fineTune: 52, sampleID: 53,
  sampleModes: 54, scaleTuning: 56, exclusiveClass: 57, overridingRootKey: 58,
} as const;

export const GEN_COUNT = 61;

/** SF2 defaults (spec 8.1.3). Timecents -12000 = ~1 ms; filter 13500 cents = off. */
function defaultGenerators(): Int16Array {
  const g = new Int16Array(GEN_COUNT);
  g[GEN.initialFilterFc] = 13500;
  g[GEN.delayModLFO] = -12000;
  g[GEN.delayVibLFO] = -12000;
  g[GEN.delayModEnv] = -12000;
  g[GEN.attackModEnv] = -12000;
  g[GEN.holdModEnv] = -12000;
  g[GEN.decayModEnv] = -12000;
  g[GEN.releaseModEnv] = -12000;
  g[GEN.delayVolEnv] = -12000;
  g[GEN.attackVolEnv] = -12000;
  g[GEN.holdVolEnv] = -12000;
  g[GEN.decayVolEnv] = -12000;
  g[GEN.releaseVolEnv] = -12000;
  g[GEN.keynum] = -1;
  g[GEN.velocity] = -1;
  g[GEN.scaleTuning] = 100;
  g[GEN.overridingRootKey] = -1;
  return g;
}

/** Generators that a preset zone may not add to (they are ranges or ids, or instrument-only). */
const PRESET_EXCLUDED = new Set<number>([
  GEN.startAddrsOffset, GEN.endAddrsOffset, GEN.startloopAddrsOffset, GEN.endloopAddrsOffset, GEN.startAddrsCoarseOffset,
  GEN.endAddrsCoarseOffset, GEN.startloopAddrsCoarseOffset, GEN.keynum, GEN.velocity, GEN.endloopAddrsCoarseOffset,
  GEN.sampleModes, GEN.exclusiveClass, GEN.overridingRootKey, GEN.instrument, GEN.sampleID, GEN.keyRange, GEN.velRange,
]);

export interface SampleHeader {
  name: string;
  start: number;
  end: number;
  loopStart: number;
  loopEnd: number;
  sampleRate: number;
  originalPitch: number;
  pitchCorrection: number;
  sampleType: number;
}

/** One playable zone: key/velocity range, a sample, and every generator resolved. */
export interface SfRegion {
  keyLo: number;
  keyHi: number;
  velLo: number;
  velHi: number;
  sample: number;
  /** Resolved generators indexed by GEN number. */
  gens: number[];
}

export interface SfPreset {
  name: string;
  bank: number;
  program: number;
  regions: SfRegion[];
}

export interface SoundFontMeta {
  name: string;
  presets: SfPreset[];
  samples: SampleHeader[];
}

export interface ParsedSoundFont {
  meta: SoundFontMeta;
  /** 16-bit sample data for the whole file (the smpl chunk). */
  data: Int16Array;
}

export class SoundFontError extends Error {}

function text(view: DataView, offset: number, length: number): string {
  let s = '';
  for (let i = 0; i < length; i++) {
    const c = view.getUint8(offset + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s.trim();
}

interface Chunk {
  id: string;
  offset: number;
  size: number;
}

function chunks(view: DataView, start: number, end: number): Chunk[] {
  const out: Chunk[] = [];
  let o = start;
  while (o + 8 <= end) {
    const id = text(view, o, 4).padEnd(4, ' ');
    const size = view.getUint32(o + 4, true);
    out.push({ id, offset: o + 8, size });
    o += 8 + size + (size & 1);
  }
  return out;
}

export function parseSf2(input: ArrayBuffer | Uint8Array): ParsedSoundFont {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 12 || text(view, 0, 4) !== 'RIFF' || text(view, 8, 4) !== 'sfbk') throw new SoundFontError('Not a SoundFont 2 file');
  const top = chunks(view, 12, Math.min(bytes.byteLength, 8 + view.getUint32(4, true)));
  const list = (type: string) => {
    const c = top.find((ch) => ch.id === 'LIST' && text(view, ch.offset, 4) === type);
    return c ? chunks(view, c.offset + 4, c.offset + c.size) : [];
  };
  const info = list('INFO');
  const sdta = list('sdta');
  const pdta = list('pdta');
  const nameChunk = info.find((c) => c.id === 'INAM');
  const smpl = sdta.find((c) => c.id === 'smpl');
  if (!smpl) throw new SoundFontError('SoundFont has no sample data');
  const get = (id: string) => {
    const c = pdta.find((ch) => ch.id === id);
    if (!c) throw new SoundFontError(`SoundFont is missing the ${id} chunk`);
    return c;
  };

  // Sample data: view in place when aligned, otherwise copy.
  const absolute = bytes.byteOffset + smpl.offset;
  const count = Math.floor(smpl.size / 2);
  const data = absolute % 2 === 0 ? new Int16Array(bytes.buffer, absolute, count) : new Int16Array(bytes.slice(smpl.offset, smpl.offset + count * 2).buffer);

  const shdr = get('shdr');
  const samples: SampleHeader[] = [];
  for (let o = shdr.offset; o + 46 <= shdr.offset + shdr.size - 46; o += 46) {
    samples.push({
      name: text(view, o, 20),
      start: view.getUint32(o + 20, true),
      end: view.getUint32(o + 24, true),
      loopStart: view.getUint32(o + 28, true),
      loopEnd: view.getUint32(o + 32, true),
      sampleRate: view.getUint32(o + 36, true) || 44100,
      originalPitch: view.getUint8(o + 40),
      pitchCorrection: view.getInt8(o + 41),
      sampleType: view.getUint16(o + 44, true),
    });
  }

  /** Reads a zone list (bag + gen chunks) into per-zone generator maps. */
  const readZones = (bagId: string, genId: string, firstBag: number, lastBag: number) => {
    const bag = get(bagId);
    const gen = get(genId);
    const zones: Map<number, number>[] = [];
    for (let b = firstBag; b < lastBag; b++) {
      const g0 = view.getUint16(bag.offset + b * 4, true);
      const g1 = view.getUint16(bag.offset + (b + 1) * 4, true);
      const zone = new Map<number, number>();
      for (let g = g0; g < g1; g++) {
        const o = gen.offset + g * 4;
        const oper = view.getUint16(o, true);
        // Ranges are two bytes (lo, hi); everything else is a signed 16-bit amount.
        if (oper === GEN.keyRange || oper === GEN.velRange) zone.set(oper, view.getUint8(o + 2) | (view.getUint8(o + 3) << 8));
        else zone.set(oper, view.getInt16(o + 2, true));
      }
      zones.push(zone);
    }
    return zones;
  };

  const instChunk = get('inst');
  const instCount = instChunk.size / 22 - 1;
  const instruments: { name: string; global: Map<number, number> | null; zones: Map<number, number>[] }[] = [];
  for (let i = 0; i < instCount; i++) {
    const o = instChunk.offset + i * 22;
    const zones = readZones('ibag', 'igen', view.getUint16(o + 20, true), view.getUint16(o + 42, true));
    // A first zone without a sample is the instrument's global zone.
    const global = zones[0] && !zones[0].has(GEN.sampleID) ? zones.shift()! : null;
    instruments.push({ name: text(view, o, 20), global, zones: zones.filter((z) => z.has(GEN.sampleID)) });
  }

  const phdr = get('phdr');
  const presetCount = phdr.size / 38 - 1;
  const presets: SfPreset[] = [];
  const range = (v: number | undefined, lo = 0, hi = 127): [number, number] => (v === undefined ? [lo, hi] : [v & 0xff, (v >> 8) & 0xff]);
  for (let p = 0; p < presetCount; p++) {
    const o = phdr.offset + p * 38;
    const zones = readZones('pbag', 'pgen', view.getUint16(o + 24, true), view.getUint16(o + 38 + 24, true));
    const global = zones[0] && !zones[0].has(GEN.instrument) ? zones.shift()! : null;
    const regions: SfRegion[] = [];
    for (const pz of zones) {
      const instIndex = pz.get(GEN.instrument);
      const inst = instIndex === undefined ? undefined : instruments[instIndex];
      if (!inst) continue;
      const [pkLo, pkHi] = range(pz.get(GEN.keyRange) ?? global?.get(GEN.keyRange));
      const [pvLo, pvHi] = range(pz.get(GEN.velRange) ?? global?.get(GEN.velRange));
      for (const iz of inst.zones) {
        const [ikLo, ikHi] = range(iz.get(GEN.keyRange) ?? inst.global?.get(GEN.keyRange));
        const [ivLo, ivHi] = range(iz.get(GEN.velRange) ?? inst.global?.get(GEN.velRange));
        const keyLo = Math.max(pkLo, ikLo);
        const keyHi = Math.min(pkHi, ikHi);
        const velLo = Math.max(pvLo, ivLo);
        const velHi = Math.min(pvHi, ivHi);
        if (keyLo > keyHi || velLo > velHi) continue;
        // Instrument generators are absolute (zone overrides global); preset generators add on top.
        const gens = defaultGenerators();
        for (const src of [inst.global, iz]) if (src) for (const [k, v] of src) if (k < GEN_COUNT) gens[k] = v;
        for (const src of [global, pz]) {
          if (!src) continue;
          for (const [k, v] of src) if (k < GEN_COUNT && !PRESET_EXCLUDED.has(k) && !(src === global && pz.has(k))) gens[k] = gens[k]! + v;
        }
        const sample = iz.get(GEN.sampleID)!;
        if (!samples[sample]) continue;
        regions.push({ keyLo, keyHi, velLo, velHi, sample, gens: Array.from(gens) });
      }
    }
    presets.push({ name: text(view, o, 20), program: view.getUint16(o + 20, true), bank: view.getUint16(o + 22, true), regions });
  }
  return { meta: { name: nameChunk ? text(view, nameChunk.offset, nameChunk.size) : 'SoundFont', presets, samples }, data };
}
