import { type DrummerRegion, type Project, playedNotes, regionEnd } from '@gbr/model';
import { findDrummer } from './drummers';
import { generateDrummer } from './generate';
import type { DrummerNote } from './types';

/** Note-on ticks of a track's MIDI regions (and other drummer regions are ignored) in a range. */
function onsets(project: Project, trackId: string, start: number, end: number): number[] {
  const track = project.tracks.find((t) => t.id === trackId);
  if (!track) return [];
  const out: number[] = [];
  for (const r of track.regions) {
    if (r.mute || r.kind !== 'midi' || r.start >= end || regionEnd(r) <= start) continue;
    for (const { start: t } of playedNotes(r)) if (t >= start && t < end) out.push(t);
  }
  return out;
}

/** What a drummer region plays, in absolute ticks. */
export function drummerRegionNotes(project: Project, region: DrummerRegion): DrummerNote[] {
  const def = findDrummer(typeof region.settings.drummer === 'string' ? region.settings.drummer : undefined);
  const start = region.start;
  const end = regionEnd(region);
  const follow = typeof region.settings.follow === 'string' && region.settings.follow ? onsets(project, region.settings.follow, start, end) : undefined;
  return generateDrummer(def, {
    start,
    end,
    settings: region.settings,
    seed: region.seed,
    numerator: project.timeSignature.numerator,
    denominator: project.timeSignature.denominator,
    follow,
    crashAtStart: true,
  });
}
