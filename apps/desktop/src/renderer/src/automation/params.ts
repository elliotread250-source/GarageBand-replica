import { processorSpecs, effectInfo } from '@gbr/engine';
import { type Patch, type Track, automationRange } from '@gbr/model';
import { create } from 'zustand';
import { t } from '../i18n';
import { defForPatch } from '../state/patches';
import { pluginName } from '../smart/plugins';

/** Fader position (0..1) <-> dB, as the track header fader: 0.8 is 0 dB, the top +6 dB, the bottom silence. */
export function faderToDb(position: number): number {
  if (position <= 0.001) return -96;
  return Math.max(-96, Math.min(6, 60 * Math.log10(position / 0.8)));
}
export function dbToFader(db: number): number {
  if (db <= -95.9) return 0;
  return Math.min(1, 0.8 * Math.pow(10, db / 60));
}

export interface AutomationChoice {
  id: string;
  label: string;
  group: string;
}

/** Which parameter each track shows in automation view, the selected points, and touch-write. */
export const useAutomation = create<{
  params: Record<string, string>;
  selection: { owner: string; param: string; ticks: number[] } | null;
  clipboard: { tick: number; value: number; curve: number }[];
  write: boolean;
  /** Mix > Move Automation with Regions. */
  moveWithRegions: boolean;
}>(() => ({ params: {}, selection: null, clipboard: [], write: false, moveWithRegions: true }));

export const shownParam = (owner: string): string => useAutomation.getState().params[owner] ?? 'volume';

/** Everything on a track that can be automated (spec 18.1): volume, pan, sends, Smart Controls and every plug-in parameter. */
export function automationChoices(track: Pick<Track, 'patch' | 'type'>): AutomationChoice[] {
  const out: AutomationChoice[] = [
    { id: 'volume', label: t('automation.volume'), group: t('automation.track') },
    { id: 'pan', label: t('automation.pan'), group: t('automation.track') },
    { id: 'echo', label: t('automation.echo'), group: t('automation.track') },
    { id: 'reverb', label: t('automation.reverb'), group: t('automation.track') },
  ];
  const patch: Patch = track.patch;
  const def = defForPatch(patch, track.type);
  for (const c of def.layout.controls) out.push({ id: `smart:${c.id}`, label: c.label, group: t('automation.smart') });
  if (patch.instrument) {
    const name = pluginName(patch.instrument.typeId, 'instrument');
    for (const p of processorSpecs(patch.instrument.typeId)) {
      if (p.automatable === false || p.curve === 'enum' || p.curve === 'bool') continue;
      out.push({ id: `inst:${p.id}`, label: p.name, group: name });
    }
  }
  patch.effects.forEach((fx, i) => {
    const name = `${i + 1}. ${effectInfo(fx.typeId)?.name ?? fx.typeId}`;
    for (const p of processorSpecs(fx.typeId)) {
      if (p.automatable === false || p.curve === 'enum' || p.curve === 'bool') continue;
      out.push({ id: `fx:${i}:${p.id}`, label: p.name, group: name });
    }
  });
  return out;
}

/** The value range of a parameter, in the units its points store. */
export function paramRange(param: string, patch: Patch | null): { min: number; max: number; def: number; log: boolean } {
  if (param.startsWith('inst:') || param.startsWith('fx:')) {
    let typeId: string | undefined;
    let id = '';
    if (param.startsWith('inst:')) {
      typeId = patch?.instrument?.typeId;
      id = param.slice(5);
    } else {
      const [, slot, pid] = param.split(':');
      typeId = patch?.effects[Number(slot)]?.typeId;
      id = pid ?? '';
    }
    const spec = typeId ? processorSpecs(typeId).find((p) => p.id === id) : undefined;
    if (spec) return { min: spec.min, max: spec.max, def: spec.default, log: spec.curve === 'exp' && spec.min > 0 };
    return { min: 0, max: 1, def: 0, log: false };
  }
  return { ...automationRange(param), log: false };
}

/** Where a value sits on the lane, 0 (bottom) to 1 (top). Volume follows the fader; exponential parameters a log scale. */
export function toLane(param: string, value: number, patch: Patch | null): number {
  if (param === 'volume') return dbToFader(value);
  const r = paramRange(param, patch);
  if (r.log) return Math.log(Math.max(r.min, value) / r.min) / Math.log(r.max / r.min);
  return (value - r.min) / (r.max - r.min || 1);
}
export function fromLane(param: string, y: number, patch: Patch | null): number {
  const n = Math.max(0, Math.min(1, y));
  if (param === 'volume') return Math.round(faderToDb(n) * 10) / 10;
  const r = paramRange(param, patch);
  if (r.log) return r.min * Math.pow(r.max / r.min, n);
  const v = r.min + (r.max - r.min) * n;
  return param === 'pan' ? Math.round(v) : v;
}

/** The value a parameter has without automation (the track's fader, pan, sends, knobs and plug-in settings). */
export function staticValue(param: string, track: Pick<Track, 'patch' | 'type' | 'volumeDb' | 'pan' | 'echoSend' | 'reverbSend'>): number {
  if (param === 'volume') return track.volumeDb;
  if (param === 'pan') return track.pan;
  if (param === 'echo') return track.echoSend;
  if (param === 'reverb') return track.reverbSend;
  if (param.startsWith('smart:')) return track.patch.smart[param.slice(6)] ?? 0.5;
  if (param.startsWith('inst:')) return track.patch.instrument?.state[param.slice(5)] ?? paramRange(param, track.patch).def;
  const [, slot, id] = param.split(':');
  return track.patch.effects[Number(slot)]?.state[id ?? ''] ?? paramRange(param, track.patch).def;
}

/** A readable value for tooltips and the lane label. */
export function formatValue(param: string, value: number): string {
  if (param === 'volume') return value <= -95.9 ? '−∞ dB' : `${value.toFixed(1)} dB`;
  if (param === 'pan') return value === 0 ? 'C' : value < 0 ? `L${-value}` : `R${value}`;
  if (param === 'echo' || param === 'reverb' || param.startsWith('smart:')) return `${Math.round(value * 100)}%`;
  return Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(2);
}
