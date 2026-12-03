import { automationPointerDown, pointAt } from '../automation/lane-edit';
import { useAutomation } from '../automation/params';
import { addLoop, findLoopAnywhere } from '../loops/actions';
import { createDrummerRegionAt } from '../drummer/actions';
import { useClips } from '../audio/clips';
import { importFiles } from '../audio/import';
import {
  type Project, type Region, createEmptyMidiRegion, deleteAutomationPoints, moveRegionAutomation, setAutomationPoints, findRegion, moveRegions, regionEnd, resizeRegion, setLoopEnd, visibleLength,
} from '@gbr/model';
import { ticksPerBar } from '@gbr/shared';
import { produce } from 'immer';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { showContextMenu } from '../components/Menu';
import { t } from '../i18n';
import { regionContextMenu } from '../commands/install-edit';
import { edit, useProject, view } from '../state/project';
import { useSelection } from '../state/selection';
import { transportActions, useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { useView } from '../state/view';
import { useRecorder } from '../audio/recorder';
import { LIVE_PEAK, liveAudio } from '../audio/audio-recorder';
import { docTempoMap } from './waveform';
import { deleteTake, deleteUnusedTakes, selectTake, unpackTakes } from '@gbr/model';
import { type LaneView, drawGrid, drawLanes } from './draw';
import { REGION_TITLE, contentEndTick, prepareCanvas, pxPerTick, readColors, snapTick, trackHeight } from './geometry';
import styles from './Tracks.module.css';

type Zone = 'title' | 'body' | 'start' | 'end' | 'loop' | 'takes';

interface Hit {
  trackIndex: number;
  region: Region | null;
  zone: Zone | null;
}

type Drag =
  | { kind: 'move'; ids: string[]; primary: Region; x0: number; y0: number; started: boolean; delta: number; trackDelta: number; copy: boolean }
  | { kind: 'start' | 'end' | 'loop'; region: Region }
  | { kind: 'rubber'; x0: number; y0: number; x1: number; y1: number; base: readonly string[] };

const LOOP_CURSOR =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'><path d='M14.5 6.5A6 6 0 1 0 15.5 10' fill='none' stroke='white' stroke-width='3.5'/><path d='M14.5 6.5A6 6 0 1 0 15.5 10' fill='none' stroke='black' stroke-width='1.6'/><path d='M15.5 2.5v4.5h-4.5' fill='none' stroke='black' stroke-width='1.6'/></svg>\") 10 10, alias";

function hitTest(doc: Project, x: number, y: number, scrollX: number, scrollY: number): Hit {
  const h = trackHeight(doc);
  const trackIndex = Math.floor((y + scrollY) / h);
  const track = doc.tracks[trackIndex];
  if (!track) return { trackIndex, region: null, zone: null };
  const ppt = pxPerTick(doc.ui.zoom);
  const top = trackIndex * h - scrollY + 1;
  const height = h - 3;
  for (let i = track.regions.length - 1; i >= 0; i--) {
    const r = track.regions[i]!;
    const rx = r.start * ppt - scrollX;
    const rw = visibleLength(r) * ppt;
    if (x < rx || x > rx + rw) continue;
    const edge = Math.min(8, rw / 4);
    const lower = y > top + height / 2;
    let zone: Zone = y < top + REGION_TITLE && height >= 40 ? 'title' : 'body';
    if (zone === 'title' && r.kind !== 'drummer' && r.takes && x < rx + 20) zone = 'takes';
    else if (x > rx + rw - edge) zone = lower ? 'end' : 'loop';
    else if (x < rx + edge && lower) zone = 'start';
    return { trackIndex, region: r, zone };
  }
  return { trackIndex, region: null, zone: null };
}

/** Snaps a moved region to nearby region edges and the playhead (alignment guides). Returns [tick, guideTick | null]. */
function alignTo(doc: Project, start: number, length: number, exclude: ReadonlySet<string>, playhead: number): [number, number | null] {
  if (!doc.ui.alignmentGuides) return [start, null];
  const threshold = 6 / pxPerTick(doc.ui.zoom);
  let best: [number, number | null] = [start, null];
  let bestDist = threshold;
  const consider = (edge: number) => {
    for (const [candidate, offset] of [[edge, 0], [edge - length, length]] as const) {
      const d = Math.abs(candidate - start);
      if (d < bestDist) {
        bestDist = d;
        best = [candidate, candidate + offset];
      }
    }
  };
  for (const tr of doc.tracks) for (const r of tr.regions) {
    if (exclude.has(r.id)) continue;
    consider(r.start);
    consider(regionEnd(r));
  }
  consider(playhead);
  return [Math.max(0, best[0]), best[1]];
}

export function Lanes() {
  const doc = useProject((s) => s.doc);
  const selection = useSelection((s) => s.regions);
  const { scrollX, scrollY, viewWidth, viewHeight, pendingScrollX } = useView();
  const automationShown = useView((s) => s.automation);
  const automationState = useAutomation();
  const scroller = useRef<HTMLDivElement>(null);
  const lanesCanvas = useRef<HTMLCanvasElement>(null);
  const overlayCanvas = useRef<HTMLCanvasElement>(null);
  const colors = useRef(readColors());
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<{ doc: Project; selected: readonly string[] } | null>(null);
  const [guide, setGuide] = useState<number | null>(null);
  const [rubber, setRubber] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  const shown = preview?.doc ?? doc;
  const h = trackHeight(shown);
  const contentWidth = Math.max(viewWidth + 1, contentEndTick(shown) * pxPerTick(shown.ui.zoom));
  const contentHeight = Math.max(viewHeight, shown.tracks.length * h + 120);

  // Waveforms appear as their audio files load.
  const clipsVersion = useClips((s) => s.version);
  const missingClips = useClips((s) => s.missing);

  // Viewport size.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => useView.getState().setSize(el.clientWidth, el.clientHeight));
    observer.observe(el);
    useView.getState().setSize(el.clientWidth, el.clientHeight);
    return () => observer.disconnect();
  }, []);

  // Scroll requests from zoom and catch-playhead.
  useLayoutEffect(() => {
    if (pendingScrollX === null || !scroller.current) return;
    scroller.current.scrollLeft = pendingScrollX;
    useView.setState({ pendingScrollX: null });
  }, [pendingScrollX, contentWidth]);

  // Lanes: redraw when the document, selection, scroll or size changes.
  useEffect(() => {
    const canvas = lanesCanvas.current;
    if (!canvas) return;
    const ctx = prepareCanvas(canvas, viewWidth, viewHeight);
    if (!ctx) return;
    const v: LaneView = { doc: shown, width: viewWidth, height: viewHeight, scrollX, scrollY, selected: new Set(preview?.selected ?? selection), colors: colors.current };
    drawGrid(ctx, v);
    drawLanes(ctx, v);
  }, [shown, selection, preview, scrollX, scrollY, viewWidth, viewHeight, clipsVersion, missingClips, automationShown, automationState]);

  // Overlay: playhead, rubber band, alignment guide. Redrawn every frame while anything moves.
  useEffect(() => {
    let raf = 0;
    let last = '';
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const canvas = overlayCanvas.current;
      if (!canvas) return;
      const tick = useTransport.getState().tick;
      const { scrollX: sx, viewWidth: w, viewHeight: hh } = useView.getState();
      const ppt = pxPerTick(useProject.getState().doc.ui.zoom);
      const rec = useRecorder.getState();
      const key = `${tick}|${sx}|${w}|${hh}|${ppt}|${guide}|${rubber ? Object.values(rubber).join(',') : ''}|${rec.active}|${rec.end}|${rec.liveNotes.length}|${liveAudio()[0]?.peaks.length ?? 0}|${useView.getState().scrollY}`;
      if (key === last) return;
      last = key;
      const ctx = prepareCanvas(canvas, w, hh);
      if (!ctx) return;
      ctx.clearRect(0, 0, w, hh);
      const c = colors.current;
      if (rec.active) drawRecording(ctx, rec, ppt, sx, useView.getState().scrollY, c.record!);
      if (guide !== null) {
        ctx.fillStyle = c['alignment-guide']!;
        ctx.fillRect(Math.round(guide * ppt - sx), 0, 1, hh);
      }
      if (rubber) {
        const x = Math.min(rubber.x0, rubber.x1);
        const y = Math.min(rubber.y0, rubber.y1);
        ctx.fillStyle = 'rgba(10,132,255,0.15)';
        ctx.strokeStyle = c.accent!;
        ctx.fillRect(x, y, Math.abs(rubber.x1 - rubber.x0), Math.abs(rubber.y1 - rubber.y0));
        ctx.strokeRect(x + 0.5, y + 0.5, Math.abs(rubber.x1 - rubber.x0), Math.abs(rubber.y1 - rubber.y0));
      }
      const px = Math.round(Math.max(0, tick) * ppt - sx);
      if (px >= -1 && px <= w) {
        ctx.fillStyle = c.playhead!;
        ctx.fillRect(px, 0, 1, hh);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [guide, rubber]);

  // Catch playhead: page the view so the playhead stays visible while playing.
  useEffect(
    () =>
      useTransport.subscribe((s) => {
        const v = useView.getState();
        if (!s.playing || !v.catchPlayhead || drag.current) return;
        const x = s.tick * pxPerTick(useProject.getState().doc.ui.zoom);
        if (x > v.scrollX + v.viewWidth - 24 || x < v.scrollX) v.requestScrollX(x - 40);
      }),
    [],
  );

  // Ctrl+wheel zooms around the pointer; Alt+wheel changes track height.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const d = useProject.getState().doc;
        const rect = el.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const tickAtPointer = (px + el.scrollLeft) / pxPerTick(d.ui.zoom);
        const zoom = Math.max(1.5, Math.min(640, d.ui.zoom * Math.pow(1.0015, -e.deltaY)));
        view((draft) => {
          draft.ui.zoom = zoom;
        });
        useView.getState().requestScrollX(tickAtPointer * pxPerTick(zoom) - px);
      } else if (e.altKey) {
        e.preventDefault();
        const order = ['small', 'medium', 'large'] as const;
        const current = order.indexOf(useProject.getState().doc.ui.trackHeight);
        const next = order[Math.max(0, Math.min(2, current + (e.deltaY < 0 ? 1 : -1)))]!;
        view((draft) => {
          draft.ui.trackHeight = next;
        });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const local = (e: { clientX: number; clientY: number }) => {
    const rect = scroller.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const selectTrack = (index: number) => {
    const id = useProject.getState().doc.tracks[index]?.id;
    if (id && id !== useProject.getState().doc.ui.selectedTrackId) view((d) => {
      d.ui.selectedTrackId = id;
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const { x, y } = local(e);
    // Automation view: the lanes edit automation points (region title strips still move regions).
    if (useView.getState().automation && automationPointerDown(e, x, y)) return;
    const d = useProject.getState().doc;
    const v = useView.getState();
    const hit = hitTest(d, x, y, v.scrollX, v.scrollY);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (hit.trackIndex < d.tracks.length) selectTrack(hit.trackIndex);
    const sel = useSelection.getState();
    if (hit.region) {
      if (e.shiftKey) sel.toggle(hit.region.id);
      else if (!sel.regions.includes(hit.region.id)) sel.set([hit.region.id]);
      const zone = hit.zone!;
      if (zone === 'takes') {
        showTakesMenu(e, hit.region);
        return;
      }
      if (zone === 'start' || zone === 'end' || zone === 'loop') drag.current = { kind: zone, region: hit.region };
      else drag.current = { kind: 'move', ids: [...useSelection.getState().regions], primary: hit.region, x0: x, y0: y, started: false, delta: 0, trackDelta: 0, copy: false };
      return;
    }
    const base = e.shiftKey ? sel.regions : [];
    if (!e.shiftKey) sel.clear();
    drag.current = { kind: 'rubber', x0: x, y0: y, x1: x, y1: y, base };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const { x, y } = local(e);
    const d = useProject.getState().doc;
    const v = useView.getState();
    const g = drag.current;
    if (!g) {
      const hit = hitTest(d, x, y, v.scrollX, v.scrollY);
      const cursor = hit.zone === 'loop' ? LOOP_CURSOR : hit.zone === 'start' || hit.zone === 'end' ? 'col-resize' : 'default';
      (e.currentTarget as HTMLElement).style.cursor = d.tracks[hit.trackIndex]?.locked && hit.region ? 'not-allowed' : cursor;
      return;
    }
    const ppt = pxPerTick(d.ui.zoom);
    const tickAt = (px: number) => (px + v.scrollX) / ppt;
    const playhead = useTransport.getState().tick;
    if (g.kind === 'move') {
      if (!g.started && Math.abs(x - g.x0) < 3 && Math.abs(y - g.y0) < 3) return;
      g.started = true;
      const length = visibleLength(g.primary);
      let start = snapTick(d, g.primary.start + (x - g.x0) / ppt, e.ctrlKey);
      const [aligned, guideTick] = e.ctrlKey ? [start, null] : alignTo(d, start, length, new Set(g.ids), playhead);
      start = aligned;
      setGuide(guideTick);
      const delta = start - g.primary.start;
      const trackDelta = Math.round((y - g.y0) / trackHeight(d));
      g.delta = delta;
      g.trackDelta = trackDelta;
      g.copy = e.altKey;
      let newIds: string[] = [];
      const next = produce(d, (draft) => {
        if (useAutomation.getState().moveWithRegions) moveRegionAutomation(draft, g.ids, delta, trackDelta, e.altKey);
        newIds = moveRegions(draft, g.ids, { delta, trackDelta, copy: e.altKey });
      });
      setPreview({ doc: next, selected: newIds });
    } else if (g.kind === 'rubber') {
      g.x1 = x;
      g.y1 = y;
      setRubber({ x0: g.x0, y0: g.y0, x1: x, y1: y });
      const h0 = trackHeight(d);
      const t0 = Math.min(tickAt(g.x0), tickAt(x));
      const t1 = Math.max(tickAt(g.x0), tickAt(x));
      const i0 = Math.floor((Math.min(g.y0, y) + v.scrollY) / h0);
      const i1 = Math.floor((Math.max(g.y0, y) + v.scrollY) / h0);
      const ids: string[] = [...g.base];
      d.tracks.forEach((tr, i) => {
        if (i < i0 || i > i1) return;
        for (const r of tr.regions) if (r.start < t1 && regionEnd(r) > t0) ids.push(r.id);
      });
      useSelection.getState().set(ids);
    } else {
      const tick = snapTick(d, tickAt(x), e.ctrlKey);
      const next = produce(d, (draft) => {
        if (g.kind === 'loop') setLoopEnd(draft, g.region.id, Math.max(tick, g.region.start + 1));
        else resizeRegion(draft, g.region.id, g.kind, tick);
      });
      setPreview({ doc: next, selected: [g.region.id] });
    }
  };

  const onPointerUp = () => {
    const g = drag.current;
    drag.current = null;
    setRubber(null);
    setGuide(null);
    const result = preview;
    setPreview(null);
    if (!g) return;
    if (g.kind === 'rubber' || !result) return;
    if (g.kind === 'move') {
      if (!g.started || (g.delta === 0 && g.trackDelta === 0 && !g.copy)) return;
      const { delta, trackDelta, copy } = g;
      const ids = edit(copy ? t('undo.copyRegions') : t('undo.moveRegions'), (draft) => {
        if (useAutomation.getState().moveWithRegions) moveRegionAutomation(draft, g.ids, delta, trackDelta, copy);
        return moveRegions(draft, g.ids, { delta, trackDelta, copy });
      });
      useSelection.getState().set(ids);
      return;
    }
    const after = findRegion(result.doc, g.region.id);
    if (!after) return;
    if (g.kind === 'loop') {
      const end = regionEnd(after.region);
      edit(t('undo.loopRegion'), (draft) => setLoopEnd(draft, g.region.id, end));
    } else {
      const edge = g.kind;
      const tick = edge === 'start' ? after.region.start : regionEnd(after.region);
      edit(t('undo.resizeRegion'), (draft) => resizeRegion(draft, g.region.id, edge, tick));
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const { x, y } = local(e);
    const d = useProject.getState().doc;
    const v = useView.getState();
    const hit = hitTest(d, x, y, v.scrollX, v.scrollY);
    if (hit.region) {
      if (hit.zone === 'title') void import('../commands/install-edit').then((m) => m.renameSelectedRegions());
      else if (useUi.getState().bottom !== 'editor') useUi.getState().toggleBottom('editor');
      return;
    }
    const track = d.tracks[hit.trackIndex];
    if (track && track.type === 'drummer') {
      createDrummerRegionAt(track.id, (x + v.scrollX) / pxPerTick(d.ui.zoom));
      return;
    }
    if (track && track.type === 'instrument' && (e.ctrlKey || e.metaKey)) {
      const bar = ticksPerBar(d.timeSignature);
      const start = Math.floor((x + v.scrollX) / pxPerTick(d.ui.zoom) / bar) * bar;
      const region = edit(t('undo.createRegion'), (draft) => createEmptyMidiRegion(draft, track.id, start, bar));
      if (region) useSelection.getState().set([region.id]);
    }
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const { x, y } = local(e);
    const auto = useView.getState().automation ? pointAt(x, y) : null;
    if (auto && auto.index >= 0) {
      const { row, index } = auto;
      const tick = row.points[index]!.tick;
      useAutomation.setState({ selection: { owner: row.trackId, param: row.param, ticks: [tick] } });
      showContextMenu(e, [
        { kind: 'action', label: t('automation.deletePoint'), run: () => edit(t('undo.deleteAutomation'), (draft) => deleteAutomationPoints(draft, row.trackId, row.param, [tick])) },
        { kind: 'action', label: t('automation.straighten'), enabled: row.points[index]!.curve !== 0, run: () => edit(t('undo.automation'), (draft) => setAutomationPoints(draft, row.trackId, row.param, row.points.map((p, k) => (k === index ? { ...p, curve: 0 } : p)))) },
      ]);
      return;
    }
    const d = useProject.getState().doc;
    const v = useView.getState();
    const hit = hitTest(d, x, y, v.scrollX, v.scrollY);
    if (hit.trackIndex < d.tracks.length) selectTrack(hit.trackIndex);
    if (hit.region) {
      if (!useSelection.getState().regions.includes(hit.region.id)) useSelection.getState().set([hit.region.id]);
      showContextMenu(e, regionContextMenu());
      return;
    }
    const track = d.tracks[hit.trackIndex];
    const tick = snapTick(d, (x + v.scrollX) / pxPerTick(d.ui.zoom));
    showContextMenu(e, [
      { kind: 'command', id: 'edit.paste' },
      { kind: 'separator' },
      {
        kind: 'action',
        label: t('lanes.createMidiRegion'),
        enabled: track?.type === 'instrument' && !track.locked,
        run: () => {
          if (!track) return;
          const bar = ticksPerBar(d.timeSignature);
          const start = Math.floor(tick / bar) * bar;
          const region = edit(t('undo.createRegion'), (draft) => createEmptyMidiRegion(draft, track.id, start, bar));
          if (region) useSelection.getState().set([region.id]);
        },
      },
      { kind: 'action', label: t('lanes.addAudioFile'), enabled: false, run: () => undefined },
      { kind: 'action', label: t('lanes.createDrummerRegion'), enabled: track?.type === 'drummer' && !track.locked, run: () => track && createDrummerRegionAt(track.id, tick) },
    ]);
  };

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (el) useView.getState().setScroll(el.scrollLeft, el.scrollTop);
  }, []);

  return (
    <div
      ref={scroller}
      className={styles.scroller}
      tabIndex={0}
      aria-label={t('tracks.lanes')}
      onScroll={onScroll}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('application/x-gbr-loop')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(e) => {
        const loopId = e.dataTransfer.getData('application/x-gbr-loop');
        if (loopId) {
          e.preventDefault();
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          const d = useProject.getState().doc;
          const v = useView.getState();
          // Loops land on the bar line under the pointer, on the track under it (or a new track below the others).
          const bar = ticksPerBar(d.timeSignature);
          const tick = Math.floor(Math.max(0, (e.clientX - rect.left + v.scrollX) / pxPerTick(d.ui.zoom)) / bar) * bar;
          const track = d.tracks[Math.floor((e.clientY - rect.top + v.scrollY) / trackHeight(d))];
          const def = findLoopAnywhere(loopId);
          if (def) void addLoop(def, { trackId: track?.id ?? null, tick });
          return;
        }
        const files = [...e.dataTransfer.files];
        if (files.length === 0) return;
        e.preventDefault();
        const paths = files.map((f) => window.gbr.media.pathForFile(f)).filter(Boolean);
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const d = useProject.getState().doc;
        const v = useView.getState();
        const tick = snapTick(d, Math.max(0, (e.clientX - rect.left + v.scrollX) / pxPerTick(d.ui.zoom)));
        const track = d.tracks[Math.floor((e.clientY - rect.top + v.scrollY) / trackHeight(d))];
        void importFiles(paths, { trackId: track?.id, tick });
      }}
      data-testid="lanes"
      data-qh="tracksArea"
    >
      <div className={styles.content} style={{ width: contentWidth, height: contentHeight }}>
        <div className={styles.sticky} style={{ width: viewWidth, height: viewHeight }}>
          <canvas ref={lanesCanvas} className={styles.layer} />
          <canvas
            ref={overlayCanvas}
            className={styles.layer}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={onDoubleClick}
            onContextMenu={onContextMenu}
            aria-label={t('qh.tracksArea.title')}
            role="application"
          />
          {doc.tracks.length === 0 ? <div className={styles.hint}>{t('panes.tracksHint')}</div> : null}
        </div>
      </div>
    </div>
  );
}

/** The growing red region (with the notes played so far) on every track being recorded. */
function drawRecording(ctx: CanvasRenderingContext2D, rec: ReturnType<typeof useRecorder.getState>, ppt: number, scrollX: number, scrollY: number, red: string): void {
  const doc = useProject.getState().doc;
  const h = trackHeight(doc);
  const x = rec.start * ppt - scrollX;
  const w = Math.max(2, (rec.end - rec.start) * ppt);
  let lo = 127;
  let hi = 0;
  for (const n of rec.liveNotes) {
    lo = Math.min(lo, n.pitch);
    hi = Math.max(hi, n.pitch);
  }
  const span = Math.max(12, hi - lo + 1);
  for (const id of rec.trackIds) {
    const index = doc.tracks.findIndex((tr) => tr.id === id);
    if (index < 0) continue;
    const y = index * h - scrollY + 1;
    // A see-through red, so the lanes stay visible behind what is being recorded.
    ctx.fillStyle = red;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(x, y, w, h - 3);
    ctx.globalAlpha = 0.55;
    ctx.fillRect(x, y, w, REGION_TITLE);
    ctx.globalAlpha = 0.9;
    ctx.fillRect(x, y, w, 1.5);
    ctx.fillRect(x, y + h - 4.5, w, 1.5);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,214,210,0.92)';
    const top = y + REGION_TITLE + 3;
    const bottom = y + h - 6;
    const live = liveAudio().find((a) => a.trackId === id);
    if (live) {
      // The waveform being captured, drawn as it arrives.
      const tempo = docTempoMap(doc);
      const mid = (top + bottom) / 2;
      const half = (bottom - top) / 2;
      let lastX = -1;
      for (let k = 0; k < live.peaks.length; k++) {
        const px = Math.round(tempo.secondsToTicks((live.firstPos + k * LIVE_PEAK) / live.sampleRate) * ppt - scrollX);
        if (px === lastX) continue;
        lastX = px;
        const a = Math.min(1, live.peaks[k]!) * half;
        if (a > 0.25) ctx.fillRect(px, mid - a, 1, a * 2);
      }
      continue;
    }
    for (const n of rec.liveNotes) {
      const ny = (top + bottom) / 2 - (n.pitch - (lo + hi) / 2) * ((bottom - top - 3) / span) - 1.5;
      ctx.fillRect(n.tick * ppt - scrollX, ny, Math.max(1.5, n.length * ppt), 3);
    }
  }
}

function showTakesMenu(e: { clientX: number; clientY: number }, region: Region): void {
  if (region.kind === 'drummer' || !region.takes) return;
  const takes = region.takes;
  const active = region.activeTake ?? 0;
  showContextMenu(e, [
    ...takes.map((_, i) => ({
      kind: 'action' as const,
      label: t('record.take', { n: i + 1 }),
      checked: i === active,
      run: () => edit(t('undo.selectTake'), (d) => selectTake(d, region.id, i)),
    })),
    { kind: 'separator' as const },
    { kind: 'action' as const, label: t('record.deleteTakeN', { n: active + 1 }), run: () => edit(t('undo.deleteTake'), (d) => deleteTake(d, region.id, active)) },
    { kind: 'action' as const, label: t('cmd.record.deleteUnusedTakes'), run: () => edit(t('undo.deleteUnusedTakes'), (d) => deleteUnusedTakes(d, [region.id])) },
    { kind: 'action' as const, label: t('record.unpackTakes'), run: () => edit(t('undo.unpackTakes'), (d) => unpackTakes(d, region.id)) },
  ]);
}

/** Moves the playhead from a click in the ruler. */
export function locateAtX(x: number): void {
  const d = useProject.getState().doc;
  const v = useView.getState();
  transportActions.locate(snapTick(d, (x + v.scrollX) / pxPerTick(d.ui.zoom), true));
}
