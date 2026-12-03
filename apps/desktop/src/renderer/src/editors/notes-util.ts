import { type MidiRegion, type Note, type Project, snapToGrid } from '@gbr/model';
import { isBlackKey } from '@gbr/shared';
import { autoGridTicks, gridFor } from '../tracks/geometry';

/** Velocity colour: soft blue-violet, through green, yellow and orange, to red for the loudest notes. */
export function velocityColor(velocity: number): string {
  const v = Math.max(1, Math.min(127, velocity)) / 127;
  const stops: [number, number, number, number][] = [
    [0, 255, 90, 62], // blue-violet (hue, sat, light)
    [0.35, 125, 60, 48], // green
    [0.6, 52, 92, 52], // yellow
    [0.8, 30, 95, 52], // orange
    [1, 2, 88, 52], // red
  ];
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!;
    const b = stops[i]!;
    if (v <= b[0]) {
      const k = (v - a[0]) / (b[0] - a[0]);
      return `hsl(${a[1] + (b[1] - a[1]) * k} ${a[2] + (b[2] - a[2]) * k}% ${a[3] + (b[3] - a[3]) * k}%)`;
    }
  }
  return 'hsl(2 88% 52%)';
}

/** Absolute timeline tick of a note in the region's first pass. */
export function noteStart(r: MidiRegion, n: Note): number {
  return r.start + n.tick - r.offset;
}

export function isVisible(r: MidiRegion, n: Note): boolean {
  const rel = n.tick - r.offset;
  return rel >= 0 && rel < r.length;
}

/** Grid for note editing: the project grid, with "Automatic" following the editor's own zoom. */
export function editorSnap(doc: Project, zoom: number, tick: number, bypass: boolean): number {
  if (bypass || !doc.ui.snap) return Math.max(0, Math.round(tick));
  const grid = doc.ui.grid === 'auto' ? { step: autoGridTicks(zoom, doc.timeSignature), swing: 0 } : gridFor(doc);
  return Math.max(0, snapToGrid(tick, grid));
}

export function gridStep(doc: Project, zoom: number): number {
  return doc.ui.grid === 'auto' ? autoGridTicks(zoom, doc.timeSignature) : gridFor(doc).step;
}

export { isBlackKey };
