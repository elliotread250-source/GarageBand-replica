import { type AudioSegment, EV, EVENT_FIELDS, PPQ } from '@gbr/shared';
import { quantizeTick } from './quantize';
import { playedNotes, visibleLength } from './regions';
import type { AudioRegion, DrummerRegion, MidiRegion, Project, Track } from './schema';

/** Plays a drummer region: its notes in absolute ticks (supplied by the content package). */
export type DrummerPlayer = (region: DrummerRegion) => readonly { tick: number; length: number; pitch: number; velocity: number }[];

interface RawEvent {
  tick: number;
  kind: number;
  d1: number;
  d2: number;
}

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : Math.round(v);
}

function regionEvents(r: MidiRegion, out: RawEvent[], extraTranspose: number): void {
  for (const { note, start, end } of playedNotes(r)) {
    // Quantize relative to the content's own grid (pass start), so loops stay identical every pass.
    const passStart = start - ((start - r.start) % r.length);
    const qStart = r.quantize.grid === 'off' ? start : quantizeTick(start, r.quantize, passStart - (r.offset % r.length));
    const pitch = note.pitch + r.transpose + extraTranspose;
    if (pitch < 0 || pitch > 127) continue;
    const length = Math.max(1, end - start);
    out.push({ tick: qStart, kind: EV.noteOn, d1: pitch, d2: clampInt(note.velocity + r.velocityOffset, 1, 127) });
    out.push({ tick: qStart + length, kind: EV.noteOff, d1: pitch, d2: 0 });
  }
  const visible = visibleLength(r);
  for (let pass = 0; pass * r.length < visible; pass++) {
    for (const c of r.controllers) {
      const rel = c.tick - r.offset;
      if (rel < 0 || rel >= r.length) continue;
      const tick = r.start + pass * r.length + rel;
      if (tick >= r.start + visible) continue;
      if (c.controller === -1) out.push({ tick, kind: EV.pitchBend, d1: clampInt(c.value, 0, 16383), d2: 0 });
      else if (c.controller === -2) out.push({ tick, kind: EV.aftertouch, d1: clampInt(c.value, 0, 127), d2: 0 });
      else out.push({ tick, kind: EV.controlChange, d1: c.controller, d2: clampInt(c.value, 0, 127) });
    }
  }
}

/** Semitones from the transposition track in effect at `tick`. */
export function transpositionAt(project: Project, tick: number): number {
  let value = 0;
  for (const p of project.globals.transposition) if (p.tick <= tick) value = p.semitones;
  return value;
}

/**
 * Flattens one track's regions into the engine's packed event list
 * ([tick, kind, d1, d2] per event, sorted). Muted regions are skipped, loops
 * unrolled, transposition and velocity offsets applied, quantize applied
 * non-destructively. Drum tracks never follow the transposition track.
 */
export function trackEvents(project: Project, track: Track, isDrumKit = false, drummer?: DrummerPlayer, groove?: readonly number[]): Int32Array {
  const events: RawEvent[] = [];
  for (const r of track.regions) {
    if (r.mute) continue;
    if (r.kind === 'drummer') {
      for (const n of drummer?.(r) ?? []) {
        events.push({ tick: n.tick, kind: EV.noteOn, d1: n.pitch, d2: clampInt(n.velocity, 1, 127) });
        events.push({ tick: n.tick + Math.max(1, n.length), kind: EV.noteOff, d1: n.pitch, d2: 0 });
      }
      continue;
    }
    if (r.kind !== 'midi') continue;
    const transpose = isDrumKit ? 0 : transpositionAt(project, r.start);
    regionEvents(r, events, transpose);
  }
  // Same tick: note-offs first (so repeated notes retrigger), then controllers, then note-ons.
  const order = (k: number) => (k === EV.noteOff ? 0 : k === EV.noteOn ? 2 : 1);
  events.sort((a, b) => a.tick - b.tick || order(a.kind) - order(b.kind));
  if (groove && groove.length > 0) {
    matchGroove(events, groove);
    events.sort((a, b) => a.tick - b.tick || order(a.kind) - order(b.kind));
  }
  const packed = new Int32Array(events.length * EVENT_FIELDS);
  events.forEach((e, i) => {
    const o = i * EVENT_FIELDS;
    packed[o] = e.tick;
    packed[o + 1] = e.kind;
    packed[o + 2] = e.d1;
    packed[o + 3] = e.d2;
  });
  return packed;
}

/** Groove matching reaches a sixteenth either side. */
export const GROOVE_WINDOW = PPQ / 4;

/**
 * Moves each note start to the nearest groove hit within a sixteenth, and its end by the same amount, so a
 * track plays with the groove track's timing. Events must be sorted by tick.
 */
export function matchGroove(events: { tick: number; kind: number; d1: number }[], groove: readonly number[]): void {
  // Per pitch, the shifted start and the shift of each sounding note, oldest first.
  const open = new Map<number, { start: number; delta: number }[]>();
  for (const e of events) {
    if (e.kind === EV.noteOn) {
      const hit = nearest(groove, e.tick);
      const delta = hit !== null && Math.abs(hit - e.tick) <= GROOVE_WINDOW ? hit - e.tick : 0;
      e.tick += delta;
      const q = open.get(e.d1);
      if (q) q.push({ start: e.tick, delta });
      else open.set(e.d1, [{ start: e.tick, delta }]);
    } else if (e.kind === EV.noteOff) {
      const on = open.get(e.d1)?.shift();
      if (on) e.tick = Math.max(on.start + 1, e.tick + on.delta);
    }
  }
}

function nearest(sorted: readonly number[], tick: number): number | null {
  let lo = 0;
  let hi = sorted.length - 1;
  if (hi < 0) return null;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < tick) lo = mid + 1;
    else hi = mid;
  }
  const a = sorted[lo]!;
  const b = lo > 0 ? sorted[lo - 1]! : a;
  return Math.abs(b - tick) <= Math.abs(a - tick) ? b : a;
}

/**
 * One track's audio regions as timeline segments for the engine: one per loop pass,
 * muted regions skipped. `clipFor` picks the clip to play (the region's file, or a
 * stretched or pitched rendering of it); by default the file itself.
 */
export function audioSegments(track: Track, clipFor: (r: AudioRegion) => string = (r) => r.fileId): AudioSegment[] {
  const out: AudioSegment[] = [];
  for (const r of track.regions) {
    if (r.mute || r.kind !== 'audio') continue;
    const visible = visibleLength(r);
    const gain = 10 ** (r.gainDb / 20);
    const clip = clipFor(r);
    for (let pass = 0; pass * r.length < visible; pass++) {
      const start = r.start + pass * r.length;
      const end = Math.min(start + r.length, r.start + visible);
      out.push({ clip, start, end, origin: start - r.offset, gain, reverse: r.reverse, fadeIn: true, fadeOut: true });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
