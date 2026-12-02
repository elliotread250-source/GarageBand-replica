import { type MidiRegion, type Note, type Project, newId, setNotes } from '@gbr/model';
import { ticksPerBar, ticksPerBeat } from '@gbr/shared';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { audio } from '../audio/engine-client';
import { slotOf } from '../audio/engine-sync';
import { t } from '../i18n';
import { edit, useProject } from '../state/project';
import { useTransport } from '../state/transport';
import { prepareCanvas, readColors } from '../tracks/geometry';
import { ControllerLane } from './ControllerLane';
import styles from './Editor.module.css';
import { editorSnap, gridStep, isBlackKey, isVisible, noteStart, velocityColor } from './notes-util';
import { usePianoRoll } from './piano-roll-state';
import { type LitKey, drawPianoKeys } from './keyboard-draw';
import { useLiveNotes } from '../audio/live-notes';

export const ROW = 12;
const KEYS_W = 76;
const EDGE = 4;

interface Props {
  region: MidiRegion;
  trackId: string;
  isDrumKit?: boolean;
}

type Drag =
  | { kind: 'move'; x0: number; y0: number; started: boolean; copy: boolean; axis: 'free' | 'x' | 'y' }
  | { kind: 'start' | 'end'; x0: number; anchor: Note }
  | { kind: 'rubber'; x0: number; y0: number; x1: number; y1: number; base: readonly string[] };

/** Audition a note on this track (the "MIDI Out" behaviour of the editor). */
function audition(trackId: string, pitch: number, velocity: number): void {
  const slot = slotOf(trackId);
  if (slot === undefined || !usePianoRoll.getState().midiOut) return;
  audio.noteOn(pitch, velocity / 127, slot);
  setTimeout(() => audio.noteOff(pitch, slot), 260);
}

export function PianoRoll({ region, trackId }: Props) {
  const doc = useProject((s) => s.doc);
  const zoom = usePianoRoll((s) => s.zoom);
  const selected = usePianoRoll((s) => s.selected);
  const showLane = usePianoRoll((s) => s.showLane);
  const scroller = useRef<HTMLDivElement>(null);
  const gridCanvas = useRef<HTMLCanvasElement>(null);
  const keysCanvas = useRef<HTMLCanvasElement>(null);
  const rulerCanvas = useRef<HTMLCanvasElement>(null);
  const rulerBox = useRef<HTMLDivElement>(null);
  const colors = useRef(readColors());
  const [size, setSize] = useState({ w: 600, h: 200 });
  const [scroll, setScroll] = useState({ x: 0, y: 0 });
  const [preview, setPreview] = useState<Note[] | null>(null);
  const [rubber, setRubber] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const lastLength = useRef(0);
  const ppt = zoom / 960;
  const notes = preview ?? region.notes;
  const contentW = Math.max(size.w + 1, (region.start + Math.max(region.length, region.loopLength) + ticksPerBar(doc.timeSignature) * 4) * ppt);
  const contentH = 128 * ROW;

  // Selection belongs to one region.
  useEffect(() => {
    usePianoRoll.getState().setRegion(region.id);
  }, [region.id]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Scroll to the region and centre its notes when a different region opens.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const pitches = region.notes.map((n) => n.pitch);
    const mid = pitches.length ? (Math.min(...pitches) + Math.max(...pitches)) / 2 : 60;
    el.scrollTop = Math.max(0, (127 - mid) * ROW - el.clientHeight / 2);
    el.scrollLeft = Math.max(0, region.start * ppt - 40);
    setScroll({ x: el.scrollLeft, y: el.scrollTop });
    // Only on region change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region.id]);

  // Grid and notes.
  useEffect(() => {
    const canvas = gridCanvas.current;
    if (!canvas) return;
    const ctx = prepareCanvas(canvas, size.w, size.h);
    if (!ctx) return;
    const c = colors.current;
    const { x: sx, y: sy } = scroll;
    ctx.fillStyle = '#2b2b2e';
    ctx.fillRect(0, 0, size.w, size.h);
    // Black-key rows are darker.
    const firstPitch = Math.min(127, 127 - Math.floor(sy / ROW));
    for (let p = firstPitch; p >= 0; p--) {
      const y = (127 - p) * ROW - sy;
      if (y > size.h) break;
      if (isBlackKey(p)) {
        ctx.fillStyle = '#242427';
        ctx.fillRect(0, y, size.w, ROW);
      }
      if (p % 12 === 0) {
        ctx.fillStyle = '#3a3a3e';
        ctx.fillRect(0, y + ROW - 1, size.w, 1);
      }
    }
    // While notes are dragged, their rows light up across the grid, in line with the lit keys.
    if (preview && drag.current?.kind === 'move' && drag.current.started) {
      const selIds = new Set(selected);
      ctx.fillStyle = 'rgba(10,132,255,0.16)';
      for (const p of new Set(preview.filter((n) => selIds.has(n.id)).map((n) => n.pitch))) ctx.fillRect(0, (127 - p) * ROW - sy, size.w, ROW);
    }
    // Outside the region is shaded.
    const rx = region.start * ppt - sx;
    const rEnd = (region.start + region.length) * ppt - sx;
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    if (rx > 0) ctx.fillRect(0, 0, rx, size.h);
    if (rEnd < size.w) ctx.fillRect(rEnd, 0, size.w - rEnd, size.h);
    // Vertical grid.
    const bar = ticksPerBar(doc.timeSignature);
    const beat = ticksPerBeat(doc.timeSignature);
    const step = gridStep(doc, zoom);
    const first = Math.floor(sx / ppt / step) * step;
    for (let tk = first; tk * ppt - sx < size.w; tk += step) {
      const x = Math.floor(tk * ppt - sx) + 0.5;
      ctx.strokeStyle = tk % bar === 0 ? c['grid-bar']! : tk % beat === 0 ? '#3c3c40' : '#333336';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size.h);
      ctx.stroke();
    }
    // Later loop passes are drawn faded so the repetition is visible but not editable.
    const passes = region.loopLength > region.length ? Math.ceil(region.loopLength / region.length) : 1;
    const sel = new Set(selected);
    for (let pass = passes - 1; pass >= 0; pass--) {
      for (const n of notes) {
        if (!isVisible(region, n)) continue;
        const x = (noteStart(region, n) + pass * region.length) * ppt - sx;
        const w = Math.max(3, n.length * ppt - 1);
        const y = (127 - n.pitch) * ROW - sy + 1;
        if (x > size.w || x + w < 0 || y > size.h || y + ROW < 0) continue;
        ctx.globalAlpha = pass === 0 ? 1 : 0.3;
        ctx.fillStyle = velocityColor(n.velocity);
        ctx.beginPath();
        ctx.roundRect(x, y, w, ROW - 2, 3);
        ctx.fill();
        // A line inside the note whose length also shows the velocity.
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(x + 2, y + (ROW - 2) / 2 - 0.75, Math.max(1, (w - 4) * (n.velocity / 127)), 1.5);
        if (pass === 0 && sel.has(n.id)) {
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      }
    }
    ctx.globalAlpha = 1;
    if (rubber) {
      ctx.fillStyle = 'rgba(10,132,255,0.15)';
      ctx.strokeStyle = c.accent!;
      const x = Math.min(rubber.x0, rubber.x1);
      const y = Math.min(rubber.y0, rubber.y1);
      ctx.fillRect(x, y, Math.abs(rubber.x1 - rubber.x0), Math.abs(rubber.y1 - rubber.y0));
      ctx.strokeRect(x + 0.5, y + 0.5, Math.abs(rubber.x1 - rubber.x0), Math.abs(rubber.y1 - rubber.y0));
    }
  }, [notes, preview, region, selected, scroll, size, zoom, doc, ppt, rubber]);

  // What the keyboard on the left lights up: the key you hold, the notes you drag (with their names), the notes
  // sounding as the song plays, what you play live, and the pitches of the selected notes.
  const keysState = useRef({ scrollY: 0, h: 0, region, preview: null as Note[] | null, dragging: false, pressed: null as number | null });
  keysState.current = { ...keysState.current, scrollY: scroll.y, h: size.h, region, preview, dragging: Boolean(preview && drag.current?.kind === 'move' && drag.current.started) };
  useEffect(() => {
    let raf = 0;
    let last = '';
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const canvas = keysCanvas.current;
      if (!canvas) return;
      const ks = keysState.current;
      const lit = new Map<number, LitKey>();
      const sel = new Set(usePianoRoll.getState().selected);
      if (!ks.dragging) for (const n of ks.region.notes) if (sel.has(n.id) && isVisible(ks.region, n)) lit.set(n.pitch, { colour: '#7db7ff' });
      const held = useLiveNotes.getState().held;
      for (const p of Object.keys(held)) lit.set(Number(p), { colour: '#ffb340' });
      const tr = useTransport.getState();
      if (tr.playing) {
        const r = ks.region;
        const passes = r.loopLength > r.length ? Math.ceil(r.loopLength / r.length) : 1;
        for (const n of r.notes) {
          if (!isVisible(r, n)) continue;
          for (let pass = 0; pass < passes; pass++) {
            const s0 = noteStart(r, n) + pass * r.length;
            if (tr.tick >= s0 && tr.tick < s0 + n.length) lit.set(n.pitch, { colour: '#30d158' });
          }
        }
      }
      if (ks.dragging && ks.preview) {
        const lead = ks.preview.find((n) => sel.has(n.id));
        for (const n of ks.preview) if (sel.has(n.id)) lit.set(n.pitch, { colour: '#0a84ff', label: n === lead });
      }
      if (ks.pressed !== null) lit.set(ks.pressed, { colour: '#0a84ff', label: true });
      const key = `${ks.scrollY}|${ks.h}|${[...lit].map(([p, k]) => `${p}${k.colour}${k.label ? 'L' : ''}`).join(',')}`;
      if (key === last) return;
      last = key;
      // Lit keys as data too, for tests and assistive tools: "64" or "64*" for the named (dragged) key.
      const box = canvas.parentElement;
      if (box) box.dataset.lit = [...lit].map(([p, k]) => `${p}${k.label ? '*' : ''}`).join(',');
      const ctx = prepareCanvas(canvas, KEYS_W, ks.h);
      if (!ctx) return;
      drawPianoKeys(ctx, { width: KEYS_W, height: ks.h, row: ROW, scrollY: ks.scrollY, lit });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Ruler with the playhead.
  useEffect(() => {
    let raf = 0;
    let last = '';
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const canvas = rulerCanvas.current;
      const box = rulerBox.current;
      if (!canvas || !box) return;
      const tick = useTransport.getState().tick;
      const key = `${tick}|${scroll.x}|${box.clientWidth}|${zoom}`;
      if (key === last) return;
      last = key;
      const w = box.clientWidth;
      const ctx = prepareCanvas(canvas, w, 22);
      if (!ctx) return;
      ctx.fillStyle = colors.current['ruler-bg']!;
      ctx.fillRect(0, 0, w, 22);
      const bar = ticksPerBar(useProject.getState().doc.timeSignature);
      ctx.font = '10px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = colors.current['ruler-text']!;
      for (let b = Math.floor(scroll.x / ppt / bar); b * bar * ppt - scroll.x < w; b++) {
        const x = Math.floor(b * bar * ppt - scroll.x) + 0.5;
        ctx.fillRect(x, 10, 1, 12);
        ctx.fillText(String(b + 1), x + 3, 16);
      }
      const px = Math.max(0, tick) * ppt - scroll.x;
      ctx.fillStyle = colors.current.playhead!;
      ctx.fillRect(Math.round(px), 0, 1, 22);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [scroll.x, zoom, ppt]);

  const local = (e: { clientX: number; clientY: number }) => {
    const rect = scroller.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const tickAt = (x: number) => (x + scroll.x) / ppt;
  const pitchAt = (y: number) => Math.max(0, Math.min(127, 127 - Math.floor((y + scroll.y) / ROW)));
  const contentTick = (abs: number) => abs - region.start + region.offset;

  const hitNote = (x: number, y: number): { note: Note; zone: 'start' | 'end' | 'body' } | null => {
    const pitch = pitchAt(y);
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i]!;
      if (n.pitch !== pitch || !isVisible(region, n)) continue;
      const nx = noteStart(region, n) * ppt - scroll.x;
      const nw = Math.max(3, n.length * ppt);
      if (x < nx || x > nx + nw) continue;
      // Very short notes are all body, so they can always be grabbed and moved.
      const edge = nw < 12 ? 0 : Math.min(EDGE, nw / 4);
      return { note: n, zone: x > nx + nw - edge ? 'end' : x < nx + edge ? 'start' : 'body' };
    }
    return null;
  };

  const commit = (label: string, next: readonly Note[]) => edit(label, (d) => setNotes(d, region.id, next));

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    (e.currentTarget.closest('[data-editor]') as HTMLElement | null)?.focus();
    const { x, y } = local(e);
    const hit = hitNote(x, y);
    const st = usePianoRoll.getState();
    if (hit) {
      if (e.shiftKey && !e.altKey) st.toggle(hit.note.id);
      else if (!st.selected.includes(hit.note.id)) st.select([hit.note.id]);
      audition(trackId, hit.note.pitch, hit.note.velocity);
      lastLength.current = hit.note.length;
      if (hit.zone === 'body') drag.current = { kind: 'move', x0: x, y0: y, started: false, copy: false, axis: 'free' };
      else drag.current = { kind: hit.zone, x0: x, anchor: hit.note };
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      // Pencil: create a note of the last edited length at the grid position.
      const doc0 = useProject.getState().doc;
      const length = lastLength.current || gridStep(doc0, zoom);
      const start = editorSnap(doc0, zoom, tickAt(x) - (doc0.ui.snap ? gridStep(doc0, zoom) / 2 : 0), false);
      const note: Note = { id: newId('n'), tick: Math.max(0, contentTick(start)), length, pitch: pitchAt(y), velocity: 100 };
      commit(t('undo.createNote'), [...region.notes, note]);
      st.select([note.id]);
      audition(trackId, note.pitch, note.velocity);
      return;
    }
    if (!e.shiftKey) st.select([]);
    drag.current = { kind: 'rubber', x0: x, y0: y, x1: x, y1: y, base: e.shiftKey ? st.selected : [] };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const { x, y } = local(e);
    const g = drag.current;
    if (!g) {
      const hit = hitNote(x, y);
      (e.currentTarget as HTMLElement).style.cursor = hit && hit.zone !== 'body' ? 'col-resize' : e.ctrlKey ? 'crosshair' : 'default';
      return;
    }
    const d = useProject.getState().doc;
    const sel = new Set(usePianoRoll.getState().selected);
    if (g.kind === 'rubber') {
      g.x1 = x;
      g.y1 = y;
      setRubber({ x0: g.x0, y0: g.y0, x1: x, y1: y });
      const t0 = tickAt(Math.min(g.x0, x));
      const t1 = tickAt(Math.max(g.x0, x));
      const pHi = pitchAt(Math.min(g.y0, y));
      const pLo = pitchAt(Math.max(g.y0, y));
      const ids = region.notes.filter((n) => isVisible(region, n) && n.pitch >= pLo && n.pitch <= pHi && noteStart(region, n) < t1 && noteStart(region, n) + n.length > t0).map((n) => n.id);
      usePianoRoll.getState().select([...g.base, ...ids]);
      return;
    }
    if (g.kind === 'move') {
      if (!g.started && Math.abs(x - g.x0) < 3 && Math.abs(y - g.y0) < 3) return;
      if (!g.started && e.shiftKey) g.axis = Math.abs(x - g.x0) > Math.abs(y - g.y0) ? 'x' : 'y';
      g.started = true;
      g.copy = e.altKey;
      const lead = region.notes.find((n) => sel.has(n.id));
      if (!lead) return;
      const leadStart = noteStart(region, lead);
      const dt = g.axis === 'y' ? 0 : editorSnap(d, zoom, leadStart + (x - g.x0) / ppt, e.ctrlKey) - leadStart;
      const dp = g.axis === 'x' ? 0 : Math.round(-(y - g.y0) / ROW);
      const moved = region.notes
        .filter((n) => sel.has(n.id))
        .map((n) => ({ ...n, id: g.copy ? newId('n') : n.id, tick: Math.max(0, n.tick + dt), pitch: Math.max(0, Math.min(127, n.pitch + dp)) }));
      const rest = g.copy ? region.notes : region.notes.filter((n) => !sel.has(n.id));
      setPreview([...rest, ...moved]);
      const prevLead = preview?.find((n) => n.id === lead.id);
      if (dp !== 0 && prevLead && prevLead.pitch !== lead.pitch + dp) audition(trackId, lead.pitch + dp, lead.velocity);
      return;
    }
    // Resize every selected note by the same amount the grabbed note changes.
    const tick = editorSnap(d, zoom, tickAt(x), e.ctrlKey);
    const anchorStart = noteStart(region, g.anchor);
    const resized = region.notes.map((n) => {
      if (!sel.has(n.id)) return n;
      if (g.kind === 'end') {
        const delta = tick - (anchorStart + g.anchor.length);
        return { ...n, length: Math.max(10, n.length + delta) };
      }
      const delta = Math.min(tick - anchorStart, n.length - 10);
      return { ...n, tick: Math.max(0, n.tick + delta), length: Math.max(10, n.length - delta) };
    });
    setPreview(resized);
  };

  const onPointerUp = () => {
    const g = drag.current;
    drag.current = null;
    setRubber(null);
    const result = preview;
    setPreview(null);
    if (!g || g.kind === 'rubber' || !result) return;
    if (g.kind === 'move' && !g.started) return;
    if (g.kind === 'move' && g.copy) {
      const ids = new Set(region.notes.map((n) => n.id));
      usePianoRoll.getState().select(result.filter((n) => !ids.has(n.id)).map((n) => n.id));
    }
    const label = g.kind === 'move' ? (g.copy ? t('undo.copyNotes') : t('undo.moveNotes')) : t('undo.resizeNotes');
    const anchor = g.kind !== 'move' ? result.find((n) => n.id === g.anchor.id) : null;
    if (anchor) lastLength.current = anchor.length;
    commit(label, result);
  };

  const onKeyDown = (e: KeyboardEvent | React.KeyboardEvent) => {
    const st = usePianoRoll.getState();
    const sel = new Set(st.selected);
    const d = useProject.getState().doc;
    const transform = (label: string, fn: (n: Note) => Note) => {
      if (sel.size === 0) return;
      const next = region.notes.map((n) => (sel.has(n.id) ? fn(n) : n));
      commit(label, next);
      // Hear where the first selected note went.
      const lead = next.find((n) => sel.has(n.id));
      if (lead) audition(trackId, lead.pitch, lead.velocity);
    };
    const arrow = e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight';
    let handled = true;
    if ((e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey) {
      // In the editor Delete only ever removes notes, never the region behind them.
      if (sel.size) commit(t('undo.deleteNotes'), region.notes.filter((n) => !sel.has(n.id)));
      st.select([]);
    } else if (e.ctrlKey && e.key.toLowerCase() === 'a') st.select(region.notes.filter((n) => isVisible(region, n)).map((n) => n.id));
    else if (arrow && !e.ctrlKey && sel.size > 0 && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      // Up and Down move the selected notes a semitone (Shift: an octave).
      const amount = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1);
      transform(t('undo.transposeNotes'), (n) => ({ ...n, pitch: Math.max(0, Math.min(127, n.pitch + amount)) }));
    } else if (arrow && !e.ctrlKey && sel.size > 0) {
      // Left and Right move them by one grid step.
      const step = gridStep(d, zoom) * (e.key === 'ArrowRight' ? 1 : -1);
      transform(t('undo.nudgeNotes'), (n) => ({ ...n, tick: Math.max(0, n.tick + step) }));
    } else if (e.key === 'Escape' && sel.size > 0) st.select([]);
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // Register for keys pressed anywhere in the editor pane (inspector included).
  const keyRef = useRef(onKeyDown);
  keyRef.current = onKeyDown;
  useEffect(() => {
    usePianoRoll.setState({ keyHandler: (e) => keyRef.current(e) });
    return () => usePianoRoll.setState({ keyHandler: null });
  }, []);

  // The keyboard on the left plays like a real one: press and hold a key, slide to play the next.
  const keyPitchAt = (e: React.PointerEvent | React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return pitchAt(e.clientY - rect.top);
  };
  const pressKey = (pitch: number | null) => {
    const ks = keysState.current;
    if (ks.pressed === pitch) return;
    const slot = slotOf(trackId);
    if (ks.pressed !== null && slot !== undefined) audio.noteOff(ks.pressed, slot);
    ks.pressed = pitch;
    if (pitch !== null && slot !== undefined) audio.noteOn(pitch, 100 / 127, slot);
  };
  const onKeysPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pressKey(keyPitchAt(e));
  };
  const onKeysPointerMove = (e: React.PointerEvent) => {
    if (keysState.current.pressed !== null) pressKey(keyPitchAt(e));
  };
  const onKeysPointerUp = () => pressKey(null);
  const onKeysDoubleClick = (e: React.MouseEvent) => {
    // Double-click a key to select every note of that pitch (Shift adds them to the selection).
    const pitch = keyPitchAt(e);
    const ids = region.notes.filter((n) => n.pitch === pitch && isVisible(region, n)).map((n) => n.id);
    if (e.shiftKey) usePianoRoll.getState().select([...usePianoRoll.getState().selected, ...ids]);
    else usePianoRoll.getState().select(ids);
  };

  return (
    <div className={styles.editor} tabIndex={0} data-editor="piano-roll" aria-label={t('cmd.editor.pianoRoll')}>
      <div className={styles.rulerRow}>
        <div className={styles.corner} />
        <div ref={rulerBox} className={styles.rulerCanvas}>
          <canvas ref={rulerCanvas} style={{ display: 'block' }} />
        </div>
      </div>
      <div className={styles.grid}>
        <div
          className={styles.keys}
          style={{ width: KEYS_W }}
          onPointerDown={onKeysPointerDown}
          onPointerMove={onKeysPointerMove}
          onPointerUp={onKeysPointerUp}
          onPointerCancel={onKeysPointerUp}
          onDoubleClick={onKeysDoubleClick}
          onWheel={(e) => {
            if (scroller.current) scroller.current.scrollTop += e.deltaY;
          }}
          data-testid="piano-roll-keys"
        >
          <canvas ref={keysCanvas} style={{ display: 'block' }} />
        </div>
        <div
          ref={scroller}
          className={styles.scroller}
          tabIndex={-1}
          data-testid="piano-roll"
          data-qh="pianoRoll"
          onScroll={(e) => setScroll({ x: e.currentTarget.scrollLeft, y: e.currentTarget.scrollTop })}
          onWheel={(e) => {
            if (!e.ctrlKey) return;
            const next = Math.max(8, Math.min(800, zoom * Math.pow(1.0015, -e.deltaY)));
            usePianoRoll.setState({ zoom: next });
          }}
        >
          <div className={styles.content} style={{ width: contentW, height: contentH }}>
            <div className={styles.sticky} style={{ width: size.w, height: size.h }}>
              <canvas
                ref={gridCanvas}
                className={styles.layer}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              />
            </div>
          </div>
        </div>
      </div>
      {showLane ? <ControllerLane region={region} scrollX={scroll.x} ppt={ppt} /> : null}
    </div>
  );
}

export type { Project };
