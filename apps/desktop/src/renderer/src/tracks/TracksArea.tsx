import { GlobalTracks } from '../automation/GlobalTracks';
import { moveTrack } from '@gbr/model';
import { useEffect, useRef, useState } from 'react';
import { CommandButton } from '../components/CommandButton';
import { t } from '../i18n';
import { edit, useProject, view } from '../state/project';
import { useView } from '../state/view';
import { HEADER_WIDTH, MAX_ZOOM, MIN_ZOOM, trackHeight } from './geometry';
import { Lanes } from './Lanes';
import { Ruler } from './Ruler';
import { TrackHeader } from './TrackHeader';
import styles from './Tracks.module.css';

/** Zoom slider position (0..1) on a log scale. */
const zoomToSlider = (z: number) => Math.log(z / MIN_ZOOM) / Math.log(MAX_ZOOM / MIN_ZOOM);
const sliderToZoom = (p: number) => MIN_ZOOM * Math.pow(MAX_ZOOM / MIN_ZOOM, p);

export function TracksArea() {
  const doc = useProject((s) => s.doc);
  const scrollY = useView((s) => s.scrollY);
  const automation = useView((s) => s.automation);
  const catchOn = useView((s) => s.catchPlayhead);
  const h = trackHeight(doc);
  const anySolo = doc.tracks.some((tr) => tr.solo);
  const [reorder, setReorder] = useState<{ from: number; to: number; pointerY: number } | null>(null);
  const headersRef = useRef<HTMLDivElement>(null);

  // Wheel over the headers scrolls the lanes.
  useEffect(() => {
    const el = headersRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const lanes = document.querySelector<HTMLElement>('[data-testid="lanes"]');
      if (!lanes || e.ctrlKey) return;
      lanes.scrollTop += e.deltaY;
      e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const startReorder = (e: React.PointerEvent, index: number) => {
    const startY = e.clientY;
    const el = e.currentTarget as HTMLElement;
    const pointerId = e.pointerId;
    let state = { from: index, to: index, pointerY: 0 };
    let active = false;
    const move = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      if (!active && Math.abs(dy) < 5) return;
      // Capture only once the pointer really moves, so clicks and double-clicks on the name still work.
      if (!active && el.isConnected) el.setPointerCapture(pointerId);
      active = true;
      const to = Math.max(0, Math.min(doc.tracks.length - 1, Math.round(index + dy / h)));
      state = { from: index, to, pointerY: dy };
      setReorder(state);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      setReorder(null);
      if (active && state.to !== state.from) {
        const id = doc.tracks[state.from]!.id;
        edit(t('undo.moveTrack'), (d) => moveTrack(d, id, state.to));
      }
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    window.addEventListener('pointerup', up, { once: true });
  };

  const topFor = (i: number) => {
    if (!reorder) return i * h;
    if (i === reorder.from) return reorder.from * h + reorder.pointerY;
    if (reorder.from < reorder.to && i > reorder.from && i <= reorder.to) return (i - 1) * h;
    if (reorder.from > reorder.to && i < reorder.from && i >= reorder.to) return (i + 1) * h;
    return i * h;
  };

  return (
    <section className={styles.area} aria-label={t('qh.tracksArea.title')} data-testid="tracks-area">
      <div className={styles.headerRow}>
        <div className={styles.tools} style={{ width: HEADER_WIDTH }}>
          <CommandButton command="track.new" qh="addTrack" icon="plus" />
          <CommandButton command="mix.showAutomation" qh="automation" icon="automation" pressed={automation} />
          <CommandButton command="view.catchPlayhead" qh="catch" icon="catch" pressed={catchOn} />
        </div>
        <Ruler />
        <div className={styles.zoom} data-qh="zoom">
          <input
            type="range"
            min={0}
            max={1}
            step={0.001}
            value={zoomToSlider(doc.ui.zoom)}
            aria-label={t('qh.zoom.title')}
            data-testid="zoom"
            onChange={(e) => {
              const v = useView.getState();
              const centreTick = (v.scrollX + v.viewWidth / 2) / (doc.ui.zoom / 960);
              const zoom = sliderToZoom(Number(e.target.value));
              view((d) => {
                d.ui.zoom = zoom;
              });
              v.requestScrollX(centreTick * (zoom / 960) - v.viewWidth / 2);
            }}
          />
        </div>
      </div>
      <GlobalTracks />
      <div className={styles.body}>
        <div ref={headersRef} className={styles.headers} style={{ width: HEADER_WIDTH }} role="grid" aria-label={t('tracks.headers')}>
          <div className={styles.headersInner} style={{ transform: `translateY(${-scrollY}px)`, height: doc.tracks.length * h }}>
            {doc.tracks.map((track, i) => (
              <TrackHeader
                key={track.id}
                track={track}
                index={i}
                top={topFor(i)}
                height={h}
                selected={track.id === doc.ui.selectedTrackId}
                anySolo={anySolo}
                onReorderStart={startReorder}
                dragging={reorder?.from === i}
              />
            ))}
          </div>
        </div>
        <Lanes />
      </div>
    </section>
  );
}
