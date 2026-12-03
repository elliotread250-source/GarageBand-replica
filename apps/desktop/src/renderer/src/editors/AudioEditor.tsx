import { type AudioRegion, QUANTIZE_VALUES, type QuantizeValue, type Track, deleteRange, setFlexMarkers, findRegion, regionEnd, resizeRegion, setRegions, splitRegions, visibleLength } from '@gbr/model';
import { PPQ, ticksPerBar } from '@gbr/shared';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { clipData, useClips } from '../audio/clips';
import { audio } from '../audio/engine-client';
import { t } from '../i18n';
import { edit, endGesture, useProject } from '../state/project';
import { useSelection } from '../state/selection';
import { useTransport } from '../state/transport';
import { prepareCanvas } from '../tracks/geometry';
import { docTempoMap, drawWaveform } from '../tracks/waveform';
import styles from './Editor.module.css';
import { flexMap, transientsOf } from './flex';
import { showContextMenu } from '../components/Menu';

const RULER = 18;
const EDGE = 5;

interface AudioEditorState {
  /** Pixels per quarter note. */
  zoom: number;
  /** Marquee selection in ticks, or null. */
  range: { from: number; to: number } | null;
  tab: 'track' | 'region';
}

export const useAudioEditor = create<AudioEditorState>(() => ({ zoom: 60, range: null, tab: 'region' }));

function setTrackAudio(trackId: string, change: Partial<Pick<Track, 'pitchCorrection' | 'flex'>>, label: string, coalesce?: string): void {
  edit(label, (d) => {
    const tr = d.tracks.find((x) => x.id === trackId);
    if (tr) Object.assign(tr, change);
  }, coalesce ? { coalesce } : undefined);
}

/** Track and Region tabs (spec 9). */
function AudioInspector({ region, track }: { region: AudioRegion; track: Track }) {
  const tab = useAudioEditor((s) => s.tab);
  const ids = [region.id];
  const pc = track.pitchCorrection ?? { amount: 0, limitToKey: false };
  const q = region.quantize ?? { grid: 'off' as QuantizeValue, strength: 100 };
  return (
    <aside className={styles.inspector} aria-label={t('editor.inspector')} data-qh="audioEditor">
      <div className={styles.inspectorTabs} role="group">
        <button aria-pressed={tab === 'track'} onClick={() => useAudioEditor.setState({ tab: 'track' })}>{t('audioEditor.track')}</button>
        <button aria-pressed={tab === 'region'} onClick={() => useAudioEditor.setState({ tab: 'region' })}>{t('audioEditor.region')}</button>
      </div>
      {tab === 'track' ? (
        <>
          <label className={styles.field}>
            {t('audioEditor.pitchCorrection')}
            <div className={styles.fieldRow}>
              <input
                type="range"
                min={0}
                max={100}
                value={pc.amount}
                aria-label={t('audioEditor.pitchCorrection')}
                onChange={(e) => setTrackAudio(track.id, { pitchCorrection: { ...pc, amount: Number(e.target.value) } }, t('audioEditor.pitchCorrection'), `pc:${track.id}`)}
                onPointerUp={endGesture}
                data-testid="audio-pitch-correction"
              />
              <span className={styles.value}>{pc.amount}</span>
            </div>
          </label>
          <label className={styles.field}>
            <span>
              <input type="checkbox" checked={pc.limitToKey} onChange={(e) => setTrackAudio(track.id, { pitchCorrection: { ...pc, limitToKey: e.target.checked } }, t('audioEditor.limitToKey'))} data-testid="audio-limit-key" /> {t('audioEditor.limitToKey')}
            </span>
          </label>
          <label className={styles.field}>
            <span>
              <input type="checkbox" checked={Boolean(track.flex)} onChange={(e) => setTrackAudio(track.id, { flex: e.target.checked }, t('audioEditor.enableFlex'))} data-testid="audio-flex" /> {t('audioEditor.enableFlex')}
            </span>
          </label>
        </>
      ) : (
        <>
          <label className={styles.field}>
            {t('editor.name')}
            <input
              type="text"
              key={region.id}
              defaultValue={region.name}
              aria-label={t('editor.name')}
              onBlur={(e) => e.target.value !== region.name && edit(t('undo.renameRegion'), (d) => setRegions(d, ids, { name: e.target.value }))}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
            />
          </label>
          <label className={styles.field}>
            {t('editor.timeQuantize')}
            <select
              value={q.grid}
              aria-label={t('editor.timeQuantize')}
              data-testid="audio-quantize"
              onChange={(e) => edit(t('undo.quantize'), (d) => setRegions(d, ids, { quantize: { grid: e.target.value as QuantizeValue, strength: q.strength } }))}
            >
              {QUANTIZE_VALUES.map((v) => <option key={v} value={v}>{v === 'off' ? t('editor.off') : v}</option>)}
            </select>
          </label>
          <label className={styles.field}>
            {t('editor.strength')}
            <div className={styles.fieldRow}>
              <input type="range" min={0} max={100} value={q.strength} aria-label={t('editor.strength')} disabled={q.grid === 'off'} onChange={(e) => edit(t('undo.quantize'), (d) => setRegions(d, ids, { quantize: { grid: q.grid, strength: Number(e.target.value) } }), { coalesce: `aqs:${region.id}` })} onPointerUp={endGesture} />
              <span className={styles.value}>{q.strength}</span>
            </div>
          </label>
          <label className={styles.field}>
            {t('editor.transpose')}
            <div className={styles.fieldRow}>
              <input type="range" min={-12} max={12} value={region.transpose} aria-label={t('editor.transpose')} onChange={(e) => edit(t('undo.transpose'), (d) => setRegions(d, ids, { transpose: Number(e.target.value) }), { coalesce: `atr:${region.id}` })} onPointerUp={endGesture} data-testid="audio-transpose" />
              <span className={styles.value}>{region.transpose > 0 ? `+${region.transpose}` : region.transpose}</span>
            </div>
          </label>
          <label className={styles.field}>
            <span>
              <input type="checkbox" checked={region.followTempo} onChange={(e) => edit(t('audioEditor.followTempo'), (d) => setRegions(d, ids, { followTempo: e.target.checked }))} data-testid="audio-follow-tempo" /> {t('audioEditor.followTempo')}
            </span>
          </label>
          <label className={styles.field}>
            <span>
              <input
                type="checkbox"
                checked={region.reverse}
                onChange={(e) => edit(t('undo.reverse'), (d) => setRegions(d, ids, { reverse: e.target.checked }))}
                data-testid="audio-reverse"
              />{' '}
              {t('audioEditor.reverse')}
            </span>
          </label>
          <label className={styles.field}>
            {t('audioEditor.gain')}
            <div className={styles.fieldRow}>
              <input
                type="range"
                min={-30}
                max={30}
                step={0.5}
                value={region.gainDb}
                onChange={(e) => edit(t('undo.regionGain'), (d) => setRegions(d, ids, { gainDb: Number(e.target.value) }), { coalesce: `gain:${region.id}` })}
                onPointerUp={endGesture}
                aria-label={t('audioEditor.gain')}
                data-testid="audio-gain"
              />
              <span className={styles.value}>{`${region.gainDb > 0 ? '+' : ''}${region.gainDb.toFixed(1)} dB`}</span>
            </div>
          </label>
        </>
      )}
    </aside>
  );
}

/** Zoomable waveform of the region with its own ruler and playhead; marquee, trim, split and delete. */
function AudioWaveform({ region, track, locked }: { region: AudioRegion; track: Track; locked: boolean }) {
  const doc = useProject((s) => s.doc);
  const { zoom, range } = useAudioEditor();
  const clipsVersion = useClips((s) => s.version);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 600, h: 160 });
  const drag = useRef<{ kind: 'range' | 'start' | 'end' | 'flex'; anchor: number; marker?: number } | null>(null);

  const bar = ticksPerBar(doc.timeSignature);
  const viewStart = Math.max(0, Math.floor((region.start - bar / 2) / bar) * bar);
  const ppt = zoom / PPQ;
  const xOf = (tick: number) => (tick - viewStart) * ppt;
  const tickAt = (x: number) => viewStart + x / ppt;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const ppt = zoom / PPQ;
    const xOf = (tick: number) => (tick - viewStart) * ppt;
    const c = canvas.current;
    if (!c) return;
    const ctx = prepareCanvas(c, size.w, size.h);
    if (!ctx) return;
    const css = getComputedStyle(document.documentElement);
    ctx.fillStyle = css.getPropertyValue('--bg-lanes').trim() || '#2a2a2c';
    ctx.fillRect(0, 0, size.w, size.h);
    // Ruler with bar numbers.
    ctx.fillStyle = css.getPropertyValue('--bg-pane-raised').trim() || '#333';
    ctx.fillRect(0, 0, size.w, RULER);
    ctx.fillStyle = css.getPropertyValue('--text-secondary').trim() || '#aaa';
    ctx.font = '10px "Segoe UI", system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (let b = Math.floor(viewStart / bar); xOf(b * bar) < size.w; b++) {
      const x = Math.round(xOf(b * bar)) + 0.5;
      ctx.fillRect(x, 4, 1, size.h);
      ctx.fillText(String(b + 1), x + 3, RULER / 2);
    }
    const tempo = docTempoMap(doc);
    const clip = clipData(region.fileId);
    const top = RULER + 6;
    const bottom = size.h - 6;
    if (clip) {
      // The whole file, dimmed, so trimming shows what is hidden; the region itself bright.
      const fileTicks = tempo.secondsToTicks(tempo.ticksToSeconds(region.start - region.offset) + clip.channels[0]!.length / clip.sampleRate) - (region.start - region.offset);
      const whole: AudioRegion = { ...region, start: region.start - region.offset, offset: 0, length: Math.max(1, Math.round(fileTicks)), loopLength: 0 };
      ctx.globalAlpha = 0.25;
      drawWaveform(ctx, whole, clip, tempo, xOf(whole.start), whole.length * ppt, top, bottom, 0, size.w, '#7fb2ff');
      ctx.globalAlpha = 1;
    }
    const rx = xOf(region.start);
    const rw = visibleLength(region) * ppt;
    ctx.fillStyle = region.imported && !region.followTempo ? 'rgba(232,140,48,0.35)' : 'rgba(74,144,226,0.35)';
    ctx.fillRect(rx, RULER + 2, rw, size.h - RULER - 4);
    if (clip) drawWaveform(ctx, region, clip, tempo, rx, rw, top, bottom, 0, size.w, 'rgba(225,238,255,0.95)');
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillRect(rx, RULER + 2, 1, size.h - RULER - 4);
    ctx.fillRect(rx + rw - 1, RULER + 2, 1, size.h - RULER - 4);
    if (track.flex && clip) {
      // Flex: transients as faint lines, markers bright with a handle in the upper half.
      const fm = flexMap(region, tempo, clip.channels[0]!.length / clip.sampleRate);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      for (const s of transientsOf(region.fileId)) {
        const x = Math.round(xOf(fm.origin + fm.tickAt(s)));
        if (x >= rx && x <= rx + rw) ctx.fillRect(x, RULER + 2, 1, size.h - RULER - 4);
      }
      ctx.fillStyle = '#ffd23f';
      for (const m of region.flex ?? []) {
        const x = Math.round(xOf(fm.origin + m.dst));
        ctx.fillRect(x, RULER + 2, 1.5, size.h - RULER - 4);
        ctx.fillRect(x - 4, RULER + 4, 9, 8);
      }
    }
  }, [doc, region, track.flex, zoom, size, clipsVersion, viewStart, bar]);

  // Playhead and marquee, redrawn every frame.
  useEffect(() => {
    const ppt = zoom / PPQ;
    const xOf = (tick: number) => (tick - viewStart) * ppt;
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const c = overlay.current;
      if (!c) return;
      const ctx = prepareCanvas(c, size.w, size.h);
      if (!ctx) return;
      ctx.clearRect(0, 0, size.w, size.h);
      const r = useAudioEditor.getState().range;
      if (r) {
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(xOf(r.from), RULER, (r.to - r.from) * ppt, size.h - RULER);
      }
      const x = Math.round(xOf(useTransport.getState().tick)) + 0.5;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, 0, 1, size.h);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [size, zoom, viewStart]);

  const local = (e: React.PointerEvent | React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const flexInfo = () => {
    const clip = clipData(region.fileId);
    if (!track.flex || !clip) return null;
    return flexMap(region, docTempoMap(doc), clip.channels[0]!.length / clip.sampleRate);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const { x, y } = local(e);
    const tick = Math.max(0, tickAt(x));
    if (e.button !== 0) return;
    const fm = flexInfo();
    if (fm && y >= RULER && y < RULER + (size.h - RULER) / 2 && !locked) {
      // Flex: grab a marker, or add one at the nearest transient.
      const markers = [...(region.flex ?? [])];
      let index = markers.findIndex((m) => Math.abs(xOf(fm.origin + m.dst) - x) <= EDGE);
      if (index < 0) {
        const c = tick - fm.origin;
        let src = fm.srcAt(c);
        const near = transientsOf(region.fileId).find((s) => Math.abs(s - src) < 0.03);
        if (near !== undefined) src = near;
        const dst = near !== undefined ? fm.tickAt(near) : c;
        markers.push({ src, dst: Math.round(dst) });
        edit(t('undo.flex'), (d) => setFlexMarkers(d, region.id, markers), { coalesce: `flex:${region.id}` });
        index = [...markers].sort((a, b) => a.src - b.src).findIndex((m) => m.src === src);
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { kind: 'flex', anchor: tick, marker: index };
      return;
    }
    if (y < RULER + (size.h - RULER) / 2) {
      // Upper half (or the ruler with Flex on): move the playhead.
      audio.locate(Math.round(tick));
      return;
    }
    if (locked) return;
    const rx = xOf(region.start);
    const rEnd = xOf(regionEnd(region));
    e.currentTarget.setPointerCapture(e.pointerId);
    if (Math.abs(x - rx) <= EDGE) drag.current = { kind: 'start', anchor: tick };
    else if (Math.abs(x - rEnd) <= EDGE) drag.current = { kind: 'end', anchor: tick };
    else {
      drag.current = { kind: 'range', anchor: tick };
      useAudioEditor.setState({ range: null });
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const { x, y } = local(e);
    const g = drag.current;
    const el = e.currentTarget as HTMLElement;
    if (!g) {
      const rx = xOf(region.start);
      const rEnd = xOf(regionEnd(region));
      el.style.cursor = y > RULER + (size.h - RULER) / 2 && (Math.abs(x - rx) <= EDGE || Math.abs(x - rEnd) <= EDGE) ? 'col-resize' : 'default';
      return;
    }
    const tick = Math.max(0, tickAt(x));
    if (g.kind === 'flex') {
      const fm = flexInfo();
      const markers = [...(region.flex ?? [])].sort((a, b) => a.src - b.src);
      const m = g.marker === undefined ? undefined : markers[g.marker];
      if (!fm || !m) return;
      // Between its neighbours, so the audio never runs backwards.
      const lo = (markers[g.marker! - 1]?.dst ?? 0) + 10;
      const hi = (markers[g.marker! + 1]?.dst ?? Infinity) - 10;
      markers[g.marker!] = { ...m, dst: Math.round(Math.max(lo, Math.min(hi, tick - fm.origin))) };
      edit(t('undo.flex'), (d) => setFlexMarkers(d, region.id, markers), { coalesce: `flex:${region.id}` });
      return;
    }
    if (g.kind === 'range') {
      const from = Math.max(region.start, Math.min(g.anchor, tick));
      const to = Math.min(regionEnd(region), Math.max(g.anchor, tick));
      useAudioEditor.setState({ range: to - from > 1 ? { from, to } : null });
      return;
    }
    const clip = clipData(region.fileId);
    const tempo = docTempoMap(doc);
    const sourceLength = clip ? Math.round(tempo.secondsToTicks(tempo.ticksToSeconds(region.start - region.offset) + clip.channels[0]!.length / clip.sampleRate) - (region.start - region.offset)) : undefined;
    edit(t('undo.resize'), (d) => resizeRegion(d, region.id, g.kind === 'start' ? 'start' : 'end', Math.round(tick), sourceLength), { coalesce: `aed:${region.id}:${g.kind}` });
  };

  const onPointerUp = () => {
    drag.current = null;
    endGesture();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const r = useAudioEditor.getState().range;
    if (!r || locked) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      const kept = edit(t('undo.deleteRange'), (d) => deleteRange(d, region.id, r.from, r.to));
      useAudioEditor.setState({ range: null });
      useSelection.getState().set(kept.slice(0, 1));
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
      e.preventDefault();
      e.stopPropagation();
      edit(t('undo.split'), (d) => {
        const right = splitRegions(d, [region.id], Math.round(r.to));
        splitRegions(d, [region.id], Math.round(r.from));
        return right;
      });
      useAudioEditor.setState({ range: null });
    } else if (e.key === ' ' && e.altKey) {
      // Alt+Space previews the selection.
      e.preventDefault();
      e.stopPropagation();
      const tempo = docTempoMap(doc);
      audio.locate(Math.round(r.from));
      audio.play();
      const ms = (tempo.ticksToSeconds(r.to) - tempo.ticksToSeconds(r.from)) * 1000;
      setTimeout(() => audio.stopTransport(), ms);
    }
  };

  return (
    <div className={styles.audioWave}>
      <div
        ref={wrap}
        className={styles.audioWaveCanvas}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={(e) => {
          const { x, y } = local(e);
          const fm = flexInfo();
          if (fm && y < RULER + (size.h - RULER) / 2) {
            // Double-click a flex marker to remove it.
            const markers = [...(region.flex ?? [])].sort((a, b) => a.src - b.src);
            const index = markers.findIndex((m) => Math.abs(xOf(fm.origin + m.dst) - x) <= EDGE);
            if (index >= 0) {
              markers.splice(index, 1);
              edit(t('undo.flex'), (d) => setFlexMarkers(d, region.id, markers));
            }
            return;
          }
          if (y > RULER) useAudioEditor.setState({ range: { from: region.start, to: regionEnd(region) } });
        }}
        onContextMenu={(e) => {
          if (!track.flex || !region.flex?.length) return;
          e.preventDefault();
          showContextMenu(e, [{ kind: 'action', label: t('audioEditor.resetFlex'), run: () => edit(t('audioEditor.resetFlex'), (d) => setFlexMarkers(d, region.id, [])) }]);
        }}
        data-testid="audio-waveform"
        role="application"
        aria-label={t('audioEditor.waveform')}
      >
        <canvas ref={canvas} className={styles.layer} />
        <canvas ref={overlay} className={styles.layer} />
      </div>
      <div className={styles.audioZoom}>
        <input
          type="range"
          min={10}
          max={400}
          value={zoom}
          aria-label={t('audioEditor.zoom')}
          onChange={(e) => useAudioEditor.setState({ zoom: Number(e.target.value) })}
          data-testid="audio-zoom"
        />
        {range ? <span className={styles.value}>{t('audioEditor.selection')}</span> : null}
      </div>
    </div>
  );
}

export function AudioEditor({ regionId }: { regionId: string }) {
  const doc = useProject((s) => s.doc);
  const ref = findRegion(doc, regionId);
  if (!ref || ref.region.kind !== 'audio') return null;
  return (
    <div className={styles.body}>
      <AudioInspector region={ref.region} track={ref.track} />
      <AudioWaveform region={ref.region} track={ref.track} locked={ref.track.locked} />
    </div>
  );
}
