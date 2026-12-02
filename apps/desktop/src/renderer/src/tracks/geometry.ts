import { PPQ, TRACK_HEIGHTS, type TimeSignature, ticksPerBar, ticksPerBeat } from '@gbr/shared';
import { type Project, quantizeGrid, snapToGrid } from '@gbr/model';

export const HEADER_WIDTH = 270;
export const RULER_HEIGHT = 34;
export const REGION_TITLE = 14;
export const MIN_ZOOM = 1.5;
export const MAX_ZOOM = 640;
/** Extra empty bars shown after the last region. */
export const TAIL_BARS = 40;

export function pxPerTick(zoom: number): number {
  return zoom / PPQ;
}

export function trackHeight(doc: Project): number {
  return TRACK_HEIGHTS[doc.ui.trackHeight];
}

/** Grid step in ticks for "Automatic": the finest musical value at least ~14 px wide. */
export function autoGridTicks(zoom: number, ts: TimeSignature): number {
  const ppt = pxPerTick(zoom);
  const bar = ticksPerBar(ts);
  const beat = ticksPerBeat(ts);
  const candidates = [PPQ / 16, PPQ / 8, PPQ / 4, PPQ / 2, beat, beat * 2, bar, bar * 2, bar * 4, bar * 8, bar * 16];
  for (const c of candidates) if (c * ppt >= 14) return c;
  return bar * 32;
}

export interface SnapGrid {
  step: number;
  swing: number;
}

export function gridFor(doc: Project): SnapGrid {
  const g = doc.ui.grid;
  const bar = ticksPerBar(doc.timeSignature);
  switch (g) {
    case 'bar': return { step: bar, swing: 0 };
    case '1/2': return { step: PPQ * 2, swing: 0 };
    case '1/4': return { step: PPQ, swing: 0 };
    case '1/8': return { step: PPQ / 2, swing: 0 };
    case '1/16': return { step: PPQ / 4, swing: 0 };
    case '1/32': return { step: PPQ / 8, swing: 0 };
    case '1/64': return { step: PPQ / 16, swing: 0 };
    case '1/4T': return { step: (PPQ * 2) / 3, swing: 0 };
    case '1/8T': return { step: PPQ / 3, swing: 0 };
    case '1/16T': return { step: PPQ / 6, swing: 0 };
    case 'swingLight': return quantizeGrid('1/16 swing light')!;
    case 'swingHeavy': return quantizeGrid('1/16 swing heavy')!;
    default: return { step: autoGridTicks(doc.ui.zoom, doc.timeSignature), swing: 0 };
  }
}

/** Snaps a tick to the project grid unless snapping is off or bypassed (Ctrl held during a drag). */
export function snapTick(doc: Project, tick: number, bypass = false): number {
  if (!doc.ui.snap || bypass) return Math.max(0, Math.round(tick));
  return Math.max(0, snapToGrid(tick, gridFor(doc)));
}

export function contentEndTick(doc: Project): number {
  let end = 0;
  for (const t of doc.tracks) for (const r of t.regions) end = Math.max(end, r.start + Math.max(r.length, r.loopLength));
  return end + ticksPerBar(doc.timeSignature) * TAIL_BARS;
}

export interface Colors {
  [name: string]: string;
}

/** Reads the theme tokens once; canvases draw with these. */
export function readColors(): Colors {
  const style = getComputedStyle(document.documentElement);
  const names = [
    'bg-tracks', 'bg-tracks-alt', 'grid-bar', 'grid-beat', 'grid-division', 'ruler-bg', 'ruler-text', 'separator', 'cycle',
    'region-audio', 'region-audio-header', 'region-midi', 'region-midi-header', 'region-drummer', 'region-drummer-header',
    'region-imported', 'region-imported-header', 'region-selected-outline', 'playhead', 'playhead-cap', 'alignment-guide',
    'accent', 'text-primary', 'text-secondary', 'record',
  ];
  const out: Colors = {};
  for (const n of names) out[n] = style.getPropertyValue(`--${n}`).trim() || '#888';
  return out;
}

/** Sizes a canvas to its CSS box at the device pixel ratio and returns a context scaled to CSS pixels. */
export function prepareCanvas(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(width * dpr));
  const h = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}
