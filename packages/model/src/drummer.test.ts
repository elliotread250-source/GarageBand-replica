import { PPQ } from '@gbr/shared';
import { describe, expect, it } from 'vitest';
import { addTrack, convertDrummerRegion, createDrummerRegion, createProject, projectSchema, resizeRegion, setDrummerSettings } from './index';

const BAR = PPQ * 4;

describe('drummer regions', () => {
  const setup = () => {
    const p = createProject();
    p.tracks = [];
    const track = addTrack(p, 'drummer', { name: 'Rowan' });
    track.drummer = 'rowan';
    const region = createDrummerRegion(BAR, 4 * BAR, { drummer: 'rowan', complexity: 0.5 }, 42, 'Rowan');
    track.regions.push(region);
    return { p, track, region };
  };

  it('validates, merges settings and takes a new seed', () => {
    const { p, region } = setup();
    expect(projectSchema.safeParse(p).success).toBe(true);
    setDrummerSettings(p, [region.id], { loudness: 0.8, perc: true });
    expect(p.tracks[0]!.regions[0]).toMatchObject({ settings: { drummer: 'rowan', complexity: 0.5, loudness: 0.8, perc: true }, seed: 42 });
    setDrummerSettings(p, [region.id], {}, 7);
    expect(p.tracks[0]!.regions[0]).toMatchObject({ seed: 7 });
  });

  it('grows freely to the left, since the drummer plays any span', () => {
    const { p, region } = setup();
    resizeRegion(p, region.id, 'start', 0);
    expect(p.tracks[0]!.regions[0]).toMatchObject({ start: 0, length: 5 * BAR, offset: 0 });
  });

  it('converts to a MIDI region on a new instrument track below, playing the same kit', () => {
    const { p, region } = setup();
    p.tracks[0]!.patch = { ...p.tracks[0]!.patch, patchId: 'drum-kit/power-rock-kit', name: 'Power Rock Kit' };
    const midi = convertDrummerRegion(p, region.id, [{ tick: BAR, length: 120, pitch: 36, velocity: 100 }, { tick: BAR + PPQ, length: 120, pitch: 38, velocity: 90 }, { tick: 9 * BAR, length: 120, pitch: 36, velocity: 90 }], p.tracks[0]!.patch)!;
    expect(p.tracks.map((tr) => [tr.type, tr.name])).toEqual([['drummer', 'Rowan'], ['instrument', 'Rowan MIDI']]);
    expect(p.tracks[0]!.regions).toHaveLength(0);
    expect([midi.start, midi.length]).toEqual([BAR, 4 * BAR]);
    expect(midi.notes.map((n) => [n.tick, n.pitch])).toEqual([[0, 36], [PPQ, 38]]);
    expect(p.tracks[1]!.patch.patchId).toBe('drum-kit/power-rock-kit');
    expect(projectSchema.safeParse(p).success).toBe(true);
  });
});
