import { clone } from './clone';
import { MAX_TRACKS } from '@gbr/shared';
import { createMidiRegion, createTrack } from './create';
import { newId } from './ids';
import { clearRange, findRegion, findTrack, isLooped, playedNotes, regionEnd, sortRegions, trackAccepts, trimLeft, trimRight, visibleLength } from './regions';
import type { ControllerEvent, DrummerRegion, MidiRegion, Note, Patch, Project, Region, Track, TrackType } from './schema';

/**
 * Editing operations. Each mutates a draft project (an Immer draft inside the
 * history, or a plain object in tests). They validate their own inputs and do
 * nothing on bad ids, so a stale UI selection can never corrupt a document.
 */

export class TrackLimitError extends Error {
  constructor() {
    super('Maximum number of tracks reached');
  }
}

// ------------------------------------------------------------------ tracks

export function addTrack(p: Project, type: TrackType, options: { patch?: Patch; index?: number; name?: string } = {}): Track {
  if (p.tracks.length >= MAX_TRACKS) throw new TrackLimitError();
  const track = createTrack(p, type, options.patch, options.name);
  const index = options.index === undefined ? p.tracks.length : Math.max(0, Math.min(p.tracks.length, options.index));
  p.tracks.splice(index, 0, track);
  p.ui.selectedTrackId = track.id;
  return track;
}

export function deleteTracks(p: Project, ids: readonly string[]): void {
  const doomed = new Set(ids);
  const firstIndex = p.tracks.findIndex((t) => doomed.has(t.id));
  p.tracks = p.tracks.filter((t) => !doomed.has(t.id));
  if (p.ui.selectedTrackId && doomed.has(p.ui.selectedTrackId)) {
    p.ui.selectedTrackId = p.tracks[Math.min(Math.max(0, firstIndex), p.tracks.length - 1)]?.id ?? null;
  }
}

/** Duplicate Track copies settings, not regions, and goes directly below the original. */
export function duplicateTrack(p: Project, id: string): Track | null {
  const index = p.tracks.findIndex((t) => t.id === id);
  if (index < 0) return null;
  if (p.tracks.length >= MAX_TRACKS) throw new TrackLimitError();
  const source = p.tracks[index]!;
  const copy: Track = { ...clone(source), id: newId('t'), regions: [], automation: [], solo: false, armed: false };
  const base = source.name.replace(/ \d+$/, '');
  const names = new Set(p.tracks.map((t) => t.name));
  let n = 2;
  while (names.has(`${base} ${n}`)) n++;
  copy.name = `${base} ${n}`;
  p.tracks.splice(index + 1, 0, copy);
  p.ui.selectedTrackId = copy.id;
  return copy;
}

export function moveTrack(p: Project, id: string, toIndex: number): void {
  const from = p.tracks.findIndex((t) => t.id === id);
  if (from < 0) return;
  const [track] = p.tracks.splice(from, 1);
  p.tracks.splice(Math.max(0, Math.min(p.tracks.length, toIndex)), 0, track!);
}

export function deleteUnusedTracks(p: Project): void {
  deleteTracks(p, p.tracks.filter((t) => t.regions.length === 0).map((t) => t.id));
}

type TrackFields = Pick<Track, 'name' | 'icon' | 'color' | 'volumeDb' | 'pan' | 'mute' | 'solo' | 'armed' | 'monitor' | 'locked' | 'echoSend' | 'reverbSend' | 'input' | 'automationOn' | 'patch'>;

export function setTrack(p: Project, id: string, fields: Partial<TrackFields>): void {
  const track = findTrack(p, id);
  if (!track) return;
  Object.assign(track, fields);
  if (fields.name !== undefined) track.name = fields.name.trim() || track.name;
}

/** Alt+S: if any track is soloed, clear all solos; otherwise nothing to recall in a fresh session. */
export function clearSolos(p: Project): void {
  for (const t of p.tracks) t.solo = false;
}

export function unmuteAll(p: Project): void {
  for (const t of p.tracks) t.mute = false;
}

// ------------------------------------------------------------------ regions

function placeRegion(p: Project, track: Track, region: Region): void {
  clearRange(track, region.start, regionEnd(region), new Set([region.id]), () => newId('r'));
  if (!track.regions.includes(region)) track.regions.push(region);
  sortRegions(track);
  void p;
}

export function createEmptyMidiRegion(p: Project, trackId: string, start: number, length: number): MidiRegion | null {
  const track = findTrack(p, trackId);
  if (!track || track.type !== 'instrument' || track.locked) return null;
  const region = createMidiRegion(start, length, track.name);
  placeRegion(p, track, region);
  return region;
}

export function addRegion(p: Project, trackId: string, region: Region): Region | null {
  const track = findTrack(p, trackId);
  if (!track || track.locked || !trackAccepts(track, region)) return null;
  const copy = clone(region);
  placeRegion(p, track, copy);
  return copy;
}

export function deleteRegions(p: Project, ids: readonly string[]): void {
  const doomed = new Set(ids);
  for (const t of p.tracks) if (!t.locked) t.regions = t.regions.filter((r) => !doomed.has(r.id));
}

/**
 * Delete and Move: removes the regions and closes the gap on each affected
 * track by pulling later regions left by the deleted span.
 */
export function deleteAndMove(p: Project, ids: readonly string[]): void {
  const doomed = new Set(ids);
  for (const t of p.tracks) {
    if (t.locked) continue;
    const removed = t.regions.filter((r) => doomed.has(r.id)).sort((a, b) => b.start - a.start);
    if (removed.length === 0) continue;
    t.regions = t.regions.filter((r) => !doomed.has(r.id));
    for (const gone of removed) {
      const span = visibleLength(gone);
      for (const r of t.regions) if (r.start >= regionEnd(gone)) r.start -= span;
    }
    sortRegions(t);
  }
}

export interface MoveOptions {
  /** Ticks to move by. */
  delta: number;
  /** Track index offset (dragging up or down). */
  trackDelta?: number;
  /** Copy instead of move (Alt-drag). Returns the new region ids. */
  copy?: boolean;
}

/** Moves or copies regions as a group. Regions that would land on an incompatible or locked track stay put. */
export function moveRegions(p: Project, ids: readonly string[], opt: MoveOptions): string[] {
  const refs = ids.map((id) => findRegion(p, id)).filter((r): r is NonNullable<typeof r> => r !== null);
  if (refs.length === 0) return [];
  const minStart = Math.min(...refs.map((r) => r.region.start));
  const delta = Math.max(-minStart, Math.round(opt.delta));
  const trackDelta = Math.round(opt.trackDelta ?? 0);
  const placed: { track: Track; region: Region }[] = [];
  const result: string[] = [];
  for (const ref of refs) {
    if (ref.track.locked) continue;
    let target = p.tracks[ref.trackIndex + trackDelta];
    if (!target || target.locked || !trackAccepts(target, ref.region)) {
      if (trackDelta !== 0) target = ref.track;
      if (!target) continue;
    }
    const region = opt.copy ? { ...clone(ref.region), id: newId('r') } : ref.region;
    region.start += delta;
    if (!opt.copy) ref.track.regions.splice(ref.track.regions.indexOf(ref.region), 1);
    placed.push({ track: target, region });
    result.push(region.id);
  }
  // Insert everything first, then apply the overlap rule so moved regions never trim each other.
  const moving = new Set(result);
  for (const { track, region } of placed) track.regions.push(region);
  for (const { track, region } of placed) clearRange(track, region.start, regionEnd(region), moving, () => newId('r'));
  for (const { track } of placed) sortRegions(track);
  return result;
}

/** Drag the lower-left or lower-right edge. Non-destructive: audio can be revealed up to its source length. */
export function resizeRegion(p: Project, id: string, edge: 'start' | 'end', tick: number, sourceLength?: number): void {
  const ref = findRegion(p, id);
  if (!ref || ref.track.locked) return;
  const r = ref.region;
  const t = Math.max(0, Math.round(tick));
  if (edge === 'end') {
    let length = Math.max(1, t - r.start);
    if (r.kind === 'audio' && sourceLength !== undefined) length = Math.min(length, sourceLength - r.offset);
    if (isLooped(r)) {
      if (length <= r.length) {
        r.length = length;
        r.loopLength = 0;
      } else r.loopLength = length;
    } else {
      r.length = length;
    }
  } else if (t > r.start) {
    trimLeft(r, Math.min(t, regionEnd(r) - 1));
  } else if (t < r.start) {
    if (r.kind === 'midi') unrollLoop(r);
    let reveal = r.start - t;
    if (r.kind === 'midi') {
      // MIDI regions grow freely to the left: shift content so existing notes stay in place.
      if (reveal > r.offset) {
        const extra = reveal - r.offset;
        for (const n of r.notes) n.tick += extra;
        for (const c of r.controllers) c.tick += extra;
        r.offset += extra;
      }
    } else {
      // Audio regions can only reveal material that was trimmed away; drummers play any span.
      if (r.kind === 'drummer') r.offset += reveal;
      else reveal = Math.min(reveal, r.offset);
    }
    r.start -= reveal;
    r.offset -= reveal;
    r.length += reveal;
    if (isLooped(r)) r.loopLength += reveal;
  }
  clearRange(ref.track, r.start, regionEnd(r), new Set([r.id]), () => newId('r'));
  sortRegions(ref.track);
}

/** Drag the upper-right corner: repeat the region up to `tick`. */
export function setLoopEnd(p: Project, id: string, tick: number): void {
  const ref = findRegion(p, id);
  if (!ref || ref.track.locked) return;
  const r = ref.region;
  const total = Math.round(tick) - r.start;
  r.loopLength = total > r.length ? total : 0;
  clearRange(ref.track, r.start, regionEnd(r), new Set([r.id]), () => newId('r'));
  sortRegions(ref.track);
}

/** L: loop each region to the start of the next region on its track, or to `projectEnd` if it is last. Toggles off if looped. */
export function toggleLoop(p: Project, ids: readonly string[], projectEnd: number): void {
  for (const id of ids) {
    const ref = findRegion(p, id);
    if (!ref || ref.track.locked) continue;
    const r = ref.region;
    if (isLooped(r)) {
      r.loopLength = 0;
      continue;
    }
    const next = ref.track.regions.filter((o) => o.start >= r.start + r.length && o.id !== r.id).sort((a, b) => a.start - b.start)[0];
    const until = next ? next.start : Math.max(projectEnd, r.start + r.length * 4);
    const total = until - r.start;
    if (total > r.length) r.loopLength = total;
  }
}

export type SplitNotePolicy = 'keep' | 'shorten' | 'split';

/** True if any note in the region sounds across `tick`. Used to decide whether to ask Keep / Shorten / Split. */
export function notesCross(r: Region, tick: number): boolean {
  if (r.kind !== 'midi') return false;
  for (const { start, end } of playedNotes(r)) if (start < tick && end > tick) return true;
  return false;
}

/** Unrolls a looped MIDI region into one long region with explicit notes (needed before a split or join). */
export function unrollLoop(r: MidiRegion): void {
  if (!isLooped(r)) return;
  const notes: Note[] = [];
  const controllers = [];
  for (const { note, start, end } of playedNotes(r)) notes.push({ ...note, id: newId('n'), tick: start - r.start, length: Math.max(1, end - start) });
  const passes = Math.ceil(r.loopLength / r.length);
  for (let pass = 0; pass < passes; pass++) {
    for (const c of r.controllers) {
      const rel = c.tick - r.offset;
      const tick = pass * r.length + rel;
      if (rel >= 0 && rel < r.length && tick < r.loopLength) controllers.push({ ...c, tick });
    }
  }
  r.notes = notes;
  r.controllers = controllers;
  r.length = r.loopLength;
  r.loopLength = 0;
  r.offset = 0;
}

/** Ctrl+T: splits regions at `tick`. Returns the ids of the new right-hand regions. */
export function splitRegions(p: Project, ids: readonly string[], tick: number, policy: SplitNotePolicy = 'shorten'): string[] {
  const created: string[] = [];
  for (const id of ids) {
    const ref = findRegion(p, id);
    if (!ref || ref.track.locked) continue;
    const r = ref.region;
    if (tick <= r.start || tick >= regionEnd(r)) continue;
    if (r.kind === 'midi') unrollLoop(r);
    const right = clone(r);
    right.id = newId('r');
    trimRight(r, tick);
    trimLeft(right, tick);
    if (r.kind === 'midi' && right.kind === 'midi') {
      const cut = tick - r.start + r.offset; // in content ticks
      const leftNotes: Note[] = [];
      const rightNotes: Note[] = [];
      for (const n of r.notes) {
        const end = n.tick + n.length;
        if (end <= cut) leftNotes.push(n);
        else if (n.tick >= cut) rightNotes.push(n);
        else if (policy === 'keep') leftNotes.push(n);
        else if (policy === 'shorten') leftNotes.push({ ...n, length: Math.max(1, cut - n.tick) });
        else {
          leftNotes.push({ ...n, length: Math.max(1, cut - n.tick) });
          rightNotes.push({ ...n, id: newId('n'), tick: cut, length: end - cut });
        }
      }
      r.notes = leftNotes;
      right.notes = rightNotes;
      r.controllers = r.controllers.filter((c) => c.tick < cut);
      right.controllers = right.controllers.filter((c) => c.tick >= cut);
    }
    ref.track.regions.splice(ref.track.regions.indexOf(r) + 1, 0, right);
    created.push(right.id);
  }
  return created;
}

/**
 * Ctrl+J: joins MIDI regions on the same track into one region covering them
 * all. Returns the joined region's id per track. Audio joins (which need a new
 * audio file) are handled by the audio layer.
 */
export function joinMidiRegions(p: Project, ids: readonly string[]): string[] {
  const byTrack = new Map<Track, MidiRegion[]>();
  for (const id of ids) {
    const ref = findRegion(p, id);
    if (!ref || ref.track.locked || ref.region.kind !== 'midi') continue;
    const list = byTrack.get(ref.track) ?? [];
    list.push(ref.region);
    byTrack.set(ref.track, list);
  }
  const joined: string[] = [];
  for (const [track, regions] of byTrack) {
    if (regions.length < 2) continue;
    regions.sort((a, b) => a.start - b.start);
    const first = regions[0]!;
    const start = first.start;
    const end = Math.max(...regions.map(regionEnd));
    const notes: Note[] = [];
    const controllers: MidiRegion['controllers'] = [];
    for (const r of regions) {
      for (const { note, start: s, end: e } of playedNotes(r)) notes.push({ ...note, id: newId('n'), tick: s - start, length: Math.max(1, e - s) });
      const copy = clone(r);
      unrollLoop(copy);
      for (const c of copy.controllers) {
        const rel = c.tick - copy.offset;
        if (rel >= 0 && rel < copy.length) controllers.push({ ...c, tick: copy.start - start + rel });
      }
    }
    notes.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
    controllers.sort((a, b) => a.tick - b.tick);
    const merged: MidiRegion = { ...clone(first), notes, controllers, start, length: end - start, offset: 0, loopLength: 0, transpose: 0, velocityOffset: 0 };
    // Per-region transposition and velocity offsets are baked into the joined notes.
    for (const r of regions) {
      if (r.transpose === 0 && r.velocityOffset === 0) continue;
      const lo = r.start - start;
      const hi = regionEnd(r) - start;
      for (const n of merged.notes) {
        if (n.tick >= lo && n.tick < hi) {
          n.pitch = Math.max(0, Math.min(127, n.pitch + r.transpose));
          n.velocity = Math.max(1, Math.min(127, n.velocity + r.velocityOffset));
        }
      }
    }
    const doomed = new Set(regions.map((r) => r.id));
    track.regions = track.regions.filter((r) => !doomed.has(r.id));
    clearRange(track, start, end, new Set(), () => newId('r'));
    track.regions.push(merged);
    sortRegions(track);
    joined.push(merged.id);
  }
  return joined;
}

type RegionFields = { name: string; mute: boolean; transpose: number; velocityOffset: number; quantize: MidiRegion['quantize']; gainDb: number; followTempo: boolean; reverse: boolean };

export function setRegions(p: Project, ids: readonly string[], fields: Partial<RegionFields>): void {
  for (const id of ids) {
    const ref = findRegion(p, id);
    if (!ref || ref.track.locked) continue;
    const r = ref.region as Region & Partial<RegionFields>;
    for (const [key, value] of Object.entries(fields) as [keyof RegionFields, unknown][]) {
      if (key === 'name' || key === 'mute') (r as Record<string, unknown>)[key] = value;
      else if (key in r || (r.kind === 'audio' && key === 'quantize')) (r as Record<string, unknown>)[key] = value;
    }
    if (r.kind === 'midi') r.transpose = Math.max(-36, Math.min(36, r.transpose));
    if (r.kind === 'audio') r.transpose = Math.max(-12, Math.min(12, r.transpose));
  }
}

// ------------------------------------------------------------------ notes

/** Replaces a MIDI region's notes (piano roll edits). Notes are validated and sorted. */
export function setNotes(p: Project, regionId: string, notes: readonly Note[]): void {
  const ref = findRegion(p, regionId);
  if (!ref || ref.track.locked || ref.region.kind !== 'midi') return;
  const r = ref.region;
  r.notes = notes
    .map((n) => ({ id: n.id || newId('n'), tick: Math.max(0, Math.round(n.tick)), length: Math.max(1, Math.round(n.length)), pitch: Math.max(0, Math.min(127, Math.round(n.pitch))), velocity: Math.max(1, Math.min(127, Math.round(n.velocity))) }))
    .sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
  // Edits apply to the active take.
  if (r.takes && r.activeTake !== undefined && r.takes[r.activeTake]) r.takes[r.activeTake]!.notes = clone(r.notes);
}

/** Replaces a MIDI region's controller events (editor controller lanes). */
export function setControllers(p: Project, regionId: string, controllers: readonly ControllerEvent[]): void {
  const ref = findRegion(p, regionId);
  if (!ref || ref.track.locked || ref.region.kind !== 'midi') return;
  const r = ref.region;
  r.controllers = controllers
    .map((c) => ({ tick: Math.max(0, Math.round(c.tick)), controller: c.controller, value: Math.max(0, Math.min(c.controller === -1 ? 16383 : 127, Math.round(c.value))) }))
    .sort((a, b) => a.tick - b.tick);
  if (r.takes && r.activeTake !== undefined && r.takes[r.activeTake]) r.takes[r.activeTake]!.controllers = clone(r.controllers);
}

// ------------------------------------------------------------------ project

export function setTempo(p: Project, bpm: number): void {
  const value = Math.max(5, Math.min(990, Math.round(bpm * 10000) / 10000));
  if (p.tempo.length === 1) p.tempo[0]!.bpm = value;
  else p.tempo = [{ tick: 0, bpm: value, ramp: false }];
}

export function setKey(p: Project, root: number, mode: 'major' | 'minor'): void {
  p.key = { root: ((Math.round(root) % 12) + 12) % 12, mode };
}

export function setTimeSignature(p: Project, numerator: number, denominator: 2 | 4 | 8 | 16): void {
  p.timeSignature = { numerator: Math.max(1, Math.min(32, Math.round(numerator))), denominator };
}

export function setCycle(p: Project, cycle: Partial<Project['cycle']>): void {
  Object.assign(p.cycle, cycle);
  if (p.cycle.end <= p.cycle.start) p.cycle.end = p.cycle.start + 1;
}

/**
 * Audio Editor marquee delete: removes [from, to) from a region by splitting at both
 * edges and deleting the middle. Returns the ids of what remains, left to right.
 */
export function deleteRange(p: Project, regionId: string, from: number, to: number): string[] {
  const ref = findRegion(p, regionId);
  if (!ref || ref.track.locked || to <= from) return [];
  const r = ref.region;
  const start = r.start;
  const end = regionEnd(r);
  const a = Math.max(start, Math.round(from));
  const b = Math.min(end, Math.round(to));
  if (b <= a) return [regionId];
  let middle = regionId;
  const kept: string[] = [];
  if (a > start) {
    const [right] = splitRegions(p, [regionId], a);
    if (!right) return [regionId];
    kept.push(regionId);
    middle = right;
  }
  if (b < end) {
    const [right] = splitRegions(p, [middle], b);
    if (right) kept.push(right);
  }
  deleteRegions(p, [middle]);
  return kept;
}

/** Flex markers of an audio region (Audio Editor). Markers stay sorted by their source moment. */
export function setFlexMarkers(p: Project, regionId: string, markers: readonly { src: number; dst: number }[]): void {
  const ref = findRegion(p, regionId);
  if (!ref || ref.track.locked || ref.region.kind !== 'audio') return;
  const sorted = [...markers].sort((a, b) => a.src - b.src);
  if (sorted.length) ref.region.flex = sorted.map((m) => ({ src: Math.max(0, m.src), dst: Math.max(0, Math.round(m.dst)) }));
  else delete ref.region.flex;
}

/** Merges drummer settings into drummer regions (and optionally gives them a new seed). */
export function setDrummerSettings(p: Project, ids: readonly string[], settings: Record<string, number | string | boolean>, seed?: number): void {
  for (const id of ids) {
    const ref = findRegion(p, id);
    if (!ref || ref.track.locked || ref.region.kind !== 'drummer') continue;
    Object.assign(ref.region.settings, settings);
    if (seed !== undefined) ref.region.seed = Math.round(seed) | 0;
  }
}

/**
 * Convert to MIDI Region: the drummer region's notes go into a MIDI region on a new instrument track right below
 * the drummer track, playing the same kit; the drummer region is removed. Returns the new region.
 */
export function convertDrummerRegion(p: Project, regionId: string, notes: readonly { tick: number; length: number; pitch: number; velocity: number }[], patch: Patch): MidiRegion | null {
  const ref = findRegion(p, regionId);
  if (!ref || ref.track.locked || ref.region.kind !== 'drummer') return null;
  const drummer: DrummerRegion = ref.region;
  const index = p.tracks.indexOf(ref.track) + 1;
  const track = addTrack(p, 'instrument', { patch: clone(patch), index, name: `${ref.track.name} MIDI` });
  track.volumeDb = ref.track.volumeDb;
  track.pan = ref.track.pan;
  track.reverbSend = ref.track.reverbSend;
  track.echoSend = ref.track.echoSend;
  const region = createMidiRegion(drummer.start, visibleLength(drummer), drummer.name);
  region.notes = notes
    .filter((n) => n.tick >= drummer.start && n.tick < drummer.start + visibleLength(drummer))
    .map((n) => ({ id: newId('n'), tick: n.tick - drummer.start, length: Math.max(1, Math.round(n.length)), pitch: n.pitch, velocity: Math.max(1, Math.min(127, Math.round(n.velocity))) }));
  ref.track.regions = ref.track.regions.filter((r) => r.id !== regionId);
  track.regions.push(region);
  return region;
}
