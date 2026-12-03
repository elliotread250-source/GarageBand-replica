import { PPQ } from '@gbr/shared';
import { describe, expect, it } from 'vitest';
import {
  MASTER_OWNER, addArrangementMarker, addAutomationPoint, addTrack, automationLane, copySection, createFadeOut, createMidiRegion, createProject,
  deleteAutomationPoints, deleteSection, deleteTempoPoint, moveSection, moveTempoPoint, pasteAutomationPoints, projectSchema, setTempoPoint,
  setTranspositionPoint,
} from './index';

const BAR = PPQ * 4;

function song() {
  const p = createProject();
  p.tracks = [];
  const a = addTrack(p, 'instrument', { name: 'Keys' });
  const b = addTrack(p, 'instrument', { name: 'Bass' });
  // Three 4-bar sections: A (bars 1-4), B (5-8), C (9-12); each track has one region per section.
  ['A', 'B', 'C'].forEach((name, i) => {
    addArrangementMarker(p, name, i * 4 * BAR, 4 * BAR);
    for (const tr of [a, b]) {
      const r = createMidiRegion(i * 4 * BAR, 4 * BAR, `${tr.name} ${name}`);
      tr.regions.push(r);
    }
  });
  addAutomationPoint(p, a.id, 'volume', 4 * BAR + PPQ, -12);
  return { p, a, b };
}
const names = (p: ReturnType<typeof song>['p'], track = 0) => p.tracks[track]!.regions.map((r) => `${r.name}@${r.start / BAR}`);

describe('automation points', () => {
  it('adds, replaces, clamps, deletes and pastes points; turns the track automation on', () => {
    const { p, a } = song();
    a.automationOn = false;
    addAutomationPoint(p, a.id, 'pan', 0, 200);
    addAutomationPoint(p, a.id, 'pan', 0, -10);
    expect(automationLane(p, a.id, 'pan')!.points).toEqual([{ tick: 0, value: -10, curve: 0 }]);
    expect(a.automationOn).toBe(true);
    addAutomationPoint(p, a.id, 'volume', 2 * PPQ, 99);
    expect(automationLane(p, a.id, 'volume')!.points.map((x) => x.value)).toEqual([6, -12]);
    deleteAutomationPoints(p, a.id, 'volume', [2 * PPQ]);
    pasteAutomationPoints(p, a.id, 'pan', 10 * PPQ, [{ tick: 100, value: 5, curve: 0 }, { tick: 200, value: 6, curve: 0.5 }]);
    expect(automationLane(p, a.id, 'pan')!.points.map((x) => x.tick)).toEqual([0, 10 * PPQ, 10 * PPQ + 100]);
    expect(projectSchema.safeParse(p).success).toBe(true);
  });

  it('creates a master fade-out over the end of the song', () => {
    const { p } = song();
    createFadeOut(p, 12 * BAR, 2 * BAR);
    const lane = automationLane(p, MASTER_OWNER, 'volume')!;
    expect(lane.points.map((x) => [x.tick / BAR, x.value])).toEqual([[10, 0], [12, -96]]);
  });
});

describe('arrangement sections', () => {
  it('moves a section with its regions and automation, closing and opening gaps', () => {
    const { p } = song();
    const b = p.globals.arrangement.find((m) => m.name === 'B')!;
    moveSection(p, b.id, 0);
    expect(p.globals.arrangement.map((m) => `${m.name}@${m.start / BAR}`)).toEqual(['B@0', 'A@4', 'C@8']);
    expect(names(p)).toEqual(['Keys B@0', 'Keys A@4', 'Keys C@8']);
    expect(names(p, 1)).toEqual(['Bass B@0', 'Bass A@4', 'Bass C@8']);
    // The volume point inside B moved with it.
    expect(automationLane(p, p.tracks[0]!.id, 'volume')!.points[0]!.tick).toBe(PPQ);
    expect(projectSchema.safeParse(p).success).toBe(true);
  });

  it('copies a section, pushing what follows, and deletes one, pulling it back', () => {
    const { p } = song();
    const a = p.globals.arrangement.find((m) => m.name === 'A')!;
    copySection(p, a.id, 8 * BAR);
    expect(p.globals.arrangement.map((m) => `${m.name}@${m.start / BAR}`)).toEqual(['A@0', 'B@4', 'A@8', 'C@12']);
    expect(names(p)).toEqual(['Keys A@0', 'Keys B@4', 'Keys A@8', 'Keys C@12']);
    expect(new Set(p.tracks[0]!.regions.map((r) => r.id)).size).toBe(4);
    const b = p.globals.arrangement.find((m) => m.name === 'B')!;
    deleteSection(p, b.id);
    expect(names(p)).toEqual(['Keys A@0', 'Keys A@4', 'Keys C@8']);
    expect(p.globals.arrangement.map((m) => `${m.name}@${m.start / BAR}`)).toEqual(['A@0', 'A@4', 'C@8']);
  });

  it('splits regions that cross a section boundary', () => {
    const p = createProject();
    p.tracks = [];
    const t = addTrack(p, 'instrument', { name: 'Pad' });
    t.regions.push(createMidiRegion(0, 8 * BAR, 'Long'));
    addArrangementMarker(p, 'A', 0, 4 * BAR);
    addArrangementMarker(p, 'B', 4 * BAR, 4 * BAR);
    moveSection(p, p.globals.arrangement[1]!.id, 0);
    expect(t.regions.map((r) => [r.start / BAR, r.length / BAR])).toEqual([[0, 4], [4, 4]]);
    expect(t.regions[0]!.offset).toBe(4 * BAR);
  });
});

describe('tempo and transposition points', () => {
  it('adds, moves (within neighbours) and deletes tempo changes; tick 0 stays', () => {
    const p = createProject();
    setTempoPoint(p, 8 * BAR, 140, true);
    setTempoPoint(p, 4 * BAR, 100);
    expect(p.tempo.map((x) => [x.tick / BAR, x.bpm, x.ramp])).toEqual([[0, 120, false], [4, 100, false], [8, 140, true]]);
    moveTempoPoint(p, 4 * BAR, 20 * BAR, 90);
    expect(p.tempo[1]).toMatchObject({ tick: 8 * BAR - 1, bpm: 90 });
    deleteTempoPoint(p, 0);
    expect(p.tempo).toHaveLength(3);
    setTranspositionPoint(p, 4 * BAR, 30);
    expect(p.globals.transposition).toEqual([{ tick: 4 * BAR, semitones: 12 }]);
  });
});

describe('cut section', () => {
  it('removes a span with everything in it and closes the gap', async () => {
    const { createProject, addTrack, addRegion, createMidiRegion, addArrangementMarker, setTempoPoint, setTranspositionPoint, cutTimeRange } = await import('./index');
    const p = createProject();
    const tr = addTrack(p, 'instrument');
    const bar = 3840;
    addRegion(p, tr.id, createMidiRegion(0, bar * 4));
    addRegion(p, tr.id, createMidiRegion(bar * 6, bar * 2));
    addArrangementMarker(p, 'Intro', 0, bar * 2);
    addArrangementMarker(p, 'Verse', bar * 2, bar * 2);
    addArrangementMarker(p, 'Chorus', bar * 4, bar * 4);
    setTempoPoint(p, bar * 3, 100);
    setTempoPoint(p, bar * 6, 140);
    setTranspositionPoint(p, bar * 7, 2);
    cutTimeRange(p, bar * 2, bar * 4);
    const regions = p.tracks[0]!.regions.map((r) => [r.start, r.length]);
    expect(regions).toEqual([[0, bar * 2], [bar * 4, bar * 2]]);
    expect(p.globals.arrangement.map((m) => [m.name, m.start, m.length])).toEqual([['Intro', 0, bar * 2], ['Chorus', bar * 2, bar * 4]]);
    expect(p.tempo.map((t) => t.tick)).toEqual([0, bar * 4]);
    expect(p.globals.transposition.map((t) => t.tick)).toEqual([bar * 5]);
  });
});
