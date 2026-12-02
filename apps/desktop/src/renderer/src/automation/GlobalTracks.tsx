import {
  MASTER_OWNER, type Project, addArrangementMarker, addAutomationPoint, copySection, deleteAutomationPoints, deleteSection, deleteTempoPoint,
  deleteTranspositionPoint, moveSection, moveTempoPoint, regionEnd, renameMarker, resizeMarker, setAutomationPoints, setTempoPoint, setTranspositionPoint,
} from '@gbr/model';
import { curveShape } from '@gbr/engine';
import { ticksPerBar } from '@gbr/shared';
import { Icon } from '@gbr/ui-kit';
import { useEffect, useRef } from 'react';
import { showContextMenu } from '../components/Menu';
import { t } from '../i18n';
import { prompt } from '../state/dialogs';
import { edit, endGesture, useProject } from '../state/project';
import { useSelection } from '../state/selection';
import { useView } from '../state/view';
import { HEADER_WIDTH, prepareCanvas, pxPerTick, snapTick } from '../tracks/geometry';
import { docTempoMap } from '../tracks/waveform';
import { MovieRow } from './Movie';
import { dbToFader, faderToDb, formatValue } from './params';
import styles from './Automation.module.css';

const MARKER_NAMES = ['Intro', 'Verse', 'Chorus', 'Bridge', 'Outro'];
const COLORS = ['#5b8def', '#e0855a', '#5fb87a', '#c06fd6', '#d6c25f', '#5fc4c4'];

/** Global tracks above the tracks (spec 19): arrangement, tempo, transposition, movie and the master track. */
export function GlobalTracks() {
  const g = useProject((s) => s.doc.globals);
  if (!g.showArrangement && !g.showTempo && !g.showTransposition && !g.showMovie && !g.showMaster) return null;
  return (
    <div className={styles.global} data-testid="global-tracks" data-qh="globalTracks">
      {g.showArrangement ? <ArrangementRow /> : null}
      {g.showTempo ? <TempoRow /> : null}
      {g.showTransposition ? <TranspositionRow /> : null}
      {g.showMovie ? <MovieRow /> : null}
      {g.showMaster ? <MasterRow /> : null}
    </div>
  );
}

/** A global row: a header on the left and a canvas lane that scrolls and zooms with the tracks. */
function Row(props: {
  id: string;
  label: string;
  height: number;
  tools?: React.ReactNode;
  draw: (ctx: CanvasRenderingContext2D, doc: Project, w: number, h: number, ppt: number, sx: number) => void;
  onPointerDown?: (e: React.PointerEvent, x: number, y: number, h: number) => void;
  onDoubleClick?: (x: number, y: number, h: number) => void;
  onContextMenu?: (e: React.MouseEvent, x: number, y: number, h: number) => void;
}) {
  const doc = useProject((s) => s.doc);
  const scrollX = useView((s) => s.scrollX);
  const width = useView((s) => s.viewWidth);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = prepareCanvas(c, width, props.height);
    if (!ctx) return;
    ctx.clearRect(0, 0, width, props.height);
    props.draw(ctx, doc, width, props.height, pxPerTick(doc.ui.zoom), scrollX);
  });
  const local = (e: { clientX: number; clientY: number; currentTarget: EventTarget }) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  return (
    <div className={styles.globalRow} style={{ height: props.height }} data-global={props.id}>
      <div className={styles.globalHeader} style={{ width: HEADER_WIDTH }}>
        <span>{props.label}</span>
        <span>{props.tools}</span>
      </div>
      <div
        className={styles.globalLane}
        onPointerDown={(e) => {
          if (e.button !== 0 || !props.onPointerDown) return;
          const { x, y } = local(e);
          props.onPointerDown(e, x, y, props.height);
        }}
        onDoubleClick={(e) => {
          const { x, y } = local(e);
          props.onDoubleClick?.(x, y, props.height);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          const { x, y } = local(e);
          props.onContextMenu?.(e, x, y, props.height);
        }}
        data-testid={`global-${props.id}`}
      >
        <canvas ref={canvas} />
      </div>
    </div>
  );
}

/** Follows a pointer drag on an element until release, ending the undo gesture. */
function drag(e: React.PointerEvent, move: (dx: number, dy: number, ev: PointerEvent) => void, up?: (dx: number, dy: number, ev: PointerEvent) => void): void {
  const el = e.currentTarget as HTMLElement;
  el.setPointerCapture(e.pointerId);
  const x0 = e.clientX;
  const y0 = e.clientY;
  const onMove = (ev: PointerEvent) => move(ev.clientX - x0, ev.clientY - y0, ev);
  const onUp = (ev: PointerEvent) => {
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onUp);
    up?.(ev.clientX - x0, ev.clientY - y0, ev);
    endGesture();
  };
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
}

const doc = () => useProject.getState().doc;
const tickAt = (x: number) => (x + useView.getState().scrollX) / pxPerTick(doc().ui.zoom);

// ---------------------------------------------------------------- arrangement

/** Adds the next arrangement marker (Intro, Verse, Chorus...) after the last one, eight bars long. */
export function addNextMarker(): void {
  const d = doc();
  const bar = ticksPerBar(d.timeSignature);
  const last = d.globals.arrangement[d.globals.arrangement.length - 1];
  const start = last ? last.start + last.length : 0;
  const used = new Map<string, number>();
  for (const m of d.globals.arrangement) used.set(m.name.replace(/ \d+$/, ''), (used.get(m.name.replace(/ \d+$/, '')) ?? 0) + 1);
  const base = MARKER_NAMES[d.globals.arrangement.length % MARKER_NAMES.length]!;
  const n = used.get(base) ?? 0;
  edit(t('undo.addMarker'), (draft) => {
    addArrangementMarker(draft, n ? `${base} ${n + 1}` : base, start, 8 * bar);
    draft.globals.showArrangement = true;
  });
}

function ArrangementRow() {
  const add = addNextMarker;
  const markerAt = (x: number) => {
    const tick = tickAt(x);
    return doc().globals.arrangement.find((m) => tick >= m.start && tick < m.start + m.length) ?? null;
  };
  return (
    <Row
      id="arrangement"
      label={t('global.arrangement')}
      height={26}
      tools={
        <button onClick={add} title={t('global.addMarker')} aria-label={t('global.addMarker')} data-testid="add-marker">
          <Icon name="plus" size={11} />
        </button>
      }
      draw={(ctx, d, w, h, ppt, sx) => {
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textBaseline = 'middle';
        for (const m of d.globals.arrangement) {
          const x = m.start * ppt - sx;
          const mw = m.length * ppt;
          if (x > w || x + mw < 0) continue;
          ctx.fillStyle = COLORS[m.color % COLORS.length]!;
          ctx.globalAlpha = 0.85;
          ctx.fillRect(x + 1, 3, mw - 2, h - 6);
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#fff';
          ctx.fillText(m.name, x + 6, h / 2, Math.max(0, mw - 12));
        }
      }}
      onPointerDown={(e, x) => {
        const m = markerAt(x);
        if (!m) return;
        const d = doc();
        const ppt = pxPerTick(d.ui.zoom);
        const right = (m.start + m.length) * ppt - useView.getState().scrollX;
        // Clicking a section selects everything in it.
        useSelection.getState().set(d.tracks.flatMap((tr) => tr.regions.filter((r) => r.start >= m.start && r.start < m.start + m.length).map((r) => r.id)));
        const bar = ticksPerBar(d.timeSignature);
        if (Math.abs(x - right) < 6) {
          drag(e, (dx) => edit(t('undo.resizeMarker'), (draft) => resizeMarker(draft, m.id, Math.max(bar, Math.round((m.length + dx / ppt) / bar) * bar)), { coalesce: `marker:${m.id}` }));
          return;
        }
        // Drag to move the section to another section boundary (Alt copies it).
        drag(
          e,
          () => undefined,
          (dx, _dy, ev) => {
            if (Math.abs(dx) < 4) return;
            const target = m.start + dx / ppt;
            const bounds = [...new Set(doc().globals.arrangement.flatMap((x) => [x.start, x.start + x.length]))].sort((a, b) => a - b);
            const to = bounds.reduce((best, b) => (Math.abs(b - target) < Math.abs(best - target) ? b : best), bounds[0] ?? 0);
            if (ev.altKey) edit(t('undo.copySection'), (draft) => copySection(draft, m.id, to));
            else if (to !== m.start && to !== m.start + m.length) edit(t('undo.moveSection'), (draft) => moveSection(draft, m.id, to));
          },
        );
      }}
      onDoubleClick={(x) => {
        const m = markerAt(x);
        if (m) void prompt(t('global.renameMarker'), t('global.markerName'), m.name).then((name) => name && edit(t('undo.renameMarker'), (d) => renameMarker(d, m.id, name)));
        else add();
      }}
      onContextMenu={(e, x) => {
        const m = markerAt(x);
        if (!m) return;
        showContextMenu(e, [
          ...MARKER_NAMES.map((n) => ({ kind: 'action' as const, label: n, run: () => edit(t('undo.renameMarker'), (d) => renameMarker(d, m.id, n)) })),
          { kind: 'separator' as const },
          { kind: 'action' as const, label: t('global.renameMarker'), run: () => void prompt(t('global.renameMarker'), t('global.markerName'), m.name).then((name) => name && edit(t('undo.renameMarker'), (d) => renameMarker(d, m.id, name))) },
          { kind: 'action' as const, label: t('global.deleteSection'), run: () => edit(t('undo.deleteSection'), (d) => deleteSection(d, m.id)) },
        ]);
      }}
    />
  );
}

// ---------------------------------------------------------------- tempo

function tempoRange(d: Project): [number, number] {
  const bpms = d.tempo.map((p) => p.bpm);
  return [Math.max(5, Math.floor((Math.min(...bpms) - 20) / 10) * 10), Math.min(990, Math.ceil((Math.max(...bpms) + 20) / 10) * 10)];
}

function TempoRow() {
  const yOf = (bpm: number, h: number, [lo, hi]: [number, number]) => h - 6 - ((bpm - lo) / (hi - lo)) * (h - 12);
  const bpmAt = (y: number, h: number, [lo, hi]: [number, number]) => Math.round((lo + ((h - 6 - y) / (h - 12)) * (hi - lo)) * 10) / 10;
  const pointNear = (x: number, y: number, h: number) => {
    const d = doc();
    const ppt = pxPerTick(d.ui.zoom);
    const sx = useView.getState().scrollX;
    const range = tempoRange(d);
    return d.tempo.find((p) => Math.hypot(p.tick * ppt - sx - x, yOf(p.bpm, h, range) - y) <= 6) ?? null;
  };
  return (
    <Row
      id="tempo"
      label={t('global.tempo')}
      height={64}
      draw={(ctx, d, w, h, ppt, sx) => {
        const range = tempoRange(d);
        const map = docTempoMap(d);
        ctx.strokeStyle = '#8fd16a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        // The line follows the tempo map itself, so ramps draw as they play.
        for (let x = 0; x <= w; x += 3) ctx[x === 0 ? 'moveTo' : 'lineTo'](x, yOf(map.bpmAtTick(Math.max(0, (x + sx) / ppt)), h, range));
        ctx.stroke();
        ctx.font = '10px system-ui, sans-serif';
        for (const p of d.tempo) {
          const x = p.tick * ppt - sx;
          if (x < -40 || x > w + 6) continue;
          ctx.fillStyle = '#8fd16a';
          ctx.beginPath();
          ctx.arc(x, yOf(p.bpm, h, range), 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.8)';
          ctx.fillText(`${p.bpm}${p.ramp ? ' ↗' : ''}`, x + 5, Math.max(10, yOf(p.bpm, h, range) - 6));
        }
      }}
      onPointerDown={(e, x, y, h) => {
        const p = pointNear(x, y, h);
        if (!p) return;
        const range = tempoRange(doc());
        const ppt = pxPerTick(doc().ui.zoom);
        let from = p.tick;
        drag(e, (dx, dy) => {
          const bpm = Math.max(5, Math.min(990, bpmAt(yOf(p.bpm, h, range) + dy, h, range)));
          const to = from === 0 ? 0 : Math.max(1, snapTick(doc(), p.tick + dx / ppt));
          edit(t('undo.tempo'), (d) => moveTempoPoint(d, from, to, bpm), { coalesce: `tempo:${p.tick}` });
          from = doc().tempo.find((q) => Math.abs(q.tick - to) <= 1)?.tick ?? from;
        });
      }}
      onDoubleClick={(x, y, h) => {
        if (pointNear(x, y, h)) return;
        const tick = Math.max(1, snapTick(doc(), tickAt(x)));
        edit(t('undo.tempo'), (d) => setTempoPoint(d, tick, bpmAt(y, h, tempoRange(d))));
      }}
      onContextMenu={(e, x, y, h) => {
        const p = pointNear(x, y, h);
        if (!p) return;
        showContextMenu(e, [
          { kind: 'action', label: p.ramp ? t('global.tempoStep') : t('global.tempoRamp'), run: () => edit(t('undo.tempo'), (d) => setTempoPoint(d, p.tick, p.bpm, !p.ramp)) },
          { kind: 'action', label: t('global.deletePoint'), enabled: p.tick !== 0, run: () => edit(t('undo.tempo'), (d) => deleteTempoPoint(d, p.tick)) },
        ]);
      }}
    />
  );
}

// ---------------------------------------------------------------- transposition

function TranspositionRow() {
  const yOf = (st: number, h: number) => h / 2 - (st / 12) * (h / 2 - 5);
  const pointNear = (x: number, y: number, h: number) => {
    const ppt = pxPerTick(doc().ui.zoom);
    const sx = useView.getState().scrollX;
    return doc().globals.transposition.find((p) => Math.abs(p.tick * ppt - sx - x) <= 6 && Math.abs(yOf(p.semitones, h) - y) <= 8) ?? null;
  };
  return (
    <Row
      id="transposition"
      label={t('global.transposition')}
      height={44}
      draw={(ctx, d, w, h, ppt, sx) => {
        ctx.strokeStyle = 'rgba(255,255,255,0.15)';
        ctx.beginPath();
        ctx.moveTo(0, h / 2);
        ctx.lineTo(w, h / 2);
        ctx.stroke();
        ctx.strokeStyle = '#d08cf0';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let st = 0;
        ctx.moveTo(0, yOf(0, h));
        for (const p of d.globals.transposition) {
          const x = p.tick * ppt - sx;
          ctx.lineTo(x, yOf(st, h));
          ctx.lineTo(x, yOf(p.semitones, h));
          st = p.semitones;
        }
        ctx.lineTo(w, yOf(st, h));
        ctx.stroke();
        ctx.font = '10px system-ui, sans-serif';
        for (const p of d.globals.transposition) {
          const x = p.tick * ppt - sx;
          ctx.fillStyle = '#d08cf0';
          ctx.fillRect(x - 3, yOf(p.semitones, h) - 3, 6, 6);
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.fillText(`${p.semitones > 0 ? '+' : ''}${p.semitones}`, x + 5, yOf(p.semitones, h) - 4);
        }
      }}
      onPointerDown={(e, x, y, h) => {
        const p = pointNear(x, y, h);
        if (!p) return;
        drag(e, (_dx, dy) => {
          const st = Math.round(p.semitones - dy / ((h / 2 - 5) / 12));
          edit(t('undo.transposition'), (d) => setTranspositionPoint(d, p.tick, st), { coalesce: `tr:${p.tick}` });
        });
      }}
      onDoubleClick={(x, y, h) => {
        if (pointNear(x, y, h)) return;
        const bar = ticksPerBar(doc().timeSignature);
        const tick = Math.round(tickAt(x) / bar) * bar;
        edit(t('undo.transposition'), (d) => setTranspositionPoint(d, tick, Math.round(((h / 2 - y) / (h / 2 - 5)) * 12)));
      }}
      onContextMenu={(e, x, y, h) => {
        const p = pointNear(x, y, h);
        if (p) showContextMenu(e, [{ kind: 'action', label: t('global.deletePoint'), run: () => edit(t('undo.transposition'), (d) => deleteTranspositionPoint(d, p.tick)) }]);
      }}
    />
  );
}

// ---------------------------------------------------------------- master

function MasterRow() {
  const automation = useView((s) => s.automation);
  const lane = () => doc().master.automation.find((l) => l.param === 'volume');
  const yOf = (db: number, h: number) => h - 5 - dbToFader(db) * (h - 10);
  const pointNear = (x: number, y: number, h: number) => {
    const ppt = pxPerTick(doc().ui.zoom);
    const sx = useView.getState().scrollX;
    return lane()?.points.find((p) => Math.hypot(p.tick * ppt - sx - x, yOf(p.value, h) - y) <= 6) ?? null;
  };
  return (
    <Row
      id="master"
      label={`${t('global.master')} · ${t('automation.volume')}`}
      height={56}
      draw={(ctx, d, w, h, ppt, sx) => {
        const pts = d.master.automation.find((l) => l.param === 'volume')?.points ?? [];
        ctx.strokeStyle = automation ? '#f5c542' : 'rgba(245,197,66,0.6)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        if (pts.length === 0) {
          ctx.setLineDash([4, 3]);
          ctx.moveTo(0, yOf(d.master.volumeDb, h));
          ctx.lineTo(w, yOf(d.master.volumeDb, h));
        } else {
          ctx.moveTo(0, yOf(pts[0]!.value, h));
          pts.forEach((p, i) => {
            const x = p.tick * ppt - sx;
            ctx.lineTo(x, yOf(p.value, h));
            const next = pts[i + 1];
            if (next && p.curve !== 0) for (let k = 1; k < 24; k++) ctx.lineTo((p.tick + ((next.tick - p.tick) * k) / 24) * ppt - sx, yOf(p.value + (next.value - p.value) * curveShape(k / 24, p.curve), h));
          });
          ctx.lineTo(w, yOf(pts[pts.length - 1]!.value, h));
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#f5c542';
        ctx.font = '10px system-ui, sans-serif';
        for (const p of pts) {
          const x = p.tick * ppt - sx;
          ctx.beginPath();
          ctx.arc(x, yOf(p.value, h), 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillText(t('global.songEnd'), Math.max(4, regionEndMax(d) * ppt - sx + 4), 10);
      }}
      onPointerDown={(e, x, y, h) => {
        const p = pointNear(x, y, h);
        const ppt = pxPerTick(doc().ui.zoom);
        if (!p) {
          const tick = Math.max(0, snapTick(doc(), tickAt(x)));
          edit(t('undo.automation'), (d) => addAutomationPoint(d, MASTER_OWNER, 'volume', tick, faderToDb((h - 5 - y) / (h - 10))));
          return;
        }
        const original = lane()!.points.map((q) => ({ ...q }));
        drag(e, (dx, dy) => {
          const tick = Math.max(0, snapTick(doc(), p.tick + dx / ppt));
          const value = Math.round(faderToDb(dbToFader(p.value) - dy / (h - 10)) * 10) / 10;
          edit(t('undo.automation'), (d) => setAutomationPoints(d, MASTER_OWNER, 'volume', original.map((q) => (q.tick === p.tick ? { ...q, tick, value } : q))), { coalesce: `master:${p.tick}` });
        });
      }}
      onContextMenu={(e, x, y, h) => {
        const p = pointNear(x, y, h);
        if (p) showContextMenu(e, [{ kind: 'action', label: `${t('global.deletePoint')} (${formatValue('volume', p.value)})`, run: () => edit(t('undo.deleteAutomation'), (d) => deleteAutomationPoints(d, MASTER_OWNER, 'volume', [p.tick])) }]);
      }}
    />
  );
}

function regionEndMax(d: Project): number {
  let end = 0;
  for (const tr of d.tracks) for (const r of tr.regions) end = Math.max(end, regionEnd(r));
  return end;
}
