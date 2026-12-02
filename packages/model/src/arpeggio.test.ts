import { describe, expect, it } from 'vitest';
import { addRegion, addTrack, createMidiRegion, createProject } from './index';
import { renderArpeggiosToRegions } from './arpeggio';

describe('Render Arpeggio to Region', () => {
  it('replaces held notes with the rendered arpeggio, on the song grid, and turns the arpeggiator off', () => {
    const doc = createProject({ tempo: 120 });
    const track = addTrack(doc, 'instrument');
    track.patch.arp = { typeId: 'arpeggiator', state: { on: 1, rate: 3 } };
    const region = addRegion(doc, track.id, createMidiRegion(3840, 1920));
    if (!region || region.kind !== 'midi') throw new Error('midi');
    region.notes = [{ id: 'n1', tick: 0, length: 1920, pitch: 60, velocity: 90 }, { id: 'n2', tick: 0, length: 1920, pitch: 64, velocity: 90 }];
    const seen: number[] = [];
    const switched = renderArpeggiosToRegions(doc, [region.id], (notes) => {
      seen.push(...notes.map((n) => n.tick));
      return [{ tick: 3840, length: 200, note: 60, velocity: 90 }, { tick: 4320, length: 200, note: 64, velocity: 90 }, { tick: 9000, length: 200, note: 60, velocity: 90 }];
    });
    // The renderer saw absolute ticks; the region keeps only what falls inside it, relative again.
    expect(seen).toEqual([3840, 3840]);
    expect(region.notes.map((n) => [n.tick, n.pitch])).toEqual([[0, 60], [480, 64]]);
    expect(switched).toEqual([track.id]);
    expect(track.patch.arp.state.on).toBe(0);
  });
});
