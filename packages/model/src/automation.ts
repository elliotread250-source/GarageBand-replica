import { clone } from './clone';
import { newId } from './ids';
import { clearRange, findTrack, regionEnd, sortRegions, trimLeft, trimRight } from './regions';
import type { AutomationLane, AutomationPoint, Project, Region, Track } from './schema';

/**
 * Automation and global-track operations (spec 18, 19): automation points per track and master, the master
 * fade-out, arrangement sections (move, copy, delete with everything in them), tempo and transposition points.
 */

export const MASTER_OWNER = 'master';

/** Value range and default of an automation parameter id (volume dB, pan, sends; others are 0..1 or given). */
export function automationRange(param: string): { min: number; max: number; def: number } {
  if (param === 'volume') return { min: -96, max: 6, def: 0 };
  if (param === 'pan') return { min: -64, max: 63, def: 0 };
  return { min: 0, max: 1, def: 0 };
}

function lanesOf(p: Project, owner: string): AutomationLane[] | null {
  if (owner === MASTER_OWNER) return p.master.automation;
  const track = findTrack(p, owner);
  return track && !track.locked ? track.automation : null;
}

/** The lane for a parameter, created when `create` is set. */
export function automationLane(p: Project, owner: string, param: string, create = false): AutomationLane | null {
  const lanes = lanesOf(p, owner);
  if (!lanes) return null;
  let lane = lanes.find((l) => l.param === param) ?? null;
  if (!lane && create) {
    lane = { param, points: [] };
    lanes.push(lane);
  }
  return lane;
}

const sortPoints = (lane: AutomationLane) => lane.points.sort((a, b) => a.tick - b.tick);

/** Adds a point (replacing one at the same tick) and returns its index. */
export function addAutomationPoint(p: Project, owner: string, param: string, tick: number, value: number, curve = 0): number {
  const lane = automationLane(p, owner, param, true);
  if (!lane) return -1;
  const t = Math.max(0, Math.round(tick));
  const { min, max } = automationRange(param);
  const v = Math.max(min, Math.min(max, value));
  const existing = lane.points.findIndex((pt) => pt.tick === t);
  if (existing >= 0) lane.points[existing] = { tick: t, value: v, curve: lane.points[existing]!.curve };
  else lane.points.push({ tick: t, value: v, curve: Math.max(-1, Math.min(1, curve)) });
  sortPoints(lane);
  if (owner !== MASTER_OWNER) {
    const track = findTrack(p, owner);
    if (track) track.automationOn = true;
  }
  return lane.points.findIndex((pt) => pt.tick === t);
}

/** Replaces a lane's points (used by drags: the caller computes the new points). */
export function setAutomationPoints(p: Project, owner: string, param: string, points: readonly AutomationPoint[]): void {
  const lane = automationLane(p, owner, param, true);
  if (!lane) return;
  const { min, max } = automationRange(param);
  lane.points = points
    .map((pt) => ({ tick: Math.max(0, Math.round(pt.tick)), value: Math.max(min, Math.min(max, pt.value)), curve: Math.max(-1, Math.min(1, pt.curve)) }))
    .sort((a, b) => a.tick - b.tick);
}

export function deleteAutomationPoints(p: Project, owner: string, param: string, ticks: readonly number[]): void {
  const lane = automationLane(p, owner, param);
  if (!lane) return;
  const doomed = new Set(ticks);
  lane.points = lane.points.filter((pt) => !doomed.has(pt.tick));
}

/** Pastes copied points (ticks relative to the first) at `tick`, replacing points in the pasted span. */
export function pasteAutomationPoints(p: Project, owner: string, param: string, tick: number, points: readonly AutomationPoint[]): void {
  const lane = automationLane(p, owner, param, true);
  if (!lane || points.length === 0) return;
  const first = points[0]!.tick;
  const span = points[points.length - 1]!.tick - first;
  const at = Math.max(0, Math.round(tick));
  lane.points = lane.points.filter((pt) => pt.tick < at || pt.tick > at + span);
  for (const pt of points) lane.points.push({ ...pt, tick: at + pt.tick - first });
  sortPoints(lane);
}

/**
 * Mix > Create Volume Fade-Out on Main Output: the master volume holds at its level until `lengthTicks` before
 * `endTick`, then falls to silence along a gentle curve.
 */
export function createFadeOut(p: Project, endTick: number, lengthTicks: number): void {
  const start = Math.max(0, Math.round(endTick - lengthTicks));
  const lane = automationLane(p, MASTER_OWNER, 'volume', true)!;
  const level = p.master.volumeDb;
  lane.points = lane.points.filter((pt) => pt.tick < start);
  lane.points.push({ tick: start, value: level, curve: -0.3 }, { tick: Math.round(endTick), value: -96, curve: 0 });
  sortPoints(lane);
}

// ---------------------------------------------------------------- arrangement

const sortMarkers = (p: Project) => p.globals.arrangement.sort((a, b) => a.start - b.start);

/** Adds an arrangement marker after the last one (or at `start`), eight bars long by default. */
export function addArrangementMarker(p: Project, name: string, start: number, length: number): string {
  const id = newId('m');
  p.globals.arrangement.push({ id, name, start: Math.max(0, Math.round(start)), length: Math.max(1, Math.round(length)), color: p.globals.arrangement.length % 24 });
  sortMarkers(p);
  return id;
}

export function renameMarker(p: Project, id: string, name: string): void {
  const m = p.globals.arrangement.find((x) => x.id === id);
  if (m) m.name = name.slice(0, 100);
}

export function resizeMarker(p: Project, id: string, length: number): void {
  const m = p.globals.arrangement.find((x) => x.id === id);
  if (m) m.length = Math.max(1, Math.round(length));
}

/** Cuts every region on every track at `tick`, so sections can move whole. */
function splitAllAt(p: Project, tick: number): void {
  for (const track of p.tracks) {
    const next: Region[] = [];
    for (const r of track.regions) {
      if (r.start < tick && regionEnd(r) > tick) {
        const right = { ...clone(r), id: newId('r') } as Region;
        next.push(trimRight(r, tick), trimLeft(right, tick));
      } else next.push(r);
    }
    track.regions = next;
  }
}

/** Moves everything from `from` on (regions, automation, markers) by `delta` ticks. */
function shiftFrom(p: Project, from: number, delta: number): void {
  for (const track of p.tracks) {
    for (const r of track.regions) if (r.start >= from) r.start += delta;
    for (const lane of track.automation) for (const pt of lane.points) if (pt.tick >= from) pt.tick += delta;
  }
  for (const lane of p.master.automation) for (const pt of lane.points) if (pt.tick >= from) pt.tick += delta;
  for (const m of p.globals.arrangement) if (m.start >= from) m.start += delta;
}

/** Takes a section's content out of the song (regions and automation), returning it relative to the section start. */
function takeSection(p: Project, start: number, end: number): { trackId: string; regions: Region[]; automation: { param: string; points: AutomationPoint[] }[] }[] {
  splitAllAt(p, start);
  splitAllAt(p, end);
  return p.tracks.map((track) => {
    const regions = track.regions.filter((r) => r.start >= start && r.start < end).map((r) => ({ ...clone(r), start: r.start - start }));
    track.regions = track.regions.filter((r) => !(r.start >= start && r.start < end));
    const automation = track.automation.map((lane) => {
      const pts = lane.points.filter((pt) => pt.tick >= start && pt.tick < end).map((pt) => ({ ...pt, tick: pt.tick - start }));
      lane.points = lane.points.filter((pt) => !(pt.tick >= start && pt.tick < end));
      return { param: lane.param, points: pts };
    });
    return { trackId: track.id, regions, automation };
  });
}

function putSection(p: Project, at: number, content: ReturnType<typeof takeSection>): void {
  for (const part of content) {
    const track = p.tracks.find((t) => t.id === part.trackId) as Track | undefined;
    if (!track) continue;
    for (const r of part.regions) track.regions.push({ ...r, start: r.start + at });
    for (const a of part.automation) {
      let lane = track.automation.find((l) => l.param === a.param);
      if (!lane) {
        lane = { param: a.param, points: [] };
        track.automation.push(lane);
      }
      lane.points.push(...a.points.map((pt) => ({ ...pt, tick: pt.tick + at })));
      lane.points.sort((x, y) => x.tick - y.tick);
    }
    sortRegions(track);
  }
}

/** Deletes a section and everything in it; what follows moves left to close the gap. */
export function deleteSection(p: Project, id: string): void {
  const m = p.globals.arrangement.find((x) => x.id === id);
  if (!m) return;
  const end = m.start + m.length;
  takeSection(p, m.start, end);
  p.globals.arrangement = p.globals.arrangement.filter((x) => x.id !== id);
  shiftFrom(p, end, -m.length);
  sortMarkers(p);
}

/**
 * Moves a section, with everything in it, so it starts at `to` (snapped by the caller to a marker boundary):
 * the section is taken out (closing its gap), a gap is opened at the target and the content placed there.
 */
export function moveSection(p: Project, id: string, to: number): void {
  const m = p.globals.arrangement.find((x) => x.id === id);
  if (!m) return;
  const start = m.start;
  const len = m.length;
  const content = takeSection(p, start, start + len);
  p.globals.arrangement = p.globals.arrangement.filter((x) => x.id !== id);
  shiftFrom(p, start + len, -len);
  // Where `to` was measured with the section still in place, later positions moved left by its length.
  const target = Math.max(0, to > start ? to - len : to);
  splitAllAt(p, target);
  shiftFrom(p, target, len);
  putSection(p, target, content);
  p.globals.arrangement.push({ ...m, start: target });
  sortMarkers(p);
}

/** Copies a section (Alt-drag) to `to`, opening a gap there; the original stays. */
export function copySection(p: Project, id: string, to: number): string | null {
  const m = p.globals.arrangement.find((x) => x.id === id);
  if (!m) return null;
  const content = takeSection(p, m.start, m.start + m.length);
  putSection(p, m.start, content);
  const target = Math.max(0, Math.round(to));
  splitAllAt(p, target);
  shiftFrom(p, target, m.length);
  const copy = structuredClone(content).map((part) => ({ ...part, regions: part.regions.map((r) => ({ ...r, id: newId('r') })) }));
  putSection(p, target, copy);
  const newId_ = newId('m');
  p.globals.arrangement.push({ ...m, id: newId_, start: target });
  sortMarkers(p);
  for (const track of p.tracks) clearOverlaps(track);
  return newId_;
}

function clearOverlaps(track: Track): void {
  sortRegions(track);
  for (const r of [...track.regions]) clearRange(track, r.start, regionEnd(r), new Set([r.id]), () => newId('r'));
}

// ---------------------------------------------------------------- tempo and transposition

/** Adds a tempo change (or moves one already at that tick). The point at tick 0 always stays. */
export function setTempoPoint(p: Project, tick: number, bpm: number, ramp = false): void {
  const t = Math.max(0, Math.round(tick));
  const v = Math.max(5, Math.min(990, Math.round(bpm * 100) / 100));
  const at = p.tempo.find((pt) => pt.tick === t);
  if (at) {
    at.bpm = v;
    at.ramp = ramp;
  } else p.tempo.push({ tick: t, bpm: v, ramp });
  p.tempo.sort((a, b) => a.tick - b.tick);
}

export function deleteTempoPoint(p: Project, tick: number): void {
  if (tick === 0) return;
  p.tempo = p.tempo.filter((pt) => pt.tick !== tick);
}

/** Moves a tempo point to another tick (never past its neighbours, never off tick 0 for the first). */
export function moveTempoPoint(p: Project, fromTick: number, toTick: number, bpm: number): void {
  const i = p.tempo.findIndex((pt) => pt.tick === fromTick);
  if (i < 0) return;
  const lo = i === 0 ? 0 : p.tempo[i - 1]!.tick + 1;
  const hi = i === p.tempo.length - 1 ? Number.MAX_SAFE_INTEGER : p.tempo[i + 1]!.tick - 1;
  const pt = p.tempo[i]!;
  pt.tick = i === 0 ? 0 : Math.max(lo, Math.min(hi, Math.round(toTick)));
  pt.bpm = Math.max(5, Math.min(990, Math.round(bpm * 100) / 100));
}

export function setTranspositionPoint(p: Project, tick: number, semitones: number): void {
  const t = Math.max(0, Math.round(tick));
  const v = Math.max(-12, Math.min(12, Math.round(semitones)));
  const at = p.globals.transposition.find((pt) => pt.tick === t);
  if (at) at.semitones = v;
  else p.globals.transposition.push({ tick: t, semitones: v });
  p.globals.transposition.sort((a, b) => a.tick - b.tick);
}

export function deleteTranspositionPoint(p: Project, tick: number): void {
  p.globals.transposition = p.globals.transposition.filter((pt) => pt.tick !== tick);
}

/**
 * Mix > Move Automation with Regions: the points under each region go where the region goes (same parameter on
 * the target track). Call before moving the regions, with the same delta.
 */
export function moveRegionAutomation(p: Project, ids: readonly string[], delta: number, trackDelta = 0, copy = false): void {
  for (const id of ids) {
    const trackIndex = p.tracks.findIndex((t) => t.regions.some((r) => r.id === id));
    if (trackIndex < 0) continue;
    const from = p.tracks[trackIndex]!;
    const to = p.tracks[Math.max(0, Math.min(p.tracks.length - 1, trackIndex + trackDelta))]!;
    if (from.locked || to.locked) continue;
    const r = from.regions.find((x) => x.id === id)!;
    const start = r.start;
    const end = regionEnd(r);
    for (const lane of from.automation) {
      const inside = lane.points.filter((pt) => pt.tick >= start && pt.tick < end);
      if (inside.length === 0) continue;
      if (!copy) lane.points = lane.points.filter((pt) => !(pt.tick >= start && pt.tick < end));
      let target = to.automation.find((l) => l.param === lane.param);
      if (!target) {
        target = { param: lane.param, points: [] };
        to.automation.push(target);
      }
      const moved = inside.map((pt) => ({ ...pt, tick: Math.max(0, pt.tick + delta) }));
      const ticks = new Set(moved.map((pt) => pt.tick));
      target.points = [...target.points.filter((pt) => !ticks.has(pt.tick)), ...moved].sort((a, b) => a.tick - b.tick);
    }
  }
}

/**
 * Edit > Cut Section: removes a span of the song (regions, automation, markers, tempo and transposition points
 * inside it) and closes the gap, so everything after moves left.
 */
export function cutTimeRange(p: Project, start: number, end: number): void {
  const s = Math.max(0, Math.round(Math.min(start, end)));
  const e = Math.round(Math.max(start, end));
  const len = e - s;
  if (len <= 0) return;
  takeSection(p, s, e);
  p.globals.arrangement = p.globals.arrangement.flatMap((m) => {
    const mEnd = m.start + m.length;
    if (m.start >= s && mEnd <= e) return [];
    if (m.start < s && mEnd > s) m.length -= Math.min(mEnd, e) - s;
    else if (m.start >= s && m.start < e) {
      m.length = mEnd - e;
      m.start = e;
    }
    return [m];
  });
  shiftFrom(p, e, -len);
  const keep = <T extends { tick: number }>(pts: T[]) => pts.filter((pt) => pt.tick === 0 || pt.tick < s || pt.tick >= e).map((pt) => (pt.tick >= e ? { ...pt, tick: pt.tick - len } : pt));
  p.tempo = keep(p.tempo);
  p.globals.transposition = keep(p.globals.transposition);
  sortMarkers(p);
}
