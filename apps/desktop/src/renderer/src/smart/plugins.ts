import { ARP_PARAMS, EFFECT_CATEGORIES, allEffectInfo, effectInfo, effectPresets } from '@gbr/engine';
import { type Patch, type Processor, findTrack, setTrack } from '@gbr/model';
import type { MenuEntry } from '../components/Menu';
import { create } from 'zustand';
import { t } from '../i18n';
import { edit, useProject } from '../state/project';
import { MASTER_ID } from '../state/patches';

export const MAX_EFFECT_SLOTS = 15;

export function pluginName(typeId: string, kind: 'instrument' | 'effect'): string {
  if (kind === 'effect') return effectInfo(typeId)?.name ?? typeId;
  const key = `smart.instrumentNames.${typeId}`;
  const name = t(key);
  return name === key ? typeId : name;
}

/** The plug-in menu: one submenu per category (spec 16.1). */
export function pluginMenu(pick: (typeId: string) => void): MenuEntry[] {
  const infos = allEffectInfo();
  return EFFECT_CATEGORIES.map((category) => ({
    kind: 'submenu' as const,
    label: category,
    items: infos.filter((x) => x.category === category).map((x) => ({ kind: 'action' as const, label: x.name, run: () => pick(x.typeId) })),
  })).filter((m) => m.items.length > 0);
}

/** Replaces a slot's settings with a preset (one undo step). */
export function applyPreset(trackId: string, index: number, values: Record<string, number>, name: string): void {
  withPatch(trackId, t('undo.loadPreset', { name }), (p) => {
    const fx = p.effects[index];
    if (fx) fx.state = { ...values };
  });
}

/** Replaces a slot's whole settings (one undo step, or one per gesture with `coalesce`). */
export function setEffectState(trackId: string, index: number, values: Record<string, number>, label: string, coalesce?: string): void {
  withPatch(trackId, label, (p) => {
    const fx = p.effects[index];
    if (fx) fx.state = { ...values };
  }, coalesce);
}

/** Factory presets plus the user's own for an effect type. */
export async function presetsFor(typeId: string): Promise<{ factory: { name: string; values: Record<string, number> }[]; user: { name: string; values: Record<string, number> }[] }> {
  const factory = effectPresets(typeId);
  const user = (await window.gbr.presets.list(typeId)).flatMap((json) => {
    try {
      const v = JSON.parse(json) as { name: string; values: Record<string, number> };
      return typeof v.name === 'string' && v.values && typeof v.values === 'object' ? [v] : [];
    } catch {
      return [];
    }
  });
  return { factory, user };
}

/** Which plug-in editor window is open. target: 'instrument' or an effect slot index. */
export const usePluginEditor = create<{ trackId: string | null; target: 'instrument' | number | 'echo' | 'reverb' | 'arp' | null }>(() => ({ trackId: null, target: null }));

function withPatch(trackId: string, label: string, fn: (patch: Patch) => void, coalesce?: string): void {
  const doc = useProject.getState().doc;
  const source = trackId === MASTER_ID ? doc.master.patch : findTrack(doc, trackId)?.patch;
  if (!source) return;
  const patch = clonePatch(source);
  fn(patch);
  edit(label, (d) => {
    if (trackId === MASTER_ID) d.master.patch = patch;
    else setTrack(d, trackId, { patch });
  }, { coalesce });
}

/** Master Echo or Master Reverb settings (the shared send effects). */
export function setMasterSendParam(which: 'echo' | 'reverb', param: string, value: number, label: string): void {
  edit(t('undo.pluginParameter', { name: label }), (d) => {
    d.master[which].state[param] = value;
  }, { coalesce: `master:${which}:${param}` });
}

export function setMasterSendPreset(which: 'echo' | 'reverb', values: Record<string, number>, name: string): void {
  edit(t('undo.loadPreset', { name }), (d) => {
    d.master[which].state = { ...values, mix: 1 };
  });
}

function clonePatch(p: Patch): Patch {
  return {
    ...p,
    instrument: p.instrument ? { ...p.instrument, state: { ...p.instrument.state } } : null,
    fallback: p.fallback ? { ...p.fallback, state: { ...p.fallback.state } } : (p.fallback ?? null),
    effects: p.effects.map((e) => ({ ...e, state: { ...e.state } })),
    smart: { ...p.smart },
    arp: p.arp ? { ...p.arp, state: { ...p.arp.state } } : (p.arp ?? null),
    layer: p.layer ? { ...p.layer, state: { ...p.layer.state } } : (p.layer ?? null),
  };
}

export function addEffect(trackId: string, typeId: string): void {
  withPatch(trackId, t('undo.addPlugin'), (p) => {
    if (p.effects.length < MAX_EFFECT_SLOTS) p.effects.push({ typeId, state: typeId === 'reverb' ? { mix: 0.3 } : typeId === 'echo' ? { mix: 0.25 } : {} });
  });
}

export function removeEffect(trackId: string, index: number): void {
  withPatch(trackId, t('undo.removePlugin'), (p) => {
    p.effects.splice(index, 1);
  });
  const open = usePluginEditor.getState();
  if (open.trackId === trackId && typeof open.target === 'number') usePluginEditor.setState({ trackId: null, target: null });
}

export function toggleBypass(trackId: string, index: number): void {
  withPatch(trackId, t('undo.bypassPlugin'), (p) => {
    const fx = p.effects[index];
    if (fx) fx.bypass = !fx.bypass;
  });
}

export function moveEffect(trackId: string, index: number, dir: -1 | 1): void {
  withPatch(trackId, t('undo.movePlugin'), (p) => {
    const j = index + dir;
    if (j < 0 || j >= p.effects.length) return;
    const [fx] = p.effects.splice(index, 1);
    p.effects.splice(j, 0, fx as Processor);
  });
}

/** Sets one parameter of the instrument or an effect. One undo step per gesture. */
export function setPluginParam(trackId: string, target: 'instrument' | number | 'arp', param: string, value: number, label: string): void {
  withPatch(
    trackId,
    t('undo.pluginParameter', { name: label }),
    (p) => {
      const proc = target === 'instrument' ? p.instrument : target === 'arp' ? p.arp : p.effects[target];
      if (!proc) return;
      proc.state[param] = value;
      if (target === 'instrument' && p.fallback && p.fallback.typeId === proc.typeId) p.fallback.state[param] = value;
    },
    `param:${trackId}:${String(target)}:${param}`,
  );
}

export function setSend(trackId: string, which: 'echoSend' | 'reverbSend', value: number): void {
  edit(t('undo.send'), (d) => setTrack(d, trackId, { [which]: Math.max(0, Math.min(1, value)) }), { coalesce: `send:${trackId}:${which}` });
}

const ARP_DEFAULTS = Object.fromEntries(ARP_PARAMS.map((p) => [p.id, p.default]));

/** The Smart Controls Arpeggiator button: adds one (on) the first time, then switches it on and off. */
export function toggleArp(trackId: string): void {
  withPatch(trackId, t('undo.arpeggiator'), (p) => {
    if (!p.arp) p.arp = { typeId: 'arpeggiator', state: { ...ARP_DEFAULTS, on: 1 } };
    else p.arp.state.on = (p.arp.state.on ?? 1) >= 0.5 ? 0 : 1;
  });
}

/** Loads an arpeggiator preset and switches the arpeggiator on. */
export function setArpPreset(trackId: string, values: Record<string, number>, name: string): void {
  withPatch(trackId, t('undo.loadPreset', { name }), (p) => {
    p.arp = { typeId: 'arpeggiator', state: { ...ARP_DEFAULTS, ...values, on: 1 } };
  });
}

export function arpOn(patch: Patch): boolean {
  return Boolean(patch.arp) && (patch.arp!.state.on ?? 1) >= 0.5;
}
