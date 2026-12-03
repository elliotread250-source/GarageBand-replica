import { type Project, type Region, findRegion, newId, regionEnd } from '@gbr/model';

interface ClipEntry {
  /** Track offset from the first copied region's track. */
  trackOffset: number;
  /** Start offset from the earliest copied region. */
  startOffset: number;
  region: Region;
}

let clip: ClipEntry[] = [];

export function hasClipboard(): boolean {
  return clip.length > 0;
}

export function copyRegions(doc: Project, ids: readonly string[]): void {
  const refs = ids.map((id) => findRegion(doc, id)).filter((r): r is NonNullable<typeof r> => r !== null);
  if (refs.length === 0) return;
  const minTrack = Math.min(...refs.map((r) => r.trackIndex));
  const minStart = Math.min(...refs.map((r) => r.region.start));
  clip = refs.map((r) => ({ trackOffset: r.trackIndex - minTrack, startOffset: r.region.start - minStart, region: structuredClone(r.region) }));
}

/** Regions to paste at `tick` onto the track at `trackIndex`, with fresh ids, grouped by target track index. */
export function clipboardAt(tick: number, trackIndex: number): { trackIndex: number; region: Region }[] {
  return clip.map((c) => ({
    trackIndex: trackIndex + c.trackOffset,
    region: { ...structuredClone(c.region), id: newId('r'), start: Math.max(0, Math.round(tick + c.startOffset)) },
  }));
}

/** Length of the clipboard contents, for Paste Replace. */
export function clipboardSpan(): number {
  if (clip.length === 0) return 0;
  return Math.max(...clip.map((c) => c.startOffset + regionEnd(c.region) - c.region.start));
}
