/** Tempo-sync note values shared by LFOs, delays, tremolos and the arpeggiator. */
export const SYNC_DIVISIONS = [
  { label: '1/1', beats: 4 },
  { label: '1/2.', beats: 3 },
  { label: '1/2', beats: 2 },
  { label: '1/2T', beats: 4 / 3 },
  { label: '1/4.', beats: 1.5 },
  { label: '1/4', beats: 1 },
  { label: '1/4T', beats: 2 / 3 },
  { label: '1/8.', beats: 0.75 },
  { label: '1/8', beats: 0.5 },
  { label: '1/8T', beats: 1 / 3 },
  { label: '1/16.', beats: 0.375 },
  { label: '1/16', beats: 0.25 },
  { label: '1/16T', beats: 1 / 6 },
  { label: '1/32', beats: 0.125 },
] as const;

export const SYNC_LABELS: readonly string[] = SYNC_DIVISIONS.map((d) => d.label);

/** Length of a sync division in seconds at a tempo. */
export function divisionSeconds(index: number, bpm: number): number {
  const d = SYNC_DIVISIONS[Math.max(0, Math.min(SYNC_DIVISIONS.length - 1, index | 0))]!;
  return (d.beats * 60) / (bpm > 0 ? bpm : 120);
}
