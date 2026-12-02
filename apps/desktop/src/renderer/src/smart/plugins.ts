import { type Patch, type Processor, findTrack, setTrack } from '@gbr/model';
import { create } from 'zustand';
import { t } from '../i18n';
import { edit, useProject } from '../state/project';

/** Insert effects that exist so far. The full set arrives in Phase 5. */
export const AVAILABLE_EFFECTS = ['echo', 'reverb'] as const;
export const MAX_EFFECT_SLOTS = 15;

export function pluginName(typeId: string, kind: 'instrument' | 'effect'): string {
  const key = kind === 'instrument' ? `smart.instrumentNames.${typeId}` : `smart.effectNames.${typeId}`;
  const name = t(key);
  return name === key ? typeId : name;
}

/** Which plug-in editor window is open. target: 'instrument' or an effect slot index. */
export const usePluginEditor = create<{ trackId: string | null; target: 'instrument' | number | null }>(() => ({ trackId: null, target: null }));

function withPatch(trackId: string, label: string, fn: (patch: Patch) => void, coalesce?: string): void {
  const track = findTrack(useProject.getState().doc, trackId);
  if (!track) return;
  const patch = clonePatch(track.patch);
  fn(patch);
  edit(label, (d) => setTrack(d, trackId, { patch }), { coalesce });
}

function clonePatch(p: Patch): Patch {
  return {
    ...p,
    instrument: p.instrument ? { ...p.instrument, state: { ...p.instrument.state } } : null,
    fallback: p.fallback ? { ...p.fallback, state: { ...p.fallback.state } } : (p.fallback ?? null),
    effects: p.effects.map((e) => ({ ...e, state: { ...e.state } })),
    smart: { ...p.smart },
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
export function setPluginParam(trackId: string, target: 'instrument' | number, param: string, value: number, label: string): void {
  withPatch(
    trackId,
    t('undo.pluginParameter', { name: label }),
    (p) => {
      const proc = target === 'instrument' ? p.instrument : p.effects[target];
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
