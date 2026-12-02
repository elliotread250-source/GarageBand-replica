import { type DrummerSettings, findDrummer, readSettings } from '@gbr/content';
import { type DrummerRegion, findRegion } from '@gbr/model';
import { Knob } from '@gbr/ui-kit';
import { useRef } from 'react';
import { t } from '../i18n';
import { endGesture, useProject } from '../state/project';
import { useSelection } from '../state/selection';
import { applyDrummerPreset, convertToMidi, regenerate, setDrummer } from './actions';
import styles from './Drummer.module.css';

/** The Drummer Editor (spec 14.3): presets, the XY pad, the instrument sections, fills, swing, follow and details. */
export function DrummerEditor({ regionId }: { regionId: string }) {
  const doc = useProject((s) => s.doc);
  const selection = useSelection((s) => s.regions);
  const ref = findRegion(doc, regionId);
  if (!ref || ref.region.kind !== 'drummer') return null;
  const region: DrummerRegion = ref.region;
  const track = ref.track;
  // Edits apply to every selected drummer region on this track (or just this one).
  const ids = selection.filter((id) => {
    const r = findRegion(doc, id);
    return r?.region.kind === 'drummer' && r.track.id === track.id;
  });
  const targets = ids.length > 0 ? ids : [regionId];
  const drummer = findDrummer(typeof region.settings.drummer === 'string' ? region.settings.drummer : track.drummer);
  const s = readSettings(region.settings);
  const set = (fields: Partial<DrummerSettings>, coalesce?: string) => setDrummer(targets, fields, coalesce);
  const followable = doc.tracks.filter((tr) => tr.type === 'instrument' || tr.type === 'audio');
  const percussionist = drummer.style.kit === 'percussion';

  return (
    <div className={styles.editor} data-testid="drummer-editor" data-qh="drummerEditor">
      <section className={styles.who}>
        <div className={styles.card} data-testid="drummer-card">
          <span className={styles.avatar} aria-hidden>{drummer.name.slice(0, 1)}</span>
          <div>
            <div className={styles.name}>{drummer.name}</div>
            <div className={styles.genre}>{drummer.genre}</div>
          </div>
        </div>
        <p className={styles.desc}>{drummer.description}</p>
        <div className={styles.presets} role="listbox" aria-label={t('drummer.presets')} data-testid="drummer-presets">
          {drummer.presets.map((p, i) => (
            <button key={p.name} role="option" aria-selected={s.preset === p.name} className={styles.preset} data-preset={p.name} onClick={() => applyDrummerPreset(targets, drummer.id, i)}>
              {p.name}
            </button>
          ))}
        </div>
      </section>

      <section className={styles.padColumn}>
        <XYPad x={s.complexity} y={s.loudness} onChange={(x, y) => set({ complexity: x, loudness: y }, 'xy')} />
        <div className={styles.actions}>
          <button className={styles.button} onClick={() => regenerate(targets)} data-testid="drummer-regenerate" title={t('drummer.regenerateHelp')}>{t('drummer.regenerate')}</button>
          <button className={styles.button} onClick={() => convertToMidi(regionId)} data-testid="drummer-convert">{t('drummer.convert')}</button>
        </div>
      </section>

      <section className={styles.sections}>
        <Section
          id="perc"
          label={percussionist ? t('drummer.bells') : t('drummer.percussion')}
          on={s.perc}
          onToggle={(v) => set({ perc: v })}
          pattern={s.percPattern}
          onPattern={(v) => set({ percPattern: v }, 'percPattern')}
          extra={
            percussionist ? null : (
              <select value={s.percPiece} onChange={(e) => set({ percPiece: e.target.value as DrummerSettings['percPiece'] })} aria-label={t('drummer.percPiece')} data-testid="drummer-perc-piece">
                {(['auto', 'tambourine', 'shaker', 'clap', 'cowbell', 'conga'] as const).map((p) => <option key={p} value={p}>{t(`drummer.piece.${p}`)}</option>)}
              </select>
            )
          }
        />
        <Section
          id="cymbals"
          label={percussionist ? t('drummer.shakers') : t('drummer.cymbals')}
          on={s.cymbals}
          onToggle={(v) => set({ cymbals: v })}
          pattern={s.cymbalPattern}
          onPattern={(v) => set({ cymbalPattern: v }, 'cymbalPattern')}
          extra={
            percussionist ? null : (
              <select value={s.cymbalPiece} onChange={(e) => set({ cymbalPiece: e.target.value as DrummerSettings['cymbalPiece'] })} aria-label={t('drummer.cymbalPiece')} data-testid="drummer-cymbal-piece">
                {(['auto', 'hat', 'ride'] as const).map((p) => <option key={p} value={p}>{t(`drummer.piece.${p}`)}</option>)}
              </select>
            )
          }
        />
        <Section
          id="kick"
          label={percussionist ? t('drummer.congas') : t('drummer.kickSnare')}
          on={s.kickSnare}
          onToggle={(v) => set({ kickSnare: v })}
          pattern={s.kickPattern}
          onPattern={(v) => set({ kickPattern: v }, 'kickPattern')}
          extra={
            percussionist ? null : (
              <label className={styles.check}>
                <input type="checkbox" checked={s.toms} onChange={(e) => set({ toms: e.target.checked })} data-testid="drummer-toms" />
                {t('drummer.toms')}
              </label>
            )
          }
        />
      </section>

      <section className={styles.knobs}>
        <div className={styles.knob}>
          <Knob value={s.fill} min={0} max={1} defaultValue={0.4} label={t('drummer.fills')} size={46} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ fill: v }, 'fill')} onCommit={endGesture} testId="drummer-fills" />
          <span>{t('drummer.fills')}</span>
        </div>
        <div className={styles.knob}>
          <Knob value={s.swing} min={0} max={1} defaultValue={0} label={t('drummer.swing')} size={46} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ swing: v }, 'swing')} onCommit={endGesture} testId="drummer-swing" />
          <span>{t('drummer.swing')}</span>
          <div className={styles.segment} role="group" aria-label={t('drummer.swingGrid')}>
            {(['8', '16'] as const).map((g) => (
              <button key={g} aria-pressed={s.swingGrid === g} onClick={() => set({ swingGrid: g })} data-testid={`drummer-swing-${g}`}>{g === '8' ? t('drummer.eighths') : t('drummer.sixteenths')}</button>
            ))}
          </div>
        </div>
        <div className={styles.follow}>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={Boolean(s.follow)}
              disabled={followable.length === 0}
              onChange={(e) => set({ follow: e.target.checked ? (followable[0]?.id ?? '') : '' })}
              data-testid="drummer-follow"
            />
            {t('drummer.follow')}
          </label>
          <select value={s.follow} disabled={!s.follow} onChange={(e) => set({ follow: e.target.value })} aria-label={t('drummer.followTrack')} data-testid="drummer-follow-track">
            {!s.follow ? <option value="">{t('drummer.none')}</option> : null}
            {followable.map((tr) => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
          </select>
        </div>
      </section>

      <section className={styles.details} aria-label={t('drummer.details')}>
        <span className={styles.detailsTitle}>{t('drummer.details')}</span>
        <Slider label={t('drummer.feel')} left={t('drummer.pull')} right={t('drummer.push')} min={-1} max={1} value={s.feel} onChange={(v) => set({ feel: v }, 'feel')} testId="drummer-feel" />
        <Slider label={t('drummer.ghost')} left={t('drummer.less')} right={t('drummer.more')} min={0} max={1} value={s.ghost} onChange={(v) => set({ ghost: v }, 'ghost')} testId="drummer-ghost" />
        <Slider label={t('drummer.hatOpen')} left={t('drummer.closed')} right={t('drummer.open')} min={0} max={1} value={s.hatOpen} onChange={(v) => set({ hatOpen: v }, 'hatOpen')} testId="drummer-hat" />
        <div className={styles.segment} role="group" aria-label={t('drummer.time')} data-testid="drummer-time">
          {(['half', 'normal', 'double'] as const).map((f) => (
            <button key={f} aria-pressed={s.tempoFeel === f} onClick={() => set({ tempoFeel: f })} data-feel={f}>{t(`drummer.${f}`)}</button>
          ))}
        </div>
      </section>
    </div>
  );
}

function Section(props: { id: string; label: string; on: boolean; onToggle: (on: boolean) => void; pattern: number; onPattern: (v: number) => void; extra: React.ReactNode }) {
  return (
    <div className={styles.section} data-section={props.id}>
      <label className={styles.check}>
        <input type="checkbox" checked={props.on} onChange={(e) => props.onToggle(e.target.checked)} data-testid={`drummer-${props.id}-on`} />
        <span className={styles.sectionLabel}>{props.label}</span>
      </label>
      <input
        type="range"
        min={0}
        max={7}
        step={1}
        value={props.pattern}
        disabled={!props.on}
        aria-label={`${props.label} ${t('drummer.pattern')}`}
        onChange={(e) => props.onPattern(Number(e.target.value))}
        onPointerUp={endGesture}
        data-testid={`drummer-${props.id}-pattern`}
      />
      {props.extra}
    </div>
  );
}

function Slider(props: { label: string; left: string; right: string; min: number; max: number; value: number; onChange: (v: number) => void; testId: string }) {
  return (
    <label className={styles.slider}>
      <span>{props.label}</span>
      <small>{props.left}</small>
      <input type="range" min={props.min} max={props.max} step={0.01} value={props.value} onChange={(e) => props.onChange(Number(e.target.value))} onPointerUp={endGesture} aria-label={props.label} data-testid={props.testId} />
      <small>{props.right}</small>
    </label>
  );
}

/** Simple to complex across, soft to loud upwards. Drag, click or use the arrow keys. */
function XYPad({ x, y, onChange }: { x: number; y: number; onChange: (x: number, y: number) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const from = (e: React.PointerEvent) => {
    const r = el.current!.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
    onChange(Math.round(nx * 100) / 100, Math.round(ny * 100) / 100);
  };
  return (
    <div className={styles.padWrap}>
      <span className={styles.padLabelTop}>{t('drummer.loud')}</span>
      <div
        ref={el}
        className={styles.pad}
        role="slider"
        tabIndex={0}
        aria-label={t('drummer.xy')}
        aria-valuetext={t('drummer.xyValue', { complexity: Math.round(x * 100), loudness: Math.round(y * 100) })}
        data-testid="drummer-xy"
        data-x={x}
        data-y={y}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          from(e);
        }}
        onPointerMove={(e) => e.buttons === 1 && from(e)}
        onPointerUp={endGesture}
        onKeyDown={(e) => {
          const d = e.shiftKey ? 0.01 : 0.05;
          const step: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] };
          const move = step[e.key];
          if (!move) return;
          e.preventDefault();
          onChange(Math.max(0, Math.min(1, Math.round((x + move[0]) * 100) / 100)), Math.max(0, Math.min(1, Math.round((y + move[1]) * 100) / 100)));
        }}
        onKeyUp={endGesture}
      >
        <span className={styles.puck} style={{ left: `${x * 100}%`, top: `${(1 - y) * 100}%` }} />
      </div>
      <div className={styles.padLabelsBottom}>
        <span>{t('drummer.simple')}</span>
        <span>{t('drummer.soft')}</span>
        <span>{t('drummer.complex')}</span>
      </div>
    </div>
  );
}
