import { PPQ } from '@gbr/shared';
import { describe, expect, it } from 'vitest';
import {
  History, type MidiRegion, addTrack, commitRecording, createEmptyMidiRegion, createProject, deleteTake, deleteUnusedTakes, findRegion,
  parseProject, selectTake, serializeProject, setNotes, trackEvents,
} from './index';

const BAR = PPQ * 4;
const pass = (...ticks: number[]) => ({ notes: ticks.map((tick, i) => ({ tick, length: PPQ / 2, pitch: 60 + i, velocity: 90 })), controllers: [] });

function setup() {
  const p = createProject();
  const t = addTrack(p, 'instrument');
  return { p, t };
}

describe('recording', () => {
  it('creates a region from the bar where recording started', () => {
    const { p, t } = setup();
    const id = commitRecording(p, t.id, BAR, BAR * 3, [pass(BAR + 100, BAR * 2)])!;
    const r = findRegion(p, id)!.region as MidiRegion;
    expect([r.start, r.length]).toEqual([BAR, BAR * 2]);
    expect(r.notes.map((n) => n.tick)).toEqual([100, BAR]);
  });

  it('creates nothing for an empty recording', () => {
    const { p, t } = setup();
    expect(commitRecording(p, t.id, 0, BAR, [{ notes: [], controllers: [] }])).toBeNull();
    expect(t.regions).toEqual([]);
  });

  it('merges into and extends an existing region (cycle off)', () => {
    const { p, t } = setup();
    const existing = createEmptyMidiRegion(p, t.id, BAR * 2, BAR)!;
    existing.notes = [{ id: 'a', tick: 0, length: PPQ, pitch: 48, velocity: 100 }];
    const id = commitRecording(p, t.id, BAR, BAR * 4, [pass(BAR + 10, BAR * 3 + 10)]);
    expect(id).toBe(existing.id);
    expect(t.regions).toHaveLength(1);
    const r = t.regions[0] as MidiRegion;
    expect([r.start, r.length]).toEqual([BAR, BAR * 3]);
    // Existing note keeps its timeline position (bar 3).
    const ons = Array.from(trackEvents(p, t)).filter((_, i) => i % 4 === 0);
    expect(ons.filter((_, i) => i % 2 === 0).sort((a, b) => a - b)).toEqual([BAR + 10, BAR * 2, BAR * 3 + 10]);
  });

  it('keeps cycle passes as takes and switches between them', () => {
    const { p, t } = setup();
    const id = commitRecording(p, t.id, 0, BAR, [pass(0), pass(PPQ), pass(PPQ * 2)], { takes: true })!;
    const r = () => findRegion(p, id)!.region as MidiRegion;
    expect(r().takes).toHaveLength(3);
    expect(r().activeTake).toBe(2);
    expect(r().notes.map((n) => n.tick)).toEqual([PPQ * 2]);
    selectTake(p, id, 0);
    expect(r().notes.map((n) => n.tick)).toEqual([0]);
    // Editing notes edits the active take.
    setNotes(p, id, [{ id: 'x', tick: 5, length: 10, pitch: 70, velocity: 80 }]);
    selectTake(p, id, 1);
    selectTake(p, id, 0);
    expect(r().notes.map((n) => n.pitch)).toEqual([70]);
    deleteTake(p, id, 0);
    expect(r().takes).toHaveLength(2);
    deleteUnusedTakes(p);
    expect(r().takes).toBeUndefined();
  });

  it('merges cycle passes into one region in merge mode', () => {
    const { p, t } = setup();
    const id = commitRecording(p, t.id, 0, BAR, [pass(0), pass(PPQ)], { takes: false })!;
    const r = findRegion(p, id)!.region as MidiRegion;
    expect(r.takes).toBeUndefined();
    expect(r.notes.map((n) => n.tick)).toEqual([0, PPQ]);
  });

  it('works inside the undo history and survives a save', () => {
    const h = new History(createProject());
    const trackId = h.apply('t', (d) => addTrack(d, 'instrument').id);
    const id = h.apply('Record', (d) => commitRecording(d, trackId, 0, BAR, [pass(0), pass(PPQ)], { takes: true }));
    const again = parseProject(serializeProject(h.doc));
    expect((findRegion(again, id!)!.region as MidiRegion).takes).toHaveLength(2);
    h.undo();
    expect(h.doc.tracks[0]!.regions).toEqual([]);
  });
});

describe('audio recording', () => {
  const audioProject = () => {
    const p = createProject();
    const track = addTrack(p, 'audio', { name: 'Vocals' });
    return { p, track };
  };

  it('places one take as a plain region with the latency hidden at its start', async () => {
    const { commitAudioRecording } = await import('./recording');
    const { p, track } = audioProject();
    const id = commitAudioRecording(p, track.id, [{ fileId: 'Vocals#1.wav', start: 3840, offset: 25, length: 7680 }], 120)!;
    const r = track.regions[0]!;
    expect(r.id).toBe(id);
    expect(r).toMatchObject({ kind: 'audio', start: 3840, length: 7680, offset: 25, fileId: 'Vocals#1.wav', name: 'Vocals', imported: false });
    expect(r.kind === 'audio' && r.takes).toBeUndefined();
  });

  it('makes a take folder from cycle passes, switches, deletes and unpacks takes', async () => {
    const { commitAudioRecording, selectTake, deleteTake, unpackTakes } = await import('./recording');
    const { p, track } = audioProject();
    const takes = [1, 2, 3].map((n) => ({ fileId: `Vocals#${n}.wav`, start: 0, offset: 10, length: 3840 }));
    const id = commitAudioRecording(p, track.id, takes, 120)!;
    const r = () => track.regions[0]! as Extract<(typeof track.regions)[number], { kind: 'audio' }>;
    expect(r().fileId).toBe('Vocals#3.wav');
    expect(r().activeTake).toBe(2);
    selectTake(p, id, 0);
    expect(r().fileId).toBe('Vocals#1.wav');
    deleteTake(p, id, 0);
    expect(r().takes!.map((t) => t.fileId)).toEqual(['Vocals#2.wav', 'Vocals#3.wav']);
    expect(r().fileId).toBe('Vocals#2.wav');
    const ids = unpackTakes(p, id);
    expect(ids).toHaveLength(1);
    expect(p.tracks).toHaveLength(2);
    expect(p.tracks[1]!.regions[0]).toMatchObject({ kind: 'audio', fileId: 'Vocals#3.wav' });
    expect(r().takes).toBeUndefined();
  });

  it('recording over existing audio trims it non-destructively', async () => {
    const { commitAudioRecording } = await import('./recording');
    const { p, track } = audioProject();
    commitAudioRecording(p, track.id, [{ fileId: 'a.wav', start: 0, offset: 0, length: 7680 }], 120);
    commitAudioRecording(p, track.id, [{ fileId: 'b.wav', start: 3840, offset: 0, length: 1920 }], 120);
    const regions = track.regions.map((x) => [x.start, x.length, x.kind === 'audio' ? x.fileId : '', x.offset]);
    expect(regions).toEqual([
      [0, 3840, 'a.wav', 0],
      [3840, 1920, 'b.wav', 0],
      [5760, 1920, 'a.wav', 5760],
    ]);
  });
});

describe('recorded take placement', () => {
  it('starts the region where recording started and hides the round-trip latency at the head of the file', async () => {
    const { placeRecordedTake } = await import('./recording');
    const at120 = (sec: number) => sec * 1920; // 120 BPM: 1920 ticks per second
    // Recording began at 2 s (bar 2); 10 ms of round-trip latency; one second captured.
    expect(placeRecordedTake(at120, 88200, 44100, 441, 44100)).toEqual({ start: 3840, offset: 19, length: 1900 });
    expect(placeRecordedTake(at120, 88200, 44100, 0, 44100)).toEqual({ start: 3840, offset: 0, length: 1920 });
  });
});
