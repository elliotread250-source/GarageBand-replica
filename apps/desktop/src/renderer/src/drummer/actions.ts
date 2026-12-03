import { DEFAULT_DRUMMER_ID, type DrummerSettings, applySmart, drummerRegionNotes, findDrummer, findPatch } from '@gbr/content';
import { type Project, type Track, barTicks, convertDrummerRegion, createDrummerRegion, findRegion, projectContentEnd, regionEnd, setDrummerSettings } from '@gbr/model';
import type { Draft } from 'immer';
import { t } from '../i18n';
import { edit, useProject } from '../state/project';
import { useSelection } from '../state/selection';

/** The drummer playing a track (drummer tracks only). */
export function trackDrummerId(track: Pick<Track, 'drummer'>): string {
  return findDrummer(track.drummer).id;
}

/** The kit patch (with its Smart Control sends) a drummer plays. */
export function kitFor(drummerId: string) {
  const d = findDrummer(drummerId);
  const def = findPatch(d.kitPatchId) ?? findPatch('drum-kit/studio-standard-kit')!;
  return applySmart(def);
}

/** Settings a new region starts from: the drummer's first preset. */
export function startingSettings(drummerId: string): Record<string, number | string | boolean> {
  const d = findDrummer(drummerId);
  return { ...(d.presets[0]?.settings as Record<string, number | string | boolean>), drummer: d.id, preset: d.presets[0]?.name ?? '' };
}

const randomSeed = () => Math.floor(Math.random() * 0x7fffffff);

/** Sets up a new drummer track: its drummer, kit, name and a region from bar 1 to the end of the song (8 bars at least). */
export function setUpDrummerTrack(d: Draft<Project>, track: Draft<Track>, drummerId = DEFAULT_DRUMMER_ID): void {
  const drummer = findDrummer(drummerId);
  const kit = kitFor(drummer.id);
  track.drummer = drummer.id;
  track.patch = kit.patch;
  if (kit.reverbSend !== undefined) track.reverbSend = kit.reverbSend;
  track.name = drummer.name;
  const bar = barTicks(d as Project);
  const bars = Math.max(8, Math.ceil(projectContentEnd(d as Project) / bar));
  track.regions.push(createDrummerRegion(0, bars * bar, startingSettings(drummer.id), randomSeed(), drummer.name));
}

/** Creates a drummer region on a drummer track at the bar containing `tick` (8 bars, up to the next region). */
export function createDrummerRegionAt(trackId: string, tick: number): void {
  const doc = useProject.getState().doc;
  const track = doc.tracks.find((tr) => tr.id === trackId);
  if (!track || track.type !== 'drummer' || track.locked) return;
  const bar = barTicks(doc);
  const start = Math.floor(Math.max(0, tick) / bar) * bar;
  const next = track.regions.filter((r) => r.start > start).reduce((m, r) => Math.min(m, r.start), Infinity);
  const length = Math.min(8 * bar, next - start);
  if (length <= 0 || track.regions.some((r) => r.start <= start && regionEnd(r) > start)) return;
  const region = edit(t('undo.createRegion'), (draft) => {
    const tr = draft.tracks.find((x) => x.id === trackId)!;
    const r = createDrummerRegion(start, length, startingSettings(trackDrummerId(tr)), randomSeed(), tr.name);
    tr.regions.push(r);
    tr.regions.sort((a, b) => a.start - b.start);
    return r;
  });
  useSelection.getState().set([region.id]);
}

/** Library: a different drummer for the track (kit, name and every region follow). */
export function setTrackDrummer(trackId: string, drummerId: string): void {
  const drummer = findDrummer(drummerId);
  const kit = kitFor(drummer.id);
  edit(t('undo.changeDrummer'), (d) => {
    const track = d.tracks.find((tr) => tr.id === trackId);
    if (!track || track.type !== 'drummer') return;
    const old = findDrummer(track.drummer);
    // A track still named after its drummer takes the new drummer's name.
    if (track.name === old.name || track.name === 'Drummer') track.name = drummer.name;
    track.drummer = drummer.id;
    track.patch = kit.patch;
    for (const r of track.regions) {
      if (r.kind !== 'drummer') continue;
      r.settings.drummer = drummer.id;
      if (r.name === old.name) r.name = drummer.name;
    }
  });
}

/** Changes drummer regions' settings. Knob and pad drags pass a coalesce key so a gesture is one undo step. */
export function setDrummer(regionIds: readonly string[], settings: Partial<DrummerSettings>, coalesce?: string): void {
  if (regionIds.length === 0) return;
  edit(t('undo.drummerSettings'), (d) => setDrummerSettings(d, regionIds, settings as Record<string, number | string | boolean>), coalesce ? { coalesce: `drummer:${regionIds.join(',')}:${coalesce}` } : undefined);
}

/** Loads one of the drummer's presets into the regions. */
export function applyDrummerPreset(regionIds: readonly string[], drummerId: string, index: number): void {
  const preset = findDrummer(drummerId).presets[index];
  if (!preset) return;
  edit(t('undo.drummerPreset', { name: preset.name }), (d) => {
    for (const id of regionIds) {
      const ref = findRegion(d, id);
      if (ref?.region.kind !== 'drummer') continue;
      // A preset sets the whole performance; what it leaves out goes back to the defaults.
      ref.region.settings = { drummer: drummerId, follow: ref.region.settings.follow ?? '', ...(preset.settings as Record<string, number | string | boolean>), preset: preset.name };
    }
  });
}

/** A fresh take of the same settings. */
export function regenerate(regionIds: readonly string[]): void {
  edit(t('undo.drummerSettings'), (d) => {
    for (const id of regionIds) setDrummerSettings(d, [id], {}, randomSeed());
  });
}

/** Convert to MIDI Region (the notes go to a new instrument track playing the same kit). */
export function convertToMidi(regionId: string): void {
  const doc = useProject.getState().doc;
  const ref = findRegion(doc, regionId);
  if (ref?.region.kind !== 'drummer') return;
  const notes = drummerRegionNotes(doc, ref.region);
  const patch = ref.track.patch;
  const region = edit(t('undo.convertDrummer'), (d) => convertDrummerRegion(d, regionId, notes, patch));
  if (region) useSelection.getState().set([region.id]);
}
