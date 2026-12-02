import { AMP_MODELS, effectPresets, processorSpecs } from '@gbr/engine';
import { Knob } from '@gbr/ui-kit';
import { useRef, useState } from 'react';
import { t } from '../i18n';
import { endGesture } from '../state/project';
import { applyPreset, setPluginParam } from './plugins';
import styles from './Smart.module.css';

const AMP_KNOBS = ['gain', 'bass', 'mids', 'treble', 'reverb', 'depth', 'speed', 'presence', 'master'];
const AMP_SWITCHES = ['reverbOn', 'fxOn', 'fxType', 'sync'];
const AMP_MENUS = ['amp', 'cabinet', 'mic', 'eqType', 'reverbType'];
const BASS_KNOBS = ['gain', 'bass', 'mid', 'midFreq', 'treble', 'master', 'compAmount', 'blend'];
const BASS_SWITCHES = ['bright', 'lowInput', 'compOn', 'eqPost', 'diTone'];
const BASS_MENUS = ['model', 'cabinet', 'mic', 'eqMode', 'flow'];

/** Amp Designer and Bass Amp Designer window: rig presets, gear menus, amp panel, cabinet with mic placement. */
export function AmpEditor({ trackId, index, typeId, state }: { trackId: string; index: number; typeId: string; state: Record<string, number> }) {
  const specs = processorSpecs(typeId);
  const bass = typeId === 'bass-amp-designer';
  const [compact, setCompact] = useState(false);
  const cab = useRef<SVGSVGElement>(null);
  const value = (id: string) => state[id] ?? specs.find((s) => s.id === id)?.default ?? 0;
  const set = (id: string, v: number) => setPluginParam(trackId, index, id, v, specs.find((s) => s.id === id)?.name ?? id);
  const model = AMP_MODELS[Math.round(value('amp'))];
  const panel = bass ? '#26282c' : (model?.panel ?? '#222');
  const knobs = bass ? BASS_KNOBS : compact ? ['gain', 'bass', 'mids', 'treble', 'reverb', 'master'] : AMP_KNOBS;
  const menus = bass ? BASS_MENUS : AMP_MENUS;
  const switches = bass ? BASS_SWITCHES : AMP_SWITCHES;
  const micX = value('micX');
  const micY = value('micY');
  const placeMic = (e: React.PointerEvent) => {
    const r = cab.current!.getBoundingClientRect();
    set('micX', Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
    set('micY', Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)));
  };
  return (
    <div className={styles.amp} data-testid="amp-editor">
      <div className={styles.ampBar}>
        <select
          defaultValue=""
          onChange={(e) => {
            const p = effectPresets(typeId).find((x) => x.name === e.target.value);
            if (p) applyPreset(trackId, index, p.values, p.name);
          }}
          aria-label={t('amp.model')}
          data-testid="amp-model"
        >
          <option value="" disabled>{t('amp.model')}</option>
          {effectPresets(typeId).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
        </select>
        {menus.map((id) => {
          const spec = specs.find((s) => s.id === id)!;
          return (
            <select key={id} value={Math.round(value(id))} onChange={(e) => set(id, Number(e.target.value))} aria-label={spec.name} title={spec.name} data-amp-menu={id}>
              {spec.options?.map((o, i) => <option key={o} value={i}>{o}</option>)}
            </select>
          );
        })}
        <label className={styles.ampOutput}>
          {t('amp.output')}
          <input type="range" min={-60} max={6} step={0.5} value={value('output')} onChange={(e) => set('output', Number(e.target.value))} onPointerUp={endGesture} aria-label={t('amp.output')} />
        </label>
        {!bass ? (
          <button className={styles.btn} aria-pressed={compact} onClick={() => setCompact(!compact)} title={t('amp.compact')}>
            {compact ? '▸' : '▾'}
          </button>
        ) : null}
      </div>
      <div className={styles.ampPanel} style={{ background: panel }} data-family={model?.family}>
        {knobs.map((id) => {
          const spec = specs.find((s) => s.id === id)!;
          return (
            <div key={id} className={styles.ampKnob}>
              <Knob value={value(id)} min={spec.min} max={spec.max} defaultValue={spec.default} label={spec.name} size={46} format={(x) => (Math.abs(x) >= 100 ? `${Math.round(x)}` : x.toFixed(1))} onChange={(x) => set(id, x)} onCommit={endGesture} testId={`amp-knob-${id}`} />
              <span>{spec.name}</span>
            </div>
          );
        })}
        {compact
          ? null
          : switches.map((id) => {
              const spec = specs.find((s) => s.id === id)!;
              const on = value(id) >= 0.5;
              return (
                <button key={id} className={styles.ampSwitch} aria-pressed={on} onClick={() => set(id, on ? 0 : 1)} title={spec.name} data-amp-switch={id}>
                  {spec.options ? spec.options[on ? 1 : 0] : spec.name}
                </button>
              );
            })}
      </div>
      {!compact ? (
        <div className={styles.ampCab}>
          <svg
            ref={cab}
            viewBox="0 0 200 120"
            className={styles.cabSvg}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              placeMic(e);
            }}
            onPointerMove={(e) => e.buttons & 1 && placeMic(e)}
            onPointerUp={endGesture}
            aria-label={t('amp.micPlacement')}
            data-testid="amp-cab"
          >
            <rect x="0" y="0" width="200" height="120" rx="6" fill="#1b1b1b" />
            <rect x="8" y="8" width="184" height="104" rx="4" fill="url(#grille)" />
            <defs>
              <pattern id="grille" width="6" height="6" patternUnits="userSpaceOnUse">
                <rect width="6" height="6" fill="#3a3326" />
                <path d="M0 6 L6 0" stroke="#4d4433" strokeWidth="1" />
              </pattern>
            </defs>
            <circle cx="100" cy="60" r="44" fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth="3" />
            <circle cx="100" cy="60" r="10" fill="rgba(0,0,0,0.35)" />
            {[0.25, 0.5, 0.75].map((g) => (
              <g key={g} stroke="rgba(255,255,255,0.12)">
                <line x1={g * 200} x2={g * 200} y1="0" y2="120" />
                <line y1={g * 120} y2={g * 120} x1="0" x2="200" />
              </g>
            ))}
            <circle cx={micX * 200} cy={micY * 120} r="6" fill="#ffffff" stroke="#000" data-testid="amp-mic-dot" />
          </svg>
          <span className={styles.ampHint}>{t('amp.micHint')}</span>
        </div>
      ) : null}
    </div>
  );
}
