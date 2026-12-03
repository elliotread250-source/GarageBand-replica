import { type AutomationPoint, addAutomationPoint, deleteAutomationPoints, pasteAutomationPoints, setAutomationPoints } from '@gbr/model';
import { t } from '../i18n';
import { endGesture, edit, useProject, view } from '../state/project';
import { useTransport } from '../state/transport';
import { useView } from '../state/view';
import { REGION_TITLE, pxPerTick, snapTick, trackHeight } from '../tracks/geometry';
import { automationBand } from '../tracks/draw';
import { fromLane, shownParam, toLane, useAutomation } from './params';

const HIT = 6;

interface Row {
  trackId: string;
  param: string;
  points: AutomationPoint[];
  top: number;
  bottom: number;
}

/** The automation lane under a point of the tracks area, when automation view is on (not over a region's title strip). */
function rowAt(y: number): Row | null {
  const d = useProject.getState().doc;
  const v = useView.getState();
  if (!v.automation) return null;
  const h = trackHeight(d);
  const index = Math.floor((y + v.scrollY) / h);
  const track = d.tracks[index];
  if (!track) return null;
  const rowY = index * h - v.scrollY;
  if (y - rowY < REGION_TITLE) return null;
  const param = shownParam(track.id);
  const { top, bottom } = automationBand(rowY, h);
  return { trackId: track.id, param, points: track.automation.find((l) => l.param === param)?.points ?? [], top, bottom };
}

function trackOf(id: string) {
  return useProject.getState().doc.tracks.find((tr) => tr.id === id)!;
}

/** The index of the point near (x, y), or -1. */
export function pointAt(x: number, y: number): { row: Row; index: number } | null {
  const row = rowAt(y);
  if (!row) return null;
  const d = useProject.getState().doc;
  const ppt = pxPerTick(d.ui.zoom);
  const sx = useView.getState().scrollX;
  const patch = trackOf(row.trackId).patch;
  const yOf = (value: number) => row.bottom - toLane(row.param, value, patch) * (row.bottom - row.top);
  const index = row.points.findIndex((p) => Math.hypot(p.tick * ppt - sx - x, yOf(p.value) - y) <= HIT);
  return { row, index };
}

/**
 * Pointer down in automation view: on a point, select and drag it (with every selected point); with Alt on a
 * segment, bend it; anywhere else in the lane, add a point there and drag it. Returns false when the pointer is
 * not over an automation lane (the region title strip keeps moving regions).
 */
export function automationPointerDown(e: React.PointerEvent, x: number, y: number): boolean {
  const found = pointAt(x, y);
  if (!found) return false;
  const { row } = found;
  const track = trackOf(row.trackId);
  if (track.id !== useProject.getState().doc.ui.selectedTrackId) view((d) => {
    d.ui.selectedTrackId = track.id;
  });
  if (track.locked) return true;
  const d = useProject.getState().doc;
  const ppt = pxPerTick(d.ui.zoom);
  const sx = useView.getState().scrollX;
  const span = row.bottom - row.top;
  const label = t('undo.automation');
  const coalesce = `auto:${row.trackId}:${row.param}:${Date.now()}`;
  const target = e.currentTarget as HTMLElement;

  let originals = row.points.map((p) => ({ ...p }));
  let grabbed = found.index;
  const sel = useAutomation.getState().selection;
  const sameLane = sel && sel.owner === row.trackId && sel.param === row.param;
  let chosen = new Set<number>(sameLane ? sel.ticks : []);

  if (grabbed < 0 && e.altKey && originals.length >= 2) {
    // Bend the segment under the pointer.
    const tick = (x + sx) / ppt;
    const i = originals.findIndex((p, k) => p.tick <= tick && (originals[k + 1]?.tick ?? -1) > tick);
    if (i < 0) return true;
    const rising = originals[i + 1]!.value >= originals[i]!.value ? 1 : -1;
    const c0 = originals[i]!.curve;
    const move = (ev: PointerEvent) => {
      const dy = (y - (ev.clientY - target.getBoundingClientRect().top)) / 60;
      const next = originals.map((p, k) => (k === i ? { ...p, curve: Math.max(-1, Math.min(1, c0 + dy * rising)) } : p));
      edit(label, (draft) => setAutomationPoints(draft, row.trackId, row.param, next), { coalesce });
    };
    follow(target, e.pointerId, move);
    return true;
  }

  if (grabbed < 0) {
    // A new point where the pointer is.
    const tick = Math.max(0, snapTick(d, (x + sx) / ppt));
    const value = fromLane(row.param, (row.bottom - y) / span, track.patch);
    edit(label, (draft) => addAutomationPoint(draft, row.trackId, row.param, tick, value), { coalesce });
    originals = trackOf(row.trackId).automation.find((l) => l.param === row.param)!.points.map((p) => ({ ...p }));
    grabbed = originals.findIndex((p) => p.tick === tick);
    chosen = new Set([tick]);
  } else {
    const tick = originals[grabbed]!.tick;
    if (e.shiftKey) {
      if (chosen.has(tick)) chosen.delete(tick);
      else chosen.add(tick);
    }
    else if (!chosen.has(tick)) chosen = new Set([tick]);
  }
  useAutomation.setState({ selection: { owner: row.trackId, param: row.param, ticks: [...chosen] } });

  const x0 = x;
  const y0 = y;
  const grabbedTick = originals[grabbed]?.tick ?? 0;
  const move = (ev: PointerEvent) => {
    const rect = target.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const py = ev.clientY - rect.top;
    if (Math.abs(px - x0) < 2 && Math.abs(py - y0) < 2) return;
    // Snap the grabbed point to the grid; the others keep their distance to it.
    const dt = Math.max(-grabbedTick, snapTick(useProject.getState().doc, grabbedTick + (px - x0) / ppt) - grabbedTick);
    const dy = (y0 - py) / span;
    const patch = trackOf(row.trackId).patch;
    const moved = originals.map((p) => (chosen.has(p.tick) ? { ...p, tick: p.tick + dt, value: fromLane(row.param, toLane(row.param, p.value, patch) + dy, patch) } : p));
    // A moved point replaces any other point it lands on.
    const movedTicks = new Set(moved.filter((p, k) => chosen.has(originals[k]!.tick)).map((p) => p.tick));
    const next = moved.filter((p, k) => chosen.has(originals[k]!.tick) || !movedTicks.has(p.tick));
    edit(label, (draft) => setAutomationPoints(draft, row.trackId, row.param, next), { coalesce });
    useAutomation.setState({ selection: { owner: row.trackId, param: row.param, ticks: [...movedTicks] } });
  };
  follow(target, e.pointerId, move);
  return true;
}

function follow(target: HTMLElement, pointerId: number, move: (ev: PointerEvent) => void): void {
  target.setPointerCapture(pointerId);
  const up = () => {
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', up);
    target.removeEventListener('pointercancel', up);
    endGesture();
  };
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', up);
}

/** Edit > Delete with automation points selected. Returns false when there are none. */
export function deleteSelectedPoints(): boolean {
  const sel = useAutomation.getState().selection;
  if (!sel || sel.ticks.length === 0 || !useView.getState().automation) return false;
  edit(t('undo.deleteAutomation'), (d) => deleteAutomationPoints(d, sel.owner, sel.param, sel.ticks));
  useAutomation.setState({ selection: null });
  return true;
}

/** Edit > Copy with automation points selected. */
export function copySelectedPoints(): boolean {
  const sel = useAutomation.getState().selection;
  if (!sel || sel.ticks.length === 0 || !useView.getState().automation) return false;
  const lane = useProject.getState().doc.tracks.find((tr) => tr.id === sel.owner)?.automation.find((l) => l.param === sel.param);
  const set = new Set(sel.ticks);
  useAutomation.setState({ clipboard: (lane?.points ?? []).filter((p) => set.has(p.tick)).map((p) => ({ ...p })) });
  return true;
}

/** Edit > Paste: copied points go to the selected track's shown lane at the playhead. */
export function pastePoints(): boolean {
  const { clipboard } = useAutomation.getState();
  const d = useProject.getState().doc;
  const owner = d.ui.selectedTrackId;
  if (clipboard.length === 0 || !owner || !useView.getState().automation) return false;
  const param = shownParam(owner);
  const tick = Math.max(0, Math.round(useTransport.getState().tick));
  edit(t('undo.pasteAutomation'), (draft) => pasteAutomationPoints(draft, owner, param, tick, clipboard));
  return true;
}
