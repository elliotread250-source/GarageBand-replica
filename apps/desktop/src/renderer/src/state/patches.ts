import { touchWrite } from '../commands/install-automation';
import {
  ALL_PATCHES, AUDIO_PATCHES, MASTER_PATCHES, type PatchDef, applySmart, applySmartToPatch, audioLayout, defaultSmart, findPatch, samplerLayout, synthLayout,
} from '@gbr/content';
import { type Patch, type Track, findTrack, recordingSettings, setTrack } from '@gbr/model';
import { create } from 'zustand';
import { t } from '../i18n';
import { prompt } from './dialogs';
import { edit, useProject } from './project';
import { useUi } from './ui';

interface UserPatchesState {
  patches: readonly PatchDef[];
}

/** Pseudo track id for the master track (Smart Controls Master tab, master plug-ins). */
export const MASTER_ID = '__master__';

/** Writes a patch to a track, or to the master when `id` is MASTER_ID. */
function writePatch(d: Parameters<Parameters<typeof edit>[1]>[0], id: string, patch: Patch, sends: { echoSend?: number; reverbSend?: number } = {}): void {
  if (id === MASTER_ID) {
    d.master.patch = patch;
    return;
  }
  setTrack(d, id, { patch, ...sends });
}

/** The patch and type of a track or of the master. */
export function ownerPatch(id: string): { patch: Patch; type: Track['type'] | 'master' } | null {
  const doc = useProject.getState().doc;
  if (id === MASTER_ID) return { patch: doc.master.patch, type: 'master' };
  const track = findTrack(doc, id);
  return track ? { patch: track.patch, type: track.type } : null;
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
  return [...ALL_PATCHES, ...AUDIO_PATCHES, ...useUserPatches.getState().patches];
}

/** The definition behind a track's patch. Unknown patches (older projects) get a layout from their engine. */
export function defForPatch(patch: Patch, trackType: Track['type'] | 'master'): PatchDef {
  const known = findPatch(patch.patchId) ?? useUserPatches.getState().patches.find((p) => p.id === patch.patchId);
  if (known) return known;
  if (trackType === 'master') return { ...MASTER_PATCHES[0]!, effects: patch.effects };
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
    layout: patch.instrument ? layout : trackType === 'audio' ? audioLayout(patch.effects, 'console') : { skin: 'rack', controls: [] },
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
    // Guitar and bass patches turn the input noise gate on.
    if (def.inputGate !== undefined && track.type === 'audio') track.recording = { ...recordingSettings(track), gate: true, gateDb: def.inputGate };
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
  const owner = ownerPatch(trackId);
  if (!owner) return;
  const def = defForPatch(owner.patch, owner.type);
  const applied = applySmartToPatch(owner.patch, def, { [controlId]: value });
  const control = def.layout.controls.find((c) => c.id === controlId);
  edit(
    t('undo.smartControl', { name: control?.label ?? controlId }),
    (d) =>
      writePatch(d, trackId, applied.patch, {
        ...(applied.echoSend !== undefined ? { echoSend: applied.echoSend } : {}),
        ...(applied.reverbSend !== undefined ? { reverbSend: applied.reverbSend } : {}),
      }),
    { coalesce: `smart:${trackId}:${controlId}` },
  );
  if (owner.type !== 'master') touchWrite(trackId, `smart:${controlId}`, value);
}

/** Loads a master patch. */
export function loadMasterPatch(def: PatchDef): void {
  const applied = applySmart(def);
  edit(t('undo.changePatch'), (d) => writePatch(d, MASTER_ID, applied.patch));
}

/** Library > Revert: back to the patch as saved. */
export function revertPatch(trackId: string): void {
  const owner = ownerPatch(trackId);
  if (!owner) return;
  const def = defForPatch(owner.patch, owner.type);
  const applied = applySmart(def, defaultSmart(def));
  edit(t('undo.revertPatch'), (d) =>
    writePatch(d, trackId, { ...applied.patch, effects: def.effects.map((e) => ({ ...e, state: { ...e.state } })) }, {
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
