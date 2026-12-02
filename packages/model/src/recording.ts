import { clone } from './clone';
import { createAudioRegion, createMidiRegion } from './create';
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
  if (!ref || ref.track.locked || ref.region.kind === 'drummer') return;
  const r = ref.region;
  if (r.kind === 'audio') {
    const take = r.takes?.[index];
    if (!take) return;
    r.activeTake = index;
    r.fileId = take.fileId;
    return;
  }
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
      if (r.kind === 'drummer' || !r.takes || (wanted && !wanted.has(r.id))) continue;
      delete r.takes;
      delete r.activeTake;
    }
  }
}

/** Deletes one take; the region keeps playing a neighbouring take. */
export function deleteTake(p: Project, regionId: string, index: number): void {
  const ref = findRegion(p, regionId);
  if (!ref || ref.track.locked || ref.region.kind === 'drummer' || !ref.region.takes) return;
  const r = ref.region;
  const takes = r.takes!;
  if (index < 0 || index >= takes.length) return;
  takes.splice(index, 1);
  if (takes.length <= 1) {
    const only = takes[0];
    if (only) {
      if (r.kind === 'audio') r.fileId = (only as { fileId: string }).fileId;
      else {
        const t = only as MidiRegion['takes'] extends (infer T)[] | undefined ? T : never;
        r.notes = clone(t.notes);
        r.controllers = clone(t.controllers);
      }
    }
    delete r.takes;
    delete r.activeTake;
    return;
  }
  const active = Math.min(takes.length - 1, (r.activeTake ?? 0) > index ? (r.activeTake ?? 0) - 1 : (r.activeTake ?? 0));
  selectTake(p, regionId, active);
}

/** Takes > Unpack takes to new tracks: each take becomes its own region on a new track below. */
export function unpackTakes(p: Project, regionId: string): string[] {
  const ref = findRegion(p, regionId);
  if (!ref || ref.track.locked || ref.region.kind === 'drummer' || !ref.region.takes) return [];
  const r = ref.region;
  const source = ref.track;
  const takes = r.takes!;
  const index = p.tracks.indexOf(source);
  const ids: string[] = [];
  takes.forEach((_, i) => {
    if (i === (r.activeTake ?? 0)) return;
    const copy = clone(r) as typeof r;
    copy.id = newId('r');
    delete copy.takes;
    delete copy.activeTake;
    if (copy.kind === 'audio') copy.fileId = (takes[i] as { fileId: string }).fileId;
    else {
      const t = takes[i] as { notes: Note[]; controllers: ControllerEvent[] };
      copy.notes = clone(t.notes);
      copy.controllers = clone(t.controllers);
    }
    copy.name = `${r.name} (${i + 1})`;
    const track = clone(source);
    track.id = newId('t');
    track.name = `${source.name} ${i + 1}`;
    track.regions = [copy];
    track.armed = false;
    track.solo = false;
    p.tracks.splice(index + 1 + ids.length, 0, track);
    ids.push(copy.id);
  });
  delete r.takes;
  delete r.activeTake;
  return ids;
}

/** One recorded audio take: a file, played from `start` with the first `offset` ticks (latency) hidden. */
export interface AudioTake {
  fileId: string;
  start: number;
  offset: number;
  length: number;
}

/**
 * Where a recorded take belongs. The first captured sample was played at `firstPos`
 * (engine samples) but performed `latency` samples earlier (output plus input latency),
 * so the region starts where recording started and hides the latency at the file's head.
 */
export function placeRecordedTake(secondsToTicks: (seconds: number) => number, firstPos: number, frames: number, latency: number, sampleRate: number): Omit<AudioTake, 'fileId'> {
  const start = Math.round(secondsToTicks(firstPos / sampleRate));
  const origin = secondsToTicks((firstPos - latency) / sampleRate);
  const end = secondsToTicks((firstPos - latency + frames) / sampleRate);
  return { start, offset: Math.max(0, Math.round(start - origin)), length: Math.max(1, Math.floor(end) - start) };
}

/**
 * Places recorded audio on a track. One take becomes a plain region; several (cycle
 * recording) become a take folder playing the newest take. Overlapped material is
 * trimmed non-destructively, so Undo brings it back.
 */
export function commitAudioRecording(p: Project, trackId: string, takes: readonly AudioTake[], sourceTempo: number): string | null {
  const track = findTrack(p, trackId);
  const last = takes[takes.length - 1];
  if (!track || track.locked || track.type !== 'audio' || !last) return null;
  const region = createAudioRegion(last.start, Math.max(1, last.length), last.fileId, { name: track.name, sourceTempo });
  region.offset = Math.max(0, Math.round(last.offset));
  if (takes.length > 1) {
    region.takes = takes.map((tk) => ({ fileId: tk.fileId }));
    region.activeTake = takes.length - 1;
  }
  const end = region.start + region.length;
  clearRange(track, region.start, end, new Set(), () => newId('r'));
  track.regions.push(region);
  sortRegions(track);
  return region.id;
}
