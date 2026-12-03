import { clone } from './clone';
import type { MidiRegion, Note, Project, Region, Track } from './schema';

/** Timeline end of a region including loop repetitions. */
export function regionEnd(r: Region): number {
  return r.start + Math.max(r.length, r.loopLength);
}

export function visibleLength(r: Region): number {
  return Math.max(r.length, r.loopLength);
}

export function isLooped(r: Region): boolean {
  return r.loopLength > r.length;
}

export interface RegionRef {
  track: Track;
  trackIndex: number;
  region: Region;
  index: number;
}

export function findRegion(project: Project, regionId: string): RegionRef | null {
  for (let ti = 0; ti < project.tracks.length; ti++) {
    const track = project.tracks[ti]!;
    const index = track.regions.findIndex((r) => r.id === regionId);
    if (index >= 0) return { track, trackIndex: ti, region: track.regions[index]!, index };
  }
  return null;
}

export function findTrack(project: Project, trackId: string): Track | undefined {
  return project.tracks.find((t) => t.id === trackId);
}

/** End of the last region in the project (0 if empty). */
export function projectContentEnd(project: Project): number {
  let end = 0;
  for (const t of project.tracks) for (const r of t.regions) end = Math.max(end, regionEnd(r));
  return end;
}

export function sortRegions(track: Track): void {
  track.regions.sort((a, b) => a.start - b.start);
}

/** Region kinds a track type can hold. Drummer regions converted to MIDI go on instrument tracks. */
export function trackAccepts(track: Track, region: Region): boolean {
  if (track.type === 'instrument') return region.kind === 'midi';
  if (track.type === 'audio') return region.kind === 'audio';
  return region.kind === 'drummer';
}

/**
 * Overlap rule: material placed on a track replaces what it covers. Older
 * regions are trimmed, split around the new one, or removed. Applies to every
 * region on the track except those in `keep`.
 */
export function clearRange(track: Track, start: number, end: number, keep: ReadonlySet<string>, makeId: () => string): void {
  const result: Region[] = [];
  for (const r of track.regions) {
    if (keep.has(r.id)) {
      result.push(r);
      continue;
    }
    const rEnd = regionEnd(r);
    if (rEnd <= start || r.start >= end) {
      result.push(r);
      continue;
    }
    if (r.start >= start && rEnd <= end) continue; // fully covered: removed
    if (r.start < start && rEnd > end) {
      // The new material lands in the middle: keep both sides.
      const left = trimRight(clone(r), start);
      const right = trimLeft(clone(r), end);
      right.id = makeId();
      result.push(left, right);
      continue;
    }
    if (r.start < start) result.push(trimRight(r, start));
    else result.push(trimLeft(r, end));
  }
  track.regions = result;
}

/** Cuts the region so it ends at `tick` (tick inside the region). Unrolls loops if the cut lands mid-loop. */
export function trimRight<R extends Region>(r: R, tick: number): R {
  const newVisible = Math.max(1, tick - r.start);
  if (isLooped(r)) {
    if (newVisible <= r.length) {
      r.length = newVisible;
      r.loopLength = 0;
    } else {
      r.loopLength = newVisible;
    }
  } else {
    r.length = newVisible;
  }
  return r;
}

/** Cuts the region so it starts at `tick` (tick inside the region), keeping content at its timeline position. */
export function trimLeft<R extends Region>(r: R, tick: number): R {
  const cut = Math.max(0, Math.min(tick - r.start, visibleLength(r) - 1));
  if (isLooped(r)) {
    const visible = r.loopLength - cut;
    // Shift the loop phase so the pattern stays in place.
    r.offset = (((r.offset + cut) % r.length) + r.length) % r.length;
    r.start += cut;
    r.loopLength = visible > r.length ? visible : 0;
    if (r.loopLength === 0) r.length = visible;
    return r;
  }
  r.start += cut;
  r.offset += cut;
  r.length -= cut;
  return r;
}

/** Notes of a MIDI region as they sound on the timeline, with loops unrolled. Ticks are absolute. */
export function* playedNotes(r: MidiRegion): Generator<{ note: Note; start: number; end: number }> {
  const visible = visibleLength(r);
  const end = r.start + visible;
  for (let pass = 0; pass * r.length < visible; pass++) {
    const passStart = r.start + pass * r.length;
    const passEnd = Math.min(end, passStart + r.length);
    for (const note of r.notes) {
      // Looping repeats the region's own content window [offset, offset + length).
      const rel = note.tick - r.offset;
      if (rel < 0 || rel >= r.length) continue;
      const start = passStart + rel;
      if (start >= passEnd) continue;
      yield { note, start, end: Math.min(start + note.length, passEnd) };
    }
  }
}
