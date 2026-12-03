import { CHANNEL_EQ_BANDS, channelEqResponseDb, effectPresets } from '@gbr/engine';
import type { Patch } from '@gbr/model';
import { useEffect, useRef, useState } from 'react';
import { audio } from '../audio/engine-client';
import { t } from '../i18n';
import { edit, endGesture } from '../state/project';
import { MASTER_ID } from '../state/patches';
import { applyPreset, setPluginParam } from './plugins';
import styles from './Smart.module.css';

const COLOURS = ['#9a9aa0', '#e0533d', '#f0a03c', '#e8d23c', '#58c75b', '#3fb7d6', '#5b7cf0', '#9a9aa0'];
const MIN_F = 20;
const MAX_F = 20000;
const RANGE = 24;

/** Inserts a Channel EQ as the first plug-in if the patch has none; returns its slot. */
function ensureEq(ownerId: string, patch: Patch): number {
  const i = patch.effects.findIndex((e) => e.typeId === 'channel-eq');
  if (i >= 0) return i;
  edit(t('undo.addPlugin'), (d) => {
    const target = ownerId === MASTER_ID ? d.master.patch : d.tracks.find((x) => x.id === ownerId)?.patch;
    target?.effects.unshift({ typeId: 'channel-eq', state: {} });
  });
  return 0;
}

/** Smart Controls > EQ: the 8-band visual EQ over a real-time spectrum (spec 16.1). */
export function EqView({ ownerId, patch }: { ownerId: string; patch: Patch }) {
  const slot = patch.effects.findIndex((e) => e.typeId === 'channel-eq');
  const state: Record<string, number> = slot >= 0 ? patch.effects[slot]!.state : {};
  const svg = useRef<SVGSVGElement>(null);
  const spectrum = useRef<SVGPolylineElement>(null);
  const [analyzer, setAnalyzer] = useState(true);
  const [size, setSize] = useState({ w: 800, h: 220 });
  const drag = useRef<{ band: number } | null>(null);

  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: Math.max(200, el.clientWidth), h: Math.max(120, el.clientHeight) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const xOf = (f: number) => (Math.log(f / MIN_F) / Math.log(MAX_F / MIN_F)) * size.w;
  const fOf = (x: number) => MIN_F * Math.pow(MAX_F / MIN_F, Math.max(0, Math.min(1, x / size.w)));
  const yOf = (db: number) => size.h / 2 - (db / RANGE) * (size.h / 2 - 8);
  const dbOf = (y: number) => Math.max(-RANGE, Math.min(RANGE, ((size.h / 2 - y) / (size.h / 2 - 8)) * RANGE));

  // Live spectrum of what is playing.
  useEffect(() => {
    if (!analyzer) return;
    let raf = 0;
    const buf = new Float32Array(2048);
    const freqAt = (x: number) => MIN_F * Math.pow(MAX_F / MIN_F, Math.max(0, Math.min(1, x / size.w)));
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const node = audio.outputAnalyser_();
      const line = spectrum.current;
      if (!node || !line) return;
      node.getFloatFrequencyData(buf);
      const sr = audio.getLatency()?.sampleRate ?? 44100;
      const pts: string[] = [];
      for (let x = 0; x <= size.w; x += 3) {
        const bin = Math.min(buf.length - 1, Math.round((freqAt(x) / (sr / 2)) * buf.length));
        const db = Math.max(-100, buf[bin]!);
        pts.push(`${x},${(size.h - ((db + 100) / 100) * size.h).toFixed(1)}`);
      }
      line.setAttribute('points', pts.join(' '));
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [analyzer, size.w, size.h]);

  const set = (param: string, value: number, label: string) => {
    const i = ensureEq(ownerId, patch);
    setPluginParam(ownerId, i, param, value, label);
  };

  const curve: string[] = [];
  for (let x = 0; x <= size.w; x += 2) curve.push(`${x},${yOf(Math.max(-RANGE, Math.min(RANGE, channelEqResponseDb(state, fOf(x))))).toFixed(1)}`);

  return (
    <div className={styles.eqView} data-testid="eq-view">
      <div className={styles.eqBar}>
        {CHANNEL_EQ_BANDS.map((b, i) => {
          const on = (state[`${b.key}On`] ?? (b.gain ? 1 : 0)) >= 0.5;
          return (
            <button key={b.key} className={styles.eqBand} style={{ borderColor: COLOURS[i] }} aria-pressed={on} title={b.name} onClick={() => set(`${b.key}On`, on ? 0 : 1, b.name)} data-band={b.key}>
              {b.name}
            </button>
          );
        })}
        <span className={styles.spacer} />
        <button className={styles.btn} aria-pressed={analyzer} onClick={() => setAnalyzer(!analyzer)} data-testid="eq-analyzer">{t('smart.analyzer')}</button>
        <select
          defaultValue=""
          aria-label={t('smart.presets')}
          onChange={(e) => {
            const p = effectPresets('channel-eq').find((x) => x.name === e.target.value);
            if (p) applyPreset(ownerId, ensureEq(ownerId, patch), p.values, p.name);
          }}
          data-testid="eq-presets"
        >
          <option value="" disabled>{t('smart.presets')}</option>
          {effectPresets('channel-eq').map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
        </select>
      </div>
      <svg
        ref={svg}
        className={styles.eqGraph}
        onPointerMove={(e) => {
          const g = drag.current;
          if (!g) return;
          const r = svg.current!.getBoundingClientRect();
          const b = CHANNEL_EQ_BANDS[g.band]!;
          set(`${b.key}Freq`, Math.round(fOf(e.clientX - r.left)), b.name);
          if (b.gain) set(`${b.key}Gain`, Math.round(dbOf(e.clientY - r.top) * 10) / 10, b.name);
        }}
        onPointerUp={() => {
          drag.current = null;
          endGesture();
        }}
        aria-label={t('smart.eq')}
      >
        {[50, 100, 200, 500, 1000, 2000, 5000, 10000].map((f) => <line key={f} x1={xOf(f)} x2={xOf(f)} y1={0} y2={size.h} stroke="var(--separator)" strokeDasharray="2 4" />)}
        {[-12, 0, 12].map((db) => <line key={db} x1={0} x2={size.w} y1={yOf(db)} y2={yOf(db)} stroke="var(--separator)" />)}
        {analyzer ? <polyline ref={spectrum} fill="none" stroke="rgba(120,170,255,0.35)" strokeWidth="1" /> : null}
        <polyline points={curve.join(' ')} fill="none" stroke="#ffffff" strokeWidth="2" data-testid="eq-curve-line" />
        {CHANNEL_EQ_BANDS.map((b, i) => {
          const on = (state[`${b.key}On`] ?? (b.gain ? 1 : 0)) >= 0.5;
          const f = state[`${b.key}Freq`] ?? b.freq;
          const g = b.gain ? (state[`${b.key}Gain`] ?? 0) : 0;
          return (
            <circle
              key={b.key}
              cx={xOf(f)}
              cy={yOf(g)}
              r={7}
              fill={on ? COLOURS[i] : 'transparent'}
              stroke={COLOURS[i]}
              strokeWidth={2}
              data-dot={b.key}
              style={{ cursor: 'grab' }}
              onPointerDown={(e) => {
                (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                if (!on) set(`${b.key}On`, 1, b.name);
                drag.current = { band: i };
              }}
              onWheel={(e) => {
                const q = state[`${b.key}Q`] ?? b.q;
                set(`${b.key}Q`, Math.max(0.1, Math.min(12, q * (e.deltaY < 0 ? 1.15 : 1 / 1.15))), b.name);
              }}
              onDoubleClick={() => {
                set(`${b.key}Freq`, b.freq, b.name);
                if (b.gain) set(`${b.key}Gain`, 0, b.name);
                set(`${b.key}Q`, b.q, b.name);
              }}
            />
          );
        })}
      </svg>
    </div>
  );
}
