import { clone } from './clone';
import { createMidiRegion } from './create';
import { newId } from './ids';
import { clearRange, findRegion, findTrack, isLooped, regionEnd, sortRegions } from './regions';
import { unrollLoop } from './ops';
import type { ControllerEvent, MidiRegion, Note, Project } from './schema';

/** A recorded performance with absolute timeline ticks. */
export interface RecordedPass {
  notes: { tick: number; length: number; pitch: number; velocity: number }[];
  controllers: ControllerEvent[];
}

function toRegionNotes(pass: RecordedPass, origin: number): { notes: Note[]; controllers: ControllerEvent[] } {
  return {
    notes: pass.notes
      .filter((n) => n.tick >= origin)
      .map((n) => ({ id: newId('n'), tick: Math.round(n.tick - origin), length: Math.max(1, Math.round(n.length)), pitch: n.pitch, velocity: Math.max(1, Math.min(127, Math.round(n.velocity))) }))
      .sort((a, b) => a.tick - b.tick || a.pitch - b.pitch),
    controllers: pass.controllers.filter((c) => c.tick >= origin).map((c) => ({ ...c, tick: Math.round(c.tick - origin) })).sort((a, b) => a.tick - b.tick),
  };
}

export interface CommitOptions {
  /** Cycle recording in "Create takes" mode with more than one pass: one region holding every take. */
  takes?: boolean;
}

/**
 * Puts a finished recording on a track and returns the region id.
 * - Several passes in takes mode: a new region over [start, end) with one take per pass, the last active.
 * - Otherwise everything merges: into the MIDI region already under the recording (extending it to cover the
 *   new material), or into a new region if there is none.
 * Empty recordings create nothing.
 */
export function commitRecording(p: Project, trackId: string, start: number, end: number, passes: readonly RecordedPass[], options: CommitOptions = {}): string | null {
  const track = findTrack(p, trackId);
  if (!track || track.type !== 'instrument' || track.locked) return null;
  const nonEmpty = passes.filter((pass) => pass.notes.length > 0 || pass.controllers.length > 0);
  if (nonEmpty.length === 0 || end <= start) return null;

  if (options.takes && nonEmpty.length > 1) {
    const region = createMidiRegion(start, end - start, track.name);
    region.takes = nonEmpty.map((pass) => toRegionNotes(pass, start));
    region.activeTake = region.takes.length - 1;
    region.notes = clone(region.takes[region.activeTake]!.notes);
    region.controllers = clone(region.takes[region.activeTake]!.controllers);
    clearRange(track, start, end, new Set(), () => newId('r'));
    track.regions.push(region);
    sortRegions(track);
    return region.id;
  }

  const merged: RecordedPass = { notes: nonEmpty.flatMap((pass) => pass.notes), controllers: nonEmpty.flatMap((pass) => pass.controllers) };
  const existing = track.regions.find((r): r is MidiRegion => r.kind === 'midi' && r.start < end && regionEnd(r) > start && !r.takes);
  if (!existing) {
    const region = createMidiRegion(start, end - start, track.name);
    const content = toRegionNotes(merged, start);
    region.notes = content.notes;
    region.controllers = content.controllers;
    clearRange(track, start, end, new Set(), () => newId('r'));
    track.regions.push(region);
    sortRegions(track);
    return region.id;
  }

  if (isLooped(existing)) unrollLoop(existing);
  const newStart = Math.min(existing.start, start);
  const newEnd = Math.max(regionEnd(existing), end);
  // Content tick 0 must sit at newStart: shift the existing notes to the new origin.
  const shift = existing.start - newStart - existing.offset;
  for (const n of existing.notes) n.tick += shift;
  for (const c of existing.controllers) c.tick += shift;
  existing.notes = existing.notes.filter((n) => n.tick >= 0);
  existing.controllers = existing.controllers.filter((c) => c.tick >= 0);
  existing.start = newStart;
  existing.offset = 0;
  existing.length = newEnd - newStart;
  const content = toRegionNotes(merged, newStart);
  existing.notes = [...existing.notes, ...content.notes].sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
  existing.controllers = [...existing.controllers, ...content.controllers].sort((a, b) => a.tick - b.tick);
  clearRange(track, newStart, newEnd, new Set([existing.id]), () => newId('r'));
  sortRegions(track);
  return existing.id;
}

/** Takes menu: makes take `index` the one that plays. */
export function selectTake(p: Project, regionId: string, index: number): void {
  const ref = findRegion(p, regionId);
  if (!ref || ref.track.locked || ref.region.kind !== 'midi') return;
  const r = ref.region;
  const take = r.takes?.[index];
  if (!take) return;
  r.activeTake = index;
  r.notes = clone(take.notes);
  r.controllers = clone(take.controllers);
}

/** Removes every take except the active one, turning the region back into a plain region. */
export function deleteUnusedTakes(p: Project, regionIds?: readonly string[]): void {
  const wanted = regionIds ? new Set(regionIds) : null;
  for (const track of p.tracks) {
    if (track.locked) continue;
    for (const r of track.regions) {
      if (r.kind !== 'midi' || !r.takes || (wanted && !wanted.has(r.id))) continue;
      delete r.takes;
      delete r.activeTake;
    }
  }
}

/** Deletes one take; the region keeps playing a neighbouring take. */
export function deleteTake(p: Project, regionId: string, index: number): void {
  const ref = findRegion(p, regionId);
  if (!ref || ref.track.locked || ref.region.kind !== 'midi' || !ref.region.takes) return;
  const r = ref.region;
  const takes = r.takes!;
  if (index < 0 || index >= takes.length) return;
  takes.splice(index, 1);
  if (takes.length <= 1) {
    const only = takes[0];
    if (only) {
      r.notes = clone(only.notes);
      r.controllers = clone(only.controllers);
    }
    delete r.takes;
    delete r.activeTake;
    return;
  }
  const active = Math.min(takes.length - 1, (r.activeTake ?? 0) > index ? (r.activeTake ?? 0) - 1 : (r.activeTake ?? 0));
  selectTake(p, regionId, active);
}
