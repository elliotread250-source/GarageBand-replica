import {
  ALL_PATCHES, type PatchDef, applySmart, applySmartToPatch, defaultSmart, findPatch, samplerLayout, synthLayout,
} from '@gbr/content';
import { type Patch, type Track, findTrack, setTrack } from '@gbr/model';
import { create } from 'zustand';
import { t } from '../i18n';
import { prompt } from './dialogs';
import { edit, useProject } from './project';
import { useUi } from './ui';

interface UserPatchesState {
  patches: readonly PatchDef[];
}

/** Patches the user saved (Library > Save), loaded from %APPDATA%/GarageBand Replica/Patches. */
export const useUserPatches = create<UserPatchesState>(() => ({ patches: [] }));

export async function loadUserPatches(): Promise<void> {
  const raw = await window.gbr.patches.listUser().catch(() => [] as string[]);
  const patches: PatchDef[] = [];
  for (const json of raw) {
    try {
      const def = JSON.parse(json) as PatchDef;
      if (def && typeof def.id === 'string' && Array.isArray(def.path) && def.layout) patches.push({ ...def, user: true });
    } catch {
      // A damaged user patch is skipped, not fatal.
    }
  }
  patches.sort((a, b) => a.name.localeCompare(b.name));
  useUserPatches.setState({ patches });
}

export function allPatchDefs(): PatchDef[] {
  return [...ALL_PATCHES, ...useUserPatches.getState().patches];
}

/** The definition behind a track's patch. Unknown patches (older projects) get a layout from their engine. */
export function defForPatch(patch: Patch, trackType: Track['type']): PatchDef {
  const known = findPatch(patch.patchId) ?? useUserPatches.getState().patches.find((p) => p.id === patch.patchId);
  if (known) return known;
  const layout = patch.instrument?.typeId === 'analog' ? synthLayout() : samplerLayout();
  return {
    id: patch.patchId,
    name: patch.name,
    path: [patch.category || 'User Patches'],
    trackType: trackType === 'drummer' ? 'drummer' : trackType,
    icon: 'keyboard',
    keywords: [],
    instrument: patch.instrument,
    fallback: patch.fallback ?? null,
    effects: patch.effects,
    layout: patch.instrument ? layout : { skin: 'rack', controls: [] },
  };
}

/** Loads a patch on a track. The track takes the patch name if it still carried the previous patch's name. */
export function loadPatch(trackId: string, def: PatchDef): void {
  const applied = applySmart(def);
  edit(t('undo.changePatch'), (d) => {
    const track = findTrack(d, trackId);
    if (!track) return;
    const rename = track.name === track.patch.name || track.name.replace(/ \d+$/, '') === track.patch.name.replace(/ \d+$/, '');
    setTrack(d, trackId, {
      patch: applied.patch,
      ...(applied.echoSend !== undefined ? { echoSend: applied.echoSend } : {}),
      ...(applied.reverbSend !== undefined ? { reverbSend: applied.reverbSend } : {}),
    });
    if (rename) {
      const taken = new Set(d.tracks.filter((x) => x.id !== trackId).map((x) => x.name));
      let name = def.name;
      for (let n = 2; taken.has(name); n++) name = `${def.name} ${n}`;
      track.name = name;
    }
  });
}

/** Turns one Smart Control. Each gesture is one undo step. */
export function setSmart(trackId: string, controlId: string, value: number): void {
  const track = findTrack(useProject.getState().doc, trackId);
  if (!track) return;
  const def = defForPatch(track.patch, track.type);
  const applied = applySmartToPatch(track.patch, def, { [controlId]: value });
  const control = def.layout.controls.find((c) => c.id === controlId);
  edit(
    t('undo.smartControl', { name: control?.label ?? controlId }),
    (d) =>
      setTrack(d, trackId, {
        patch: applied.patch,
        ...(applied.echoSend !== undefined ? { echoSend: applied.echoSend } : {}),
        ...(applied.reverbSend !== undefined ? { reverbSend: applied.reverbSend } : {}),
      }),
    { coalesce: `smart:${trackId}:${controlId}` },
  );
}

/** Library > Revert: back to the patch as saved. */
export function revertPatch(trackId: string): void {
  const track = findTrack(useProject.getState().doc, trackId);
  if (!track) return;
  const def = defForPatch(track.patch, track.type);
  const applied = applySmart(def, defaultSmart(def));
  edit(t('undo.revertPatch'), (d) =>
    setTrack(d, trackId, {
      patch: { ...applied.patch, effects: def.effects.map((e) => ({ ...e, state: { ...e.state } })) },
      ...(applied.echoSend !== undefined ? { echoSend: applied.echoSend } : {}),
      ...(applied.reverbSend !== undefined ? { reverbSend: applied.reverbSend } : {}),
    }),
  );
}

export function slugify(name: string): string {
  return name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'patch';
}

/** Library > Save: stores the track's current sound as a user patch and switches the track to it. */
export async function saveUserPatch(trackId: string): Promise<void> {
  const track = findTrack(useProject.getState().doc, trackId);
  if (!track) return;
  const name = await prompt(t('library.saveTitle'), t('library.saveName'), track.patch.name, t('library.save'));
  if (!name || !name.trim()) return;
  const base = defForPatch(track.patch, track.type);
  const slug = slugify(name);
  const def: PatchDef = {
    id: `user/${slug}`,
    name: name.trim(),
    path: ['User Patches'],
    trackType: base.trackType,
    icon: base.icon,
    keywords: base.keywords,
    instrument: track.patch.instrument,
    fallback: track.patch.fallback ?? null,
    effects: track.patch.effects,
    layout: base.layout,
    sends: { echo: track.echoSend, reverb: track.reverbSend },
    smartDefaults: track.patch.smart,
    user: true,
  };
  try {
    await window.gbr.patches.saveUser(slug, JSON.stringify(def, null, 1));
    await loadUserPatches();
    edit(t('undo.savePatch'), (d) => setTrack(d, trackId, { patch: { ...track.patch, patchId: def.id, name: def.name, category: 'User Patches' } }));
  } catch (err) {
    useUi.getState().toast(t('library.saveFailed', { detail: String(err) }), 'error');
  }
}

export async function deleteUserPatch(def: PatchDef): Promise<void> {
  if (!def.user) return;
  await window.gbr.patches.deleteUser(def.id.replace(/^user\//, ''));
  await loadUserPatches();
}
