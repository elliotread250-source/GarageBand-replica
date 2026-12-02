import type { SfPreset, SfRegion, SoundFontMeta } from './sf2';

/** A SoundFont loaded into this engine instance (one per AudioWorklet realm, process or test). */
export interface LoadedSoundFont {
  meta: SoundFontMeta;
  /** Sample data, normalised lookups use data[i] / 32768. */
  data: Int16Array;
  byProgram: Map<number, SfPreset>;
}

const fonts = new Map<string, LoadedSoundFont>();
const listeners = new Set<() => void>();

export function registerSoundFont(id: string, meta: SoundFontMeta, data: Int16Array): void {
  const byProgram = new Map<number, SfPreset>();
  for (const p of meta.presets) byProgram.set(p.bank * 128 + p.program, p);
  fonts.set(id, { meta, data, byProgram });
  for (const l of listeners) l();
}

export function unregisterSoundFont(id: string): void {
  fonts.delete(id);
}

export function getSoundFont(id: string): LoadedSoundFont | undefined {
  return fonts.get(id);
}

export function hasSoundFont(id: string): boolean {
  return fonts.has(id);
}

/** Finds the preset, falling back to bank 0 and then to drum bank 128 rules of General MIDI. */
export function findPreset(font: LoadedSoundFont, bank: number, program: number): SfPreset | undefined {
  return font.byProgram.get(bank * 128 + program) ?? font.byProgram.get(program) ?? (bank === 128 ? font.byProgram.get(128 * 128) : undefined);
}

/** Every region of the preset that sounds for this key and velocity (stereo pairs and layers give several). */
export function matchRegions(preset: SfPreset, key: number, velocity: number, out: SfRegion[]): number {
  let n = 0;
  for (const r of preset.regions) {
    if (key < r.keyLo || key > r.keyHi || velocity < r.velLo || velocity > r.velHi) continue;
    if (n < out.length) out[n] = r;
    else out.push(r);
    n++;
  }
  return n;
}
