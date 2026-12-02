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
