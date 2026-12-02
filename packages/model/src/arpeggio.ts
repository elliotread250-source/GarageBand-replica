import type { Project } from './schema';
import { findRegion } from './regions';
import { newId } from './ids';

type Note = { tick: number; length: number; note: number; velocity: number };
export type ArpRenderer = (notes: readonly Note[], state: Record<string, number>) => Note[];

/**
 * Render Arpeggio to Region: replaces the held notes of each MIDI region (on a track whose arpeggiator is
 * on) with the notes the arpeggiator plays, on the song's grid, and switches that track's arpeggiator off
 * so the result is not arpeggiated twice. Returns the tracks whose arpeggiator was switched off.
 */
export function renderArpeggiosToRegions(project: Project, regionIds: readonly string[], render: ArpRenderer): string[] {
  const switched = new Set<string>();
  for (const id of regionIds) {
    const ref = findRegion(project, id);
    if (!ref || ref.region.kind !== 'midi') continue;
    const arp = ref.track.patch.arp;
    if (!arp || (arp.state.on ?? 1) < 0.5) continue;
    const region = ref.region;
    const contentStart = region.start - region.offset;
    const visibleEnd = region.offset + region.length;
    const held = region.notes
      .filter((n) => n.tick < visibleEnd && n.tick + n.length > region.offset)
      .map((n) => ({ tick: contentStart + n.tick, length: n.length, note: n.pitch, velocity: n.velocity }));
    const played = render(held, arp.state);
    region.notes = played
      .filter((n) => n.tick >= region.start && n.tick < region.start + region.length)
      .map((n) => ({
        id: newId('note'),
        tick: n.tick - contentStart,
        length: Math.max(1, Math.min(n.length, region.start + region.length - n.tick)),
        pitch: n.note,
        velocity: Math.max(1, Math.min(127, n.velocity)),
      }));
    delete region.takes;
    delete region.activeTake;
    switched.add(ref.track.id);
  }
  for (const track of project.tracks) if (switched.has(track.id) && track.patch.arp) track.patch.arp.state.on = 0;
  return [...switched];
}
