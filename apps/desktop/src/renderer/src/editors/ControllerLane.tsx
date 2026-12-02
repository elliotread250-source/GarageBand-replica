import { type ControllerEvent, type MidiRegion, setControllers } from '@gbr/model';
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { edit } from '../state/project';
import { prepareCanvas } from '../tracks/geometry';
import styles from './Editor.module.css';
import { usePianoRoll } from './piano-roll-state';

export const LANE_CONTROLLERS: { id: number; key: string }[] = [
  { id: 1, key: 'modulation' },
  { id: -1, key: 'pitchBend' },
  { id: 64, key: 'sustain' },
  { id: 11, key: 'expression' },
  { id: 4, key: 'footControl' },
  { id: -2, key: 'aftertouch' },
  { id: 7, key: 'volume' },
  { id: 10, key: 'pan' },
];

const maxValue = (controller: number) => (controller === -1 ? 16383 : 127);
const HIT = 6;

/** Draws and edits one controller's events for the region: Ctrl+click adds a point, drag moves it, double-click removes it. */
export function ControllerLane({ region, scrollX, ppt }: { region: MidiRegion; scrollX: number; ppt: number }) {
  const controller = usePianoRoll((s) => s.laneController);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [preview, setPreview] = useState<ControllerEvent[] | null>(null);
  const drag = useRef<{ index: number } | null>(null);
  const all = preview ?? region.controllers;
  const events = all.filter((c) => c.controller === controller);
  const absX = (tick: number) => (region.start + tick - region.offset) * ppt - scrollX;

  useEffect(() => {
    const el = canvas.current;
    const holder = box.current;
    if (!el || !holder) return;
    const w = holder.clientWidth;
    const h = holder.clientHeight;
    const ctx = prepareCanvas(el, w, h);
    if (!ctx) return;
    ctx.fillStyle = '#242427';
    ctx.fillRect(0, 0, w, h);
    const max = maxValue(controller);
    const yOf = (v: number) => h - 4 - (v / max) * (h - 8);
    if (controller === -1) {
      ctx.fillStyle = '#3a3a3e';
      ctx.fillRect(0, Math.round(yOf(8192)), w, 1);
    }
    // Step line from point to point, then the points.
    ctx.strokeStyle = '#64d2ff';
    ctx.beginPath();
    let lastY = yOf(controller === -1 ? 8192 : 0);
    ctx.moveTo(0, lastY);
    for (const c of events) {
      const x = absX(c.tick);
      ctx.lineTo(x, lastY);
      lastY = yOf(c.value);
      ctx.lineTo(x, lastY);
    }
    ctx.lineTo(w, lastY);
    ctx.stroke();
    ctx.fillStyle = '#64d2ff';
    for (const c of events) {
      ctx.beginPath();
      ctx.arc(absX(c.tick), yOf(c.value), 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  const valueAt = (y: number) => {
    const h = box.current!.clientHeight;
    return Math.max(0, Math.min(maxValue(controller), Math.round(((h - 4 - y) / (h - 8)) * maxValue(controller))));
  };
  const local = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const hit = (x: number) => events.findIndex((c) => Math.abs(absX(c.tick) - x) <= HIT);
  const others = () => region.controllers.filter((c) => c.controller !== controller);
  const save = (label: string, list: ControllerEvent[]) => edit(label, (d) => setControllers(d, region.id, [...others(), ...list]));

  return (
    <div className={styles.lane} data-testid="controller-lane">
      <div className={styles.laneHead}>
        <select
          value={controller}
          aria-label={t('editor.controller')}
          onChange={(e) => usePianoRoll.setState({ laneController: Number(e.target.value) })}
          data-testid="lane-controller"
        >
          {LANE_CONTROLLERS.map((c) => <option key={c.id} value={c.id}>{t(`editor.cc.${c.key}`)}</option>)}
          {Array.from({ length: 128 }, (_, i) => i).filter((i) => !LANE_CONTROLLERS.some((c) => c.id === i)).map((i) => <option key={i} value={i}>CC {i}</option>)}
        </select>
      </div>
      <div
        ref={box}
        className={styles.laneCanvas}
        data-testid="controller-canvas"
        onPointerDown={(e) => {
          const { x, y } = local(e);
          const index = hit(x);
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          if (index >= 0) {
            drag.current = { index };
            return;
          }
          if (e.ctrlKey || e.metaKey) {
            const tick = Math.max(0, Math.round((x + scrollX) / ppt - region.start + region.offset));
            save(t('undo.addControllerPoint'), [...events, { tick, controller, value: valueAt(y) }]);
          }
        }}
        onPointerMove={(e) => {
          const g = drag.current;
          if (!g) return;
          const { x, y } = local(e);
          const tick = Math.max(0, Math.round((x + scrollX) / ppt - region.start + region.offset));
          const moved = events.map((c, i) => (i === g.index ? { ...c, tick, value: valueAt(y) } : c));
          setPreview([...others(), ...moved]);
        }}
        onPointerUp={() => {
          drag.current = null;
          if (preview) save(t('undo.moveControllerPoint'), preview.filter((c) => c.controller === controller));
          setPreview(null);
        }}
        onDoubleClick={(e) => {
          const index = hit(local(e).x);
          if (index >= 0) save(t('undo.deleteControllerPoint'), events.filter((_, i) => i !== index));
        }}
      >
        <canvas ref={canvas} style={{ display: 'block' }} />
      </div>
    </div>
  );
}
