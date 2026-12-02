import { ticksPerBar, ticksPerBeat } from '@gbr/shared';
import { type DrummerRegion, type Project, type Region, type Track, playedNotes, visibleLength } from '@gbr/model';
import { curveShape } from '@gbr/engine';
import { shownParam, staticValue, toLane, useAutomation } from '../automation/params';
import { useView } from '../state/view';
import { type DrummerNote, drummerRegionNotes } from '@gbr/content';
import { type Colors, REGION_TITLE, autoGridTicks, pxPerTick, trackHeight } from './geometry';
import type { TempoMap } from '@gbr/engine';
import { clipData, useClips } from '../audio/clips';
import { clipForRegion } from '../audio/variants';
import { docTempoMap, drawWaveform } from './waveform';
import { paletteRegion } from './palette';

export interface LaneView {
  doc: Project;
  width: number;
  height: number;
  scrollX: number;
  scrollY: number;
  selected: ReadonlySet<string>;
  colors: Colors;
}

/** What a drummer region plays, cached per region (and per state of the track its kick follows). */
const previews = new WeakMap<object, { key: unknown; ts: unknown; notes: readonly DrummerNote[] }>();
function drummerPreview(doc: Project, r: DrummerRegion): readonly DrummerNote[] {
  const follow = typeof r.settings.follow === 'string' && r.settings.follow ? doc.tracks.find((tr) => tr.id === r.settings.follow)?.regions : null;
  const hit = previews.get(r);
  if (hit && hit.key === follow && hit.ts === doc.timeSignature) return hit.notes;
  const notes = drummerRegionNotes(doc, r);
  previews.set(r, { key: follow, ts: doc.timeSignature, notes });
  return notes;
}

function regionColors(r: Region, c: Colors, colour: number | null = null): [string, string] {
  if (colour !== null) return paletteRegion(colour);
  if (r.kind === 'midi') return [c['region-midi']!, c['region-midi-header']!];
  if (r.kind === 'drummer') return [c['region-drummer']!, c['region-drummer-header']!];
  if (r.imported && !r.followTempo) return [c['region-imported']!, c['region-imported-header']!];
  return [c['region-audio']!, c['region-audio-header']!];
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Grid and bar shading behind the regions. */
export function drawGrid(ctx: CanvasRenderingContext2D, v: LaneView): void {
  const { doc, width, height, scrollX, colors } = v;
  const ppt = pxPerTick(doc.ui.zoom);
  const bar = ticksPerBar(doc.timeSignature);
  const beat = ticksPerBeat(doc.timeSignature);
  const barPx = bar * ppt;
  ctx.fillStyle = colors['bg-tracks']!;
  ctx.fillRect(0, 0, width, height);
  // Alternate shading every bar when zoomed in, every four bars when zoomed out.
  const group = barPx >= 60 ? 1 : 4;
  const firstBar = Math.floor(scrollX / barPx);
  ctx.fillStyle = colors['bg-tracks-alt']!;
  for (let b = firstBar - (firstBar % group); b * barPx - scrollX < width; b += group) {
    if ((b / group) % 2 === 1) ctx.fillRect(Math.floor(b * barPx - scrollX), 0, Math.ceil(barPx * group), height);
  }
  const step = autoGridTicks(doc.ui.zoom, doc.timeSignature);
  const firstTick = Math.floor(scrollX / ppt / step) * step;
  for (let t = firstTick; t * ppt - scrollX < width; t += step) {
    const x = Math.floor(t * ppt - scrollX) + 0.5;
    ctx.strokeStyle = t % bar === 0 ? colors['grid-bar']! : t % beat === 0 ? colors['grid-beat']! : colors['grid-division']!;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
}

/** Track lanes and their regions. */
export function drawLanes(ctx: CanvasRenderingContext2D, v: LaneView): void {
  const { doc, width, scrollX, scrollY, selected, colors } = v;
  const ppt = pxPerTick(doc.ui.zoom);
  const h = trackHeight(doc);
  ctx.font = '600 10px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const tempo = docTempoMap(doc);
  doc.tracks.forEach((track, index) => {
    const y = index * h - scrollY;
    if (y > v.height || y + h < 0) return;
    if (track.id === doc.ui.selectedTrackId) {
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      ctx.fillRect(0, y, width, h);
    }
    ctx.fillStyle = colors.separator!;
    ctx.fillRect(0, y + h - 1, width, 1);
    for (const r of track.regions) {
      const x = r.start * ppt - scrollX;
      const w = visibleLength(r) * ppt;
      if (x > width || x + w < 0) continue;
      const clipId = r.kind === 'audio' ? clipForRegion(doc, track, r) : '';
      drawRegion(ctx, doc, r, x, y + 1, w, h - 3, selected.has(r.id), track.locked, colors, tempo, width, clipId, track.color);
    }
    if (useView.getState().automation) drawAutomation(ctx, track, y, h, width, scrollX, ppt);
  });
}

/** Lane geometry for automation: the value band inside a track row. */
export function automationBand(y: number, h: number): { top: number; bottom: number } {
  return { top: y + REGION_TITLE + 2, bottom: y + h - 5 };
}

/** Automation view: regions dimmed, the shown parameter's envelope drawn over them with its points. */
function drawAutomation(ctx: CanvasRenderingContext2D, track: Track, y: number, h: number, width: number, scrollX: number, ppt: number): void {
  const param = shownParam(track.id);
  const lane = track.automation.find((l) => l.param === param);
  const points = lane?.points ?? [];
  const { top, bottom } = automationBand(y, h);
  const yOf = (value: number) => bottom - toLane(param, value, track.patch) * (bottom - top);
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.fillRect(0, y, width, h - 1);
  const colour = track.automationOn ? '#f5c542' : 'rgba(245,197,66,0.45)';
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (points.length === 0) {
    // No points yet: the parameter's own setting, dashed.
    ctx.setLineDash([4, 3]);
    const ly = yOf(staticValue(param, track));
    ctx.moveTo(0, ly);
    ctx.lineTo(width, ly);
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    const xOf = (tick: number) => tick * ppt - scrollX;
    ctx.moveTo(0, yOf(points[0]!.value));
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      ctx.lineTo(xOf(p.tick), yOf(p.value));
      const next = points[i + 1];
      if (next && p.curve !== 0) {
        // Curved segment: sampled.
        for (let k = 1; k < 24; k++) {
          const f = k / 24;
          ctx.lineTo(xOf(p.tick + (next.tick - p.tick) * f), yOf(p.value + (next.value - p.value) * curveShape(f, p.curve)));
        }
      }
    }
    ctx.lineTo(width, yOf(points[points.length - 1]!.value));
    ctx.stroke();
    const sel = useAutomation.getState().selection;
    const chosen = sel && sel.owner === track.id && sel.param === param ? new Set(sel.ticks) : null;
    for (const p of points) {
      const px = xOf(p.tick);
      if (px < -6 || px > width + 6) continue;
      ctx.beginPath();
      ctx.arc(px, yOf(p.value), 3.5, 0, Math.PI * 2);
      ctx.fillStyle = chosen?.has(p.tick) ? '#ffffff' : colour;
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawRegion(ctx: CanvasRenderingContext2D, doc: Project, r: Region, x: number, y: number, w: number, h: number, isSelected: boolean, locked: boolean, c: Colors, tempo: TempoMap, viewWidth: number, clipId: string, colour: number | null = null): void {
  const [body, header] = regionColors(r, c, colour);
  const ppt = w / visibleLength(r);
  ctx.save();
  ctx.globalAlpha = r.mute ? 0.45 : 1;
  roundRect(ctx, x, y, w, h, 5);
  ctx.fillStyle = body;
  ctx.fill();
  if (isSelected) {
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fill();
  }
  ctx.clip();
  // Title strip.
  const titleH = h >= 40 ? REGION_TITLE : 0;
  if (titleH) {
    ctx.fillStyle = header;
    ctx.fillRect(x, y, w, titleH);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    let textX = x + 5;
    if ((r.kind === 'midi' || r.kind === 'audio') && r.takes && w > 26) {
      // Take badge: the active take number; click it for the Takes menu.
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      roundRect(ctx, x + 2, y + 2, 15, titleH - 4, 3);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(String((r.activeTake ?? 0) + 1), x + 6, y + titleH / 2 + 0.5);
      textX = x + 21;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
    }
    const label = `${r.mute ? '◌ ' : ''}${r.name || ' '}`;
    if (w > 24) ctx.fillText(label, textX, y + titleH / 2 + 0.5, Math.max(0, w - (textX - x) - 5));
  }
  // Loop repetitions: a notch at each pass and slightly dimmer content after the first.
  if (r.loopLength > r.length) {
    for (let pass = 1; pass * r.length < r.loopLength; pass++) {
      const px = x + pass * r.length * ppt;
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(px, y + titleH, w, h);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.moveTo(px - 4, y + titleH);
      ctx.lineTo(px + 4, y + titleH);
      ctx.lineTo(px, y + titleH + 5);
      ctx.fill();
    }
  }
  // Content preview.
  const top = y + titleH + 3;
  const bottom = y + h - 3;
  if (r.kind === 'midi' && r.notes.length > 0 && bottom - top > 4) {
    let lo = 127;
    let hi = 0;
    for (const n of r.notes) {
      lo = Math.min(lo, n.pitch + r.transpose);
      hi = Math.max(hi, n.pitch + r.transpose);
    }
    const span = Math.max(12, hi - lo + 1);
    const mid = (lo + hi) / 2;
    const rowH = Math.max(1.5, Math.min(4, (bottom - top) / span));
    ctx.fillStyle = 'rgba(20,40,20,0.85)';
    for (const { note, start, end } of playedNotes(r)) {
      const nx = x + (start - r.start) * ppt;
      const nw = Math.max(1.5, (end - start) * ppt - 0.5);
      const pitch = note.pitch + r.transpose;
      const ny = (top + bottom) / 2 - (pitch - mid) * ((bottom - top - rowH) / span) - rowH / 2;
      ctx.fillRect(nx, ny, nw, rowH);
    }
  }
  if (r.kind === 'drummer' && bottom - top > 6) {
    // Three rows like a drum chart: cymbals and percussion, snare, kick and toms.
    const notes = drummerPreview(doc, r);
    const rowH = Math.max(2, Math.min(8, (bottom - top) / 3 - 1));
    const rows = [top, (top + bottom) / 2 - rowH / 2, bottom - rowH];
    for (const n of notes) {
      const nx = x + (n.tick - r.start) * ppt;
      if (nx < -2 || nx > viewWidth + 2) continue;
      const row = n.pitch === 36 || n.pitch === 35 || (n.pitch >= 41 && n.pitch <= 50 && n.pitch !== 42 && n.pitch !== 44 && n.pitch !== 46 && n.pitch !== 49) || n.pitch === 64 ? 2 : n.pitch === 38 || n.pitch === 37 || n.pitch === 39 || n.pitch === 40 || n.pitch === 62 || n.pitch === 63 ? 1 : 0;
      ctx.fillStyle = `rgba(40,30,0,${0.35 + (n.velocity / 127) * 0.6})`;
      ctx.fillRect(nx, rows[row]!, Math.max(1.5, Math.min(3, ppt * 60)), rowH);
    }
  }
  if (r.kind === 'audio' && bottom - top > 4) {
    const clip = clipData(clipId) ?? clipData(r.fileId);
    if (clip) {
      drawWaveform(ctx, r, clip, tempo, x, w, top, bottom, Math.max(0, x), Math.min(viewWidth, x + w), 'rgba(8,28,56,0.78)');
    } else if (useClips.getState().missing[r.fileId] !== undefined) {
      // Missing media: hatched, with a label.
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      for (let hx = x - (bottom - top); hx < x + w; hx += 8) {
        ctx.beginPath();
        ctx.moveTo(hx, bottom);
        ctx.lineTo(hx + (bottom - top), top);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      if (w > 60) ctx.fillText('File missing', x + 5, (top + bottom) / 2, w - 10);
    }
  }
  ctx.restore();
  if (isSelected) {
    ctx.strokeStyle = c['region-selected-outline']!;
    ctx.lineWidth = 1.5;
    roundRect(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 5);
    ctx.stroke();
    ctx.lineWidth = 1;
  }
  if (locked) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    roundRect(ctx, x, y, w, h, 5);
    ctx.fill();
  }
}
