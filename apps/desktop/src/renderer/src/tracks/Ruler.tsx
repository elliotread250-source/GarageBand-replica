import { ticksPerBar, ticksPerBeat } from '@gbr/shared';
import { useEffect, useRef } from 'react';
import { useProject } from '../state/project';
import { transportActions, useTransport } from '../state/transport';
import { useView } from '../state/view';
import { prepareCanvas, pxPerTick, readColors, snapTick } from './geometry';
import styles from './Tracks.module.css';

const STRIP = 13;

type RulerDrag =
  | { kind: 'scrub' }
  | { kind: 'cycle-new'; anchor: number; inside: boolean; moved?: boolean }
  | { kind: 'cycle-start' | 'cycle-end' }
  | { kind: 'cycle-move'; grab: number; start: number; end: number; moved: boolean };

/** Bar ruler with the cycle strip in its top half and the playhead cap. */
let pendingScrub: number | null = null;

export function Ruler() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const colors = useRef(readColors());
  const drag = useRef<RulerDrag | null>(null);

  useEffect(() => {
    let raf = 0;
    let last = '';
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const el = canvas.current;
      const holder = box.current;
      if (!el || !holder) return;
      const doc = useProject.getState().doc;
      const tr = useTransport.getState();
      const { scrollX } = useView.getState();
      const width = holder.clientWidth;
      const height = holder.clientHeight;
      const key = `${width}|${height}|${scrollX}|${doc.ui.zoom}|${doc.timeSignature.numerator}/${doc.timeSignature.denominator}|${tr.tick}|${tr.cycle}|${tr.cycleStart}|${tr.cycleEnd}`;
      if (key === last) return;
      last = key;
      const ctx = prepareCanvas(el, width, height);
      if (!ctx) return;
      const c = colors.current;
      const ppt = pxPerTick(doc.ui.zoom);
      const bar = ticksPerBar(doc.timeSignature);
      const beat = ticksPerBeat(doc.timeSignature);
      ctx.fillStyle = c['ruler-bg']!;
      ctx.fillRect(0, 0, width, height);
      // Cycle strip.
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(0, 0, width, STRIP);
      const cx = tr.cycleStart * ppt - scrollX;
      const cw = (tr.cycleEnd - tr.cycleStart) * ppt;
      ctx.fillStyle = tr.cycle ? c.cycle! : 'rgba(242,194,48,0.28)';
      ctx.fillRect(cx, 1, cw, STRIP - 2);
      // Bar numbers, thinned out so labels never collide.
      const barPx = bar * ppt;
      const every = Math.max(1, Math.pow(2, Math.ceil(Math.log2(Math.max(1, 34 / barPx)))));
      ctx.font = '11px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
      ctx.textBaseline = 'alphabetic';
      const first = Math.max(0, Math.floor(scrollX / barPx));
      for (let b = first; b * barPx - scrollX < width; b++) {
        const x = Math.floor(b * barPx - scrollX) + 0.5;
        const labelled = b % every === 0;
        ctx.strokeStyle = labelled ? '#6a6a6e' : '#4a4a4e';
        ctx.beginPath();
        ctx.moveTo(x, labelled ? STRIP : height - 7);
        ctx.lineTo(x, height);
        ctx.stroke();
        if (labelled) {
          ctx.fillStyle = c['ruler-text']!;
          ctx.fillText(String(b + 1), x + 3, height - 6);
        }
        if (barPx / (bar / beat) >= 10) {
          ctx.strokeStyle = '#47474b';
          for (let k = 1; k < bar / beat; k++) {
            const bx = Math.floor(x + k * beat * ppt) + 0.5;
            ctx.beginPath();
            ctx.moveTo(bx, height - 4);
            ctx.lineTo(bx, height);
            ctx.stroke();
          }
        }
      }
      // Playhead cap.
      const px = Math.max(0, tr.tick) * ppt - scrollX;
      if (px > -8 && px < width + 8) {
        ctx.fillStyle = c['playhead-cap']!;
        ctx.beginPath();
        ctx.moveTo(px - 6, STRIP);
        ctx.lineTo(px + 6, STRIP);
        ctx.lineTo(px, STRIP + 8);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = c.playhead!;
        ctx.fillRect(Math.round(px), STRIP, 1, height - STRIP);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Scrubbing moves the playhead at most once a frame, so dragging stays smooth.
  const scrubTo = (tick: number) => {
    const first = pendingScrub === null;
    pendingScrub = tick;
    if (!first) return;
    requestAnimationFrame(() => {
      if (pendingScrub !== null) transportActions.locate(pendingScrub);
      pendingScrub = null;
    });
  };

  const tickAt = (clientX: number, bypass = false) => {
    const rect = box.current!.getBoundingClientRect();
    const doc = useProject.getState().doc;
    return snapTick(doc, (clientX - rect.left + useView.getState().scrollX) / pxPerTick(doc.ui.zoom), bypass);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = box.current!.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const tick = tickAt(e.clientX, e.ctrlKey);
    if (y >= STRIP) {
      // The playhead moves freely, to exactly where you point, not to the grid.
      drag.current = { kind: 'scrub' };
      transportActions.locate(tickAt(e.clientX, true));
      return;
    }
    const tr = useTransport.getState();
    const ppt = pxPerTick(useProject.getState().doc.ui.zoom);
    const x = e.clientX - rect.left + useView.getState().scrollX;
    const sx = tr.cycleStart * ppt;
    const ex = tr.cycleEnd * ppt;
    // With cycle off, the strip only remembers the old range: dragging draws a new one, a click turns it back on.
    if (!tr.cycle) drag.current = { kind: 'cycle-new', anchor: tick, inside: x > sx && x < ex };
    else if (Math.abs(x - sx) <= 5) drag.current = { kind: 'cycle-start' };
    else if (Math.abs(x - ex) <= 5) drag.current = { kind: 'cycle-end' };
    else if (x > sx && x < ex) drag.current = { kind: 'cycle-move', grab: tick, start: tr.cycleStart, end: tr.cycleEnd, moved: false };
    else drag.current = { kind: 'cycle-new', anchor: tick, inside: false };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = drag.current;
    const rect = box.current!.getBoundingClientRect();
    if (!g) {
      const y = e.clientY - rect.top;
      const tr = useTransport.getState();
      const ppt = pxPerTick(useProject.getState().doc.ui.zoom);
      const x = e.clientX - rect.left + useView.getState().scrollX;
      const onEdge = y < STRIP && (Math.abs(x - tr.cycleStart * ppt) <= 5 || Math.abs(x - tr.cycleEnd * ppt) <= 5);
      (e.currentTarget as HTMLElement).style.cursor = onEdge ? 'col-resize' : 'default';
      return;
    }
    const tick = tickAt(e.clientX, e.ctrlKey);
    const tr = useTransport.getState();
    const minLen = 60;
    switch (g.kind) {
      case 'scrub':
        scrubTo(tickAt(e.clientX, true));
        break;
      case 'cycle-new': {
        if (tick === g.anchor) break;
        g.moved = true;
        tr.setCycleRange(Math.min(g.anchor, tick), Math.max(g.anchor, tick));
        if (!tr.cycle) tr.toggleCycle();
        break;
      }
      case 'cycle-start':
        tr.setCycleRange(Math.min(tick, tr.cycleEnd - minLen), tr.cycleEnd);
        break;
      case 'cycle-end':
        tr.setCycleRange(tr.cycleStart, Math.max(tick, tr.cycleStart + minLen));
        break;
      case 'cycle-move': {
        const delta = Math.max(-g.start, tick - g.grab);
        if (delta !== 0) g.moved = true;
        tr.setCycleRange(g.start + delta, g.end + delta);
        break;
      }
    }
  };

  const onPointerUp = () => {
    const g = drag.current;
    drag.current = null;
    if (g?.kind === 'scrub' && pendingScrub !== null) {
      transportActions.locate(pendingScrub);
      pendingScrub = null;
    }
    // A click on the cycle area turns cycle on or off.
    if (g?.kind === 'cycle-move' && !g.moved) useTransport.getState().toggleCycle();
    if (g?.kind === 'cycle-new' && !g.moved && g.inside) useTransport.getState().toggleCycle();
  };

  return (
    <div ref={box} className={styles.ruler} data-qh="ruler" data-testid="ruler" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
      <canvas ref={canvas} style={{ display: 'block' }} />
    </div>
  );
}
