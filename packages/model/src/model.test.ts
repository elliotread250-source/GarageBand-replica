import { EV, PPQ } from '@gbr/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  History, InvalidProjectError, NewerVersionError, type MidiRegion, type Note, type Project, TrackLimitError,
  addRegion, addTrack, createEmptyMidiRegion, createMidiRegion, createProject, deleteAndMove, deleteTracks, duplicateTrack,
  findRegion, joinMidiRegions, moveRegions, moveTrack, notesCross, parseProject, quantizeTick, regionEnd, resizeRegion,
  serializeProject, setIdGenerator, setLoopEnd, setNotes, setRegions, setTempo, splitRegions, toggleLoop, trackEvents,
} from './index';

const BAR = PPQ * 4;
let restore: () => void;
beforeEach(() => {
  let n = 0;
  restore = setIdGenerator(() => String(++n));
});
afterEach(() => restore());

function note(tick: number, pitch = 60, length = PPQ, velocity = 100): Note {
  return { id: `n${tick}-${pitch}`, tick, length, pitch, velocity };
}

function projectWithRegion(notes: Note[] = [note(0), note(PPQ * 2)]): { p: Project; trackId: string; region: MidiRegion } {
  const p = createProject({ now: new Date(0) });
  const track = addTrack(p, 'instrument');
  const region = createEmptyMidiRegion(p, track.id, 0, BAR)!;
  region.notes = notes;
  return { p, trackId: track.id, region };
}

/** Decodes a packed event list into readable tuples. */
function decode(events: Int32Array): [number, string, number, number][] {
  const names = ['on', 'off', 'cc', 'bend', 'pressure'];
  const out: [number, string, number, number][] = [];
  for (let i = 0; i < events.length; i += 4) out.push([events[i]!, names[events[i + 1]!]!, events[i + 2]!, events[i + 3]!]);
  return out;
}

describe('tracks', () => {
  it('adds tracks with unique names and selects the new one', () => {
    const p = createProject();
    const a = addTrack(p, 'instrument');
    const b = addTrack(p, 'instrument');
    const c = addTrack(p, 'audio');
    expect([a.name, b.name, c.name]).toEqual(['Software Instrument', 'Software Instrument 2', 'Audio']);
    expect(p.ui.selectedTrackId).toBe(c.id);
  });

  it('stops at 255 tracks', () => {
    const p = createProject();
    for (let i = 0; i < 255; i++) addTrack(p, 'instrument');
    expect(() => addTrack(p, 'instrument')).toThrow(TrackLimitError);
    expect(() => addTrack(p, 'audio')).toThrow('Maximum number of tracks reached');
  });

  it('duplicates settings but not regions, directly below', () => {
    const { p, trackId } = projectWithRegion();
    p.tracks[0]!.volumeDb = -6;
    addTrack(p, 'audio');
    const copy = duplicateTrack(p, trackId)!;
    expect(p.tracks.map((t) => t.id)).toEqual([trackId, copy.id, p.tracks[2]!.id]);
    expect(copy.volumeDb).toBe(-6);
    expect(copy.regions).toEqual([]);
    expect(copy.name).toBe('Software Instrument 2');
  });

  it('reorders and deletes, moving the selection to a neighbour', () => {
    const p = createProject();
    const [a, b, c] = [addTrack(p, 'instrument'), addTrack(p, 'instrument'), addTrack(p, 'instrument')];
    moveTrack(p, c.id, 0);
    expect(p.tracks.map((t) => t.id)).toEqual([c.id, a.id, b.id]);
    p.ui.selectedTrackId = a.id;
    deleteTracks(p, [a.id]);
    expect(p.ui.selectedTrackId).toBe(b.id);
  });
});

describe('regions', () => {
  it('replaces covered material when regions overlap', () => {
    const p = createProject();
    const t = addTrack(p, 'instrument');
    const old = createEmptyMidiRegion(p, t.id, 0, BAR * 4)!;
    createEmptyMidiRegion(p, t.id, BAR, BAR)!;
    // The old region is split around the new one: bar 1 and bars 3-4 remain.
    expect(t.regions.map((r) => [r.start, regionEnd(r)])).toEqual([[0, BAR], [BAR, BAR * 2], [BAR * 2, BAR * 4]]);
    expect(t.regions[0]!.id).toBe(old.id);
    expect(t.regions[2]!.offset).toBe(BAR * 2);
  });

  it('refuses regions of the wrong kind for the track', () => {
    const p = createProject();
    const audio = addTrack(p, 'audio');
    expect(addRegion(p, audio.id, createMidiRegion(0, BAR))).toBeNull();
    expect(createEmptyMidiRegion(p, audio.id, 0, BAR)).toBeNull();
  });

  it('moves, copies and moves between tracks of the same type', () => {
    const { p, trackId, region } = projectWithRegion();
    const second = addTrack(p, 'instrument');
    const audio = addTrack(p, 'audio');
    moveRegions(p, [region.id], { delta: BAR });
    expect(findRegion(p, region.id)!.region.start).toBe(BAR);
    const [copyId] = moveRegions(p, [region.id], { delta: BAR, copy: true });
    expect(p.tracks[0]!.regions.map((r) => r.start)).toEqual([BAR, BAR * 2]);
    moveRegions(p, [copyId!], { delta: 0, trackDelta: 1 });
    expect(findRegion(p, copyId!)!.track.id).toBe(second.id);
    // Audio tracks cannot take MIDI regions: the region stays where it was.
    moveRegions(p, [copyId!], { delta: 0, trackDelta: 1 });
    expect(findRegion(p, copyId!)!.track.id).toBe(second.id);
    expect(audio.regions).toEqual([]);
    // Never before the project start.
    moveRegions(p, [region.id], { delta: -BAR * 10 });
    expect(findRegion(p, region.id)!.region.start).toBe(0);
    expect(trackId).toBe(p.tracks[0]!.id);
  });

  it('moving a group does not let its members trim each other', () => {
    const p = createProject();
    const t = addTrack(p, 'instrument');
    const a = createEmptyMidiRegion(p, t.id, 0, BAR)!;
    const b = createEmptyMidiRegion(p, t.id, BAR, BAR)!;
    moveRegions(p, [a.id, b.id], { delta: BAR / 2 });
    expect(t.regions.map((r) => [r.start, r.length])).toEqual([[BAR / 2, BAR], [BAR * 1.5, BAR]]);
  });

  it('trims either edge non-destructively and reveals hidden notes again', () => {
    const { p, region, trackId } = projectWithRegion();
    resizeRegion(p, region.id, 'start', PPQ);
    let r = findRegion(p, region.id)!.region as MidiRegion;
    expect([r.start, r.offset, r.length]).toEqual([PPQ, PPQ, BAR - PPQ]);
    expect(decode(trackEvents(p, p.tracks[0]!)).filter((e) => e[1] === 'on').map((e) => e[0])).toEqual([PPQ * 2]);
    resizeRegion(p, region.id, 'start', 0);
    r = findRegion(p, region.id)!.region as MidiRegion;
    expect([r.start, r.offset, r.length]).toEqual([0, 0, BAR]);
    // MIDI regions can grow to the left beyond their content; notes keep their timeline position.
    moveRegions(p, [region.id], { delta: BAR });
    resizeRegion(p, region.id, 'start', PPQ * 2);
    expect(decode(trackEvents(p, p.tracks[0]!)).filter((e) => e[1] === 'on').map((e) => e[0])).toEqual([BAR, BAR + PPQ * 2]);
    resizeRegion(p, region.id, 'end', BAR + PPQ);
    expect(decode(trackEvents(p, p.tracks[0]!)).filter((e) => e[1] === 'on').map((e) => e[0])).toEqual([BAR]);
    expect(trackId).toBeTruthy();
  });

  it('loops content and plays every repetition', () => {
    const { p, region } = projectWithRegion([note(0, 60, PPQ / 2)]);
    setLoopEnd(p, region.id, BAR * 3 + PPQ);
    const ons = decode(trackEvents(p, p.tracks[0]!)).filter((e) => e[1] === 'on').map((e) => e[0]);
    expect(ons).toEqual([0, BAR, BAR * 2, BAR * 3]);
    expect(regionEnd(findRegion(p, region.id)!.region)).toBe(BAR * 3 + PPQ);
  });

  it('L loops to the next region or toggles off', () => {
    const p = createProject();
    const t = addTrack(p, 'instrument');
    const a = createEmptyMidiRegion(p, t.id, 0, BAR)!;
    createEmptyMidiRegion(p, t.id, BAR * 5, BAR)!;
    toggleLoop(p, [a.id], BAR * 8);
    expect(findRegion(p, a.id)!.region.loopLength).toBe(BAR * 5);
    toggleLoop(p, [a.id], BAR * 8);
    expect(findRegion(p, a.id)!.region.loopLength).toBe(0);
  });

  it('splits with keep, shorten and split policies for crossing notes', () => {
    for (const [policy, left, right] of [
      ['keep', [[0, PPQ * 2]], []],
      ['shorten', [[0, PPQ]], []],
      ['split', [[0, PPQ]], [[0, PPQ]]],
    ] as const) {
      const { p, region } = projectWithRegion([note(0, 60, PPQ * 2)]);
      expect(notesCross(region, PPQ)).toBe(true);
      const [rightId] = splitRegions(p, [region.id], PPQ, policy);
      const l = findRegion(p, region.id)!.region as MidiRegion;
      const r = findRegion(p, rightId!)!.region as MidiRegion;
      expect([l.start, l.length, r.start, regionEnd(r)]).toEqual([0, PPQ, PPQ, BAR]);
      expect(l.notes.map((n) => [n.tick, n.length])).toEqual(left);
      expect(r.notes.map((n) => [n.tick - r.offset, n.length])).toEqual(right);
    }
  });

  it('splits a looped region by unrolling it first', () => {
    const { p, region } = projectWithRegion([note(0, 60, PPQ / 2)]);
    setLoopEnd(p, region.id, BAR * 2);
    const before = decode(trackEvents(p, p.tracks[0]!));
    splitRegions(p, [region.id], BAR + PPQ);
    expect(decode(trackEvents(p, p.tracks[0]!))).toEqual(before);
    expect(p.tracks[0]!.regions).toHaveLength(2);
  });

  it('joins MIDI regions into one and keeps every note in place', () => {
    const p = createProject();
    const t = addTrack(p, 'instrument');
    const a = createEmptyMidiRegion(p, t.id, 0, BAR)!;
    const b = createEmptyMidiRegion(p, t.id, BAR * 2, BAR)!;
    a.notes = [note(0, 60)];
    b.notes = [note(PPQ, 64)];
    b.transpose = 12;
    const before = decode(trackEvents(p, t));
    const [joined] = joinMidiRegions(p, [a.id, b.id]);
    expect(t.regions).toHaveLength(1);
    const r = t.regions[0] as MidiRegion;
    expect(r.id).toBe(joined);
    expect([r.start, r.length]).toEqual([0, BAR * 3]);
    expect(decode(trackEvents(p, t))).toEqual(before);
  });

  it('delete and move closes the gap', () => {
    const p = createProject();
    const t = addTrack(p, 'instrument');
    createEmptyMidiRegion(p, t.id, 0, BAR);
    const b = createEmptyMidiRegion(p, t.id, BAR, BAR * 2)!;
    createEmptyMidiRegion(p, t.id, BAR * 4, BAR);
    deleteAndMove(p, [b.id]);
    expect(t.regions.map((r) => r.start)).toEqual([0, BAR * 2]);
  });

  it('locked tracks refuse edits', () => {
    const { p, region } = projectWithRegion();
    p.tracks[0]!.locked = true;
    moveRegions(p, [region.id], { delta: BAR });
    resizeRegion(p, region.id, 'end', BAR * 2);
    setRegions(p, [region.id], { name: 'x' });
    expect(findRegion(p, region.id)!.region).toMatchObject({ start: 0, length: BAR });
    expect(findRegion(p, region.id)!.region.name).not.toBe('x');
  });
});

describe('events', () => {
  it('applies transpose, velocity offset, mute and region-end truncation', () => {
    const { p, region } = projectWithRegion([note(0, 60, BAR * 2, 120)]);
    setRegions(p, [region.id], { transpose: 12, velocityOffset: 20 });
    expect(decode(trackEvents(p, p.tracks[0]!))).toEqual([[0, 'on', 72, 127], [BAR, 'off', 72, 0]]);
    setRegions(p, [region.id], { mute: true });
    expect(trackEvents(p, p.tracks[0]!).length).toBe(0);
  });

  it('puts note-offs before note-ons at the same tick', () => {
    const { p } = projectWithRegion([note(0, 60, PPQ), note(PPQ, 60, PPQ)]);
    expect(decode(trackEvents(p, p.tracks[0]!)).map((e) => e[1])).toEqual(['on', 'off', 'on', 'off']);
    expect(EV.noteOff).toBe(1);
  });

  it('follows the transposition track except on drum kits', () => {
    const { p } = projectWithRegion([note(0, 60)]);
    p.globals.transposition = [{ tick: 0, semitones: -2 }];
    expect(decode(trackEvents(p, p.tracks[0]!))[0]![2]).toBe(58);
    expect(decode(trackEvents(p, p.tracks[0]!, true))[0]![2]).toBe(60);
  });

  it('quantizes non-destructively with strength and swing', () => {
    expect(quantizeTick(250, { grid: '1/16', strength: 100 })).toBe(240);
    expect(quantizeTick(250, { grid: '1/16', strength: 50 })).toBe(245);
    expect(quantizeTick(250, { grid: 'off', strength: 100 })).toBe(250);
    expect(quantizeTick(330, { grid: '1/8T', strength: 100 })).toBe(320);
    // The second sixteenth of each pair is delayed by the swing amount.
    expect(quantizeTick(250, { grid: '1/16 swing heavy', strength: 100 })).toBe(312);
    const { p, region } = projectWithRegion([note(250)]);
    setRegions(p, [region.id], { quantize: { grid: '1/16', strength: 100 } });
    expect(decode(trackEvents(p, p.tracks[0]!))[0]![0]).toBe(240);
    expect((findRegion(p, region.id)!.region as MidiRegion).notes[0]!.tick).toBe(250);
  });

  it('validates notes written by the editor', () => {
    const { p, region } = projectWithRegion([]);
    setNotes(p, region.id, [{ id: '', tick: -5, length: 0, pitch: 200, velocity: 0 }]);
    expect((findRegion(p, region.id)!.region as MidiRegion).notes[0]).toMatchObject({ tick: 0, length: 1, pitch: 127, velocity: 1 });
  });
});

describe('history', () => {
  it('undoes and redoes named steps', () => {
    const h = new History(createProject());
    h.apply('New Track', (d) => addTrack(d, 'instrument'));
    const trackId = h.doc.tracks[0]!.id;
    h.apply('Create Region', (d) => createEmptyMidiRegion(d, trackId, 0, BAR));
    expect(h.undoLabel).toBe('Create Region');
    h.undo();
    expect(h.doc.tracks[0]!.regions).toHaveLength(0);
    expect(h.redoLabel).toBe('Create Region');
    h.redo();
    expect(h.doc.tracks[0]!.regions).toHaveLength(1);
    h.undo();
    h.undo();
    expect(h.doc.tracks).toHaveLength(0);
    expect(h.undo()).toBe(false);
  });

  it('keeps old documents immutable', () => {
    const h = new History(createProject());
    const before = h.doc;
    h.apply('Tempo', (d) => setTempo(d, 90));
    expect(before.tempo[0]!.bpm).toBe(120);
    expect(h.doc.tempo[0]!.bpm).toBe(90);
    expect(Object.isFrozen(h.doc)).toBe(true);
  });

  it('coalesces one fader gesture into one undo step', () => {
    const h = new History(createProject());
    h.apply('New Track', (d) => addTrack(d, 'instrument'));
    const id = h.doc.tracks[0]!.id;
    for (const db of [-1, -2, -3, -4]) h.apply('Volume', (d) => { d.tracks[0]!.volumeDb = db; }, { coalesce: `vol:${id}` });
    expect(h.depth).toBe(2);
    h.undo();
    expect(h.doc.tracks[0]!.volumeDb).toBe(0);
    h.redo();
    h.endGesture();
    h.apply('Volume', (d) => { d.tracks[0]!.volumeDb = -10; }, { coalesce: `vol:${id}` });
    expect(h.depth).toBe(3);
  });

  it('silent view changes are kept in the document but are not undoable or edits', () => {
    const h = new History(createProject());
    h.apply('Zoom', (d) => { d.ui.zoom = 50; }, { silent: true });
    expect(h.doc.ui.zoom).toBe(50);
    expect(h.depth).toBe(0);
    expect(h.revision).toBe(0);
  });

  it('ignores changes that change nothing', () => {
    const h = new History(createProject());
    h.apply('Nothing', () => undefined);
    expect(h.depth).toBe(0);
    expect(h.revision).toBe(0);
  });
});

describe('operations inside the undo history (Immer drafts)', () => {
  it('copies, splits, joins, duplicates and trims overlaps without cloning errors', () => {
    const h = new History(createProject());
    h.apply('tracks', (d) => {
      addTrack(d, 'instrument');
      addTrack(d, 'instrument');
    });
    const [a, b] = h.doc.tracks.map((tr) => tr.id) as [string, string];
    const r = h.apply('region', (d) => createEmptyMidiRegion(d, a, 0, BAR * 4)!.id);
    h.apply('notes', (d) => setNotes(d, r, [note(0, 60, PPQ * 3), note(BAR * 2)]));
    const [copyId] = h.apply('copy', (d) => moveRegions(d, [r], { delta: 0, trackDelta: 1, copy: true }));
    expect(h.doc.tracks[1]!.regions.map((x) => x.id)).toEqual([copyId]);
    h.apply('overlap', (d) => createEmptyMidiRegion(d, a, BAR, BAR));
    expect(h.doc.tracks[0]!.regions).toHaveLength(3);
    const [right] = h.apply('split', (d) => splitRegions(d, [copyId!], PPQ, 'split'));
    h.apply('loop', (d) => setLoopEnd(d, right!, BAR * 6));
    h.apply('join', (d) => joinMidiRegions(d, [copyId!, right!]));
    expect(h.doc.tracks[1]!.regions).toHaveLength(1);
    h.apply('dup', (d) => duplicateTrack(d, b));
    expect(h.doc.tracks).toHaveLength(3);
    while (h.undo());
    expect(h.doc.tracks).toHaveLength(0);
  });
});

describe('file format', () => {
  it('round-trips a project through JSON', () => {
    const { p, region } = projectWithRegion();
    setLoopEnd(p, region.id, BAR * 2);
    p.notePad = 'Verse lyrics';
    const parsed = parseProject(serializeProject(p, new Date(1000)));
    expect(parsed.meta.modified).toBe(new Date(1000).toISOString());
    expect({ ...parsed, meta: p.meta }).toEqual(p);
  });

  it('refuses newer schema versions with a clear message', () => {
    const json = serializeProject(createProject()).replace('"schemaVersion": 1', '"schemaVersion": 99');
    expect(() => parseProject(json)).toThrow(NewerVersionError);
    expect(() => parseProject(json)).toThrow('newer version');
  });

  it('refuses damaged files with the failing field', () => {
    expect(() => parseProject('{ not json')).toThrow(InvalidProjectError);
    const p = createProject();
    const bad = JSON.parse(serializeProject(p));
    bad.tempo[0].bpm = 5000;
    expect(() => parseProject(JSON.stringify(bad))).toThrow(/tempo\.0\.bpm/);
  });
});

describe('audio segments', () => {
  it('turns audio regions into one segment per loop pass with offset, gain and reverse', async () => {
    const { audioSegments } = await import('./events');
    const p = createProject();
    const track = addTrack(p, 'audio');
    track.regions.push(
      { id: 'r1', kind: 'audio', name: 'Vox', start: 3840, length: 1920, offset: 480, loopLength: 4800, mute: false, fileId: 'Vox#1.wav', gainDb: -6, transpose: 0, followTempo: false, reverse: true, imported: false, sourceTempo: 120 },
      { id: 'r2', kind: 'audio', name: 'Muted', start: 0, length: 960, offset: 0, loopLength: 0, mute: true, fileId: 'x.wav', gainDb: 0, transpose: 0, followTempo: false, reverse: false, imported: true, sourceTempo: 120 },
    );
    const segs = audioSegments(track);
    expect(segs.map((s) => [s.start, s.end, s.origin])).toEqual([
      [3840, 5760, 3360],
      [5760, 7680, 5280],
      [7680, 8640, 7200],
    ]);
    expect(segs[0]!.gain).toBeCloseTo(0.501, 3);
    expect(segs.every((s) => s.reverse && s.clip === 'Vox#1.wav')).toBe(true);
    expect(audioSegments(track, (r) => `${r.fileId}@stretched`)[0]!.clip).toBe('Vox#1.wav@stretched');
  });
});

describe('audio range delete', () => {
  it('cuts a hole out of an audio region and keeps both sides aligned with the file', async () => {
    const { deleteRange } = await import('./ops');
    const p = createProject();
    const track = addTrack(p, 'audio');
    track.regions.push({ id: 'a', kind: 'audio', name: 'Vox', start: 0, length: 7680, offset: 0, loopLength: 0, mute: false, fileId: 'v.wav', gainDb: 0, transpose: 0, followTempo: false, reverse: false, imported: false, sourceTempo: 120 });
    const kept = deleteRange(p, 'a', 1920, 3840);
    expect(kept).toHaveLength(2);
    expect(track.regions.map((r) => [r.start, r.length, r.offset])).toEqual([
      [0, 1920, 0],
      [3840, 3840, 3840],
    ]);
    // Deleting from the start, or everything, works too.
    deleteRange(p, kept[1]!, 3840, 4800);
    expect(track.regions.map((r) => [r.start, r.length, r.offset])).toEqual([
      [0, 1920, 0],
      [4800, 2880, 4800],
    ]);
  });
});
