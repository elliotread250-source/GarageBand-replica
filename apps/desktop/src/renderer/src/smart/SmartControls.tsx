import { defaultSmart } from '@gbr/content';
import { RecordingSettings } from './RecordingSettings';
import { processorSpecs } from '@gbr/engine';
import { type Track } from '@gbr/model';
import { Icon, Knob } from '@gbr/ui-kit';
import { useState } from 'react';
import { create } from 'zustand';
import { FloatingWindow } from '../components/FloatingWindow';
import { showContextMenu } from '../components/Menu';
import { t } from '../i18n';
import { useCompare } from '../state/compare';
import { defForPatch, setSmart } from '../state/patches';
import { endGesture, useProject } from '../state/project';
import { AVAILABLE_EFFECTS, MAX_EFFECT_SLOTS, addEffect, moveEffect, pluginName, removeEffect, setPluginParam, setSend, toggleBypass, usePluginEditor } from './plugins';
import styles from './Smart.module.css';

const useInspector = create<{ open: boolean }>(() => ({ open: true }));

export function SmartControlsPane() {
  const doc = useProject((s) => s.doc);
  const compare = useCompare((s) => s.trackId);
  const inspector = useInspector((s) => s.open);
  const track = doc.tracks.find((tr) => tr.id === doc.ui.selectedTrackId) ?? null;
  const na = t('common.notAvailable');

  return (
    <div className={styles.pane} data-testid="pane-smart-controls">
      <div className={styles.bar}>
        <button className={styles.btn} aria-pressed={inspector} title={t('smart.inspector')} onClick={() => useInspector.setState({ open: !inspector })} data-testid="smart-inspector-toggle">
          <Icon name="info" size={14} />
        </button>
        <div className={styles.seg} role="group">
          <button aria-pressed>{t('smart.track')}</button>
          <button disabled title={na}>{t('smart.master')}</button>
        </div>
        <button
          className={styles.btn}
          aria-pressed={compare === track?.id && compare !== null}
          disabled={!track || track.type !== 'instrument'}
          onClick={() => useCompare.setState({ trackId: compare ? null : (track?.id ?? null) })}
          data-testid="smart-compare"
          title={t('smart.compare')}
        >
          {t('smart.compare')}
        </button>
        <span className={styles.spacer} />
        <div className={styles.seg} role="group">
          <button aria-pressed>{t('smart.controls')}</button>
          <button disabled title={na}>{t('smart.eq')}</button>
        </div>
        <span className={styles.spacer} />
        <button className={styles.btn} disabled title={na}>{t('smart.arpeggiator')}</button>
      </div>
      {track ? (
        <div className={styles.body}>
          {inspector || track.type === 'audio' ? <Inspector track={track} /> : null}
          <Face track={track} />
        </div>
      ) : (
        <div className={styles.empty}>{t('panes.smartEmpty')}</div>
      )}
    </div>
  );
}

function Face({ track }: { track: Track }) {
  const def = defForPatch(track.patch, track.type);
  const values = { ...defaultSmart(def), ...track.patch.smart };
  if (def.layout.controls.length === 0) return <div className={styles.empty}>{t('smart.noControls')}</div>;
  return (
    <div className={styles.panel}>
      <div className={`${styles.face} ${styles[def.layout.skin]}`} data-testid="smart-face" data-skin={def.layout.skin}>
        {def.layout.controls.map((c) => {
          const v = values[c.id] ?? c.default;
          return (
            <div key={c.id} className={styles.control} data-smart={c.id}>
              {c.kind === 'switch' ? (
                <button className={styles.switch} aria-pressed={v >= 0.5} aria-label={c.label} onClick={() => setSmart(track.id, c.id, v >= 0.5 ? 0 : 1)} />
              ) : (
                <Knob
                  value={v}
                  min={0}
                  max={1}
                  defaultValue={defaultSmart(def)[c.id] ?? c.default}
                  label={c.label}
                  size={54}
                  format={(x) => `${Math.round(x * 100)}%`}
                  onChange={(x) => setSmart(track.id, c.id, x)}
                  onCommit={endGesture}
                  testId={`smart-knob-${c.id}`}
                />
              )}
              <span className={styles.controlLabel}>{c.label}</span>
              <span className={styles.controlValue}>{c.kind === 'switch' ? (v >= 0.5 ? t('smart.on') : t('smart.off')) : `${Math.round(v * 100)}%`}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Inspector({ track }: { track: Track }) {
  const inst = track.patch.instrument;
  const sensParam = inst?.typeId === 'sampler' ? 'velSens' : inst?.typeId === 'analog' ? 'velAmp' : null;
  const sensMax = inst?.typeId === 'sampler' ? 2 : 1;
  const [, force] = useState(0);
  return (
    <aside className={styles.inspector} aria-label={t('smart.inspector')}>
      {track.type === 'audio' ? <RecordingSettings track={track} /> : null}
      {track.type === 'instrument' && inst && sensParam ? (
        <div className={styles.section}>
          <span className={styles.sectionTitle}>{t('smart.keyboardSensitivity')}</span>
          <div className={styles.sliderRow}>
            {t('smart.less')}
            <input
              type="range"
              min={0}
              max={sensMax}
              step={0.01}
              value={inst.state[sensParam] ?? (sensMax / 2)}
              aria-label={t('smart.keyboardSensitivity')}
              onChange={(e) => setPluginParam(track.id, 'instrument', sensParam, Number(e.target.value), t('smart.keyboardSensitivity'))}
              onPointerUp={endGesture}
            />
            {t('smart.more')}
          </div>
        </div>
      ) : null}
      <div className={styles.section}>
        <span className={styles.sectionTitle}>{t('smart.plugins')}</span>
        {inst ? (
          <div className={styles.slot} data-slot="instrument">
            <button className={styles.slotName} onClick={() => usePluginEditor.setState({ trackId: track.id, target: 'instrument' })} title={t('smart.edit')}>
              {pluginName(inst.typeId, 'instrument')}
            </button>
          </div>
        ) : null}
        {track.patch.effects.map((fx, i) => (
          <div key={i} className={styles.slot} data-slot={i}>
            <button className={styles.power} aria-pressed={!fx.bypass} aria-label={`${pluginName(fx.typeId, 'effect')} ${fx.bypass ? t('smart.off') : t('smart.on')}`} onClick={() => toggleBypass(track.id, i)}>
              <Icon name="power" size={11} />
            </button>
            <button className={styles.slotName} onClick={() => usePluginEditor.setState({ trackId: track.id, target: i })} data-testid={`slot-${i}`}>
              {pluginName(fx.typeId, 'effect')}
            </button>
            <button className={styles.tiny} aria-label={t('smart.moveUp')} disabled={i === 0} onClick={() => moveEffect(track.id, i, -1)}>
              <Icon name="chevronDown" size={10} className="flipped" />
            </button>
            <button className={styles.tiny} aria-label={t('smart.moveDown')} disabled={i === track.patch.effects.length - 1} onClick={() => moveEffect(track.id, i, 1)}>
              <Icon name="chevronDown" size={10} />
            </button>
            <button className={styles.tiny} aria-label={t('smart.noPlugin')} onClick={() => removeEffect(track.id, i)}>
              <Icon name="close" size={10} />
            </button>
          </div>
        ))}
        {track.patch.effects.length < MAX_EFFECT_SLOTS ? (
          <button
            className={styles.addSlot}
            data-testid="add-plugin"
            onClick={(e) => {
              showContextMenu(e, AVAILABLE_EFFECTS.map((id) => ({ kind: 'action' as const, label: pluginName(id, 'effect'), run: () => addEffect(track.id, id) })));
              force((n) => n + 1);
            }}
          >
            + {t('smart.addPlugin')}
          </button>
        ) : null}
      </div>
      <div className={styles.section}>
        {(['echoSend', 'reverbSend'] as const).map((which) => (
          <div key={which} className={styles.sliderRow}>
            <span style={{ width: 92 }}>{t(which === 'echoSend' ? 'smart.masterEcho' : 'smart.masterReverb')}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={track[which]}
              aria-label={t(which === 'echoSend' ? 'smart.masterEcho' : 'smart.masterReverb')}
              data-testid={`send-${which}`}
              onChange={(e) => setSend(track.id, which, Number(e.target.value))}
              onPointerUp={endGesture}
            />
            <span style={{ width: 30, textAlign: 'right' }}>{Math.round(track[which] * 100)}</span>
          </div>
        ))}
      </div>
    </aside>
  );
}

/** Generic editor window for any instrument or effect: every parameter with its range and unit. */
export function PluginEditorWindow() {
  const { trackId, target } = usePluginEditor();
  const doc = useProject((s) => s.doc);
  const track = doc.tracks.find((tr) => tr.id === trackId);
  if (!track || target === null) return null;
  const proc = target === 'instrument' ? track.patch.instrument : track.patch.effects[target];
  if (!proc) return null;
  const specs = processorSpecs(proc.typeId).filter((p) => p.automatable !== false && p.max > p.min);
  const title = `${track.name}: ${pluginName(proc.typeId, target === 'instrument' ? 'instrument' : 'effect')}`;
  return (
    <FloatingWindow title={title} onClose={() => usePluginEditor.setState({ trackId: null, target: null })} initial={{ x: Math.max(20, window.innerWidth / 2 - 210), y: 140 }} testId="plugin-editor">
      <div className={styles.editor}>
        {specs.map((spec) => {
          const value = proc.state[spec.id] ?? spec.default;
          const set = (v: number) => setPluginParam(track.id, target, spec.id, v, spec.name);
          let control;
          if (spec.curve === 'enum' && spec.options) {
            control = (
              <select value={Math.round(value)} onChange={(e) => set(Number(e.target.value))} aria-label={spec.name}>
                {spec.options.map((o, i) => <option key={o} value={i}>{o}</option>)}
              </select>
            );
          } else if (spec.curve === 'bool') {
            control = <input type="checkbox" checked={value >= 0.5} onChange={(e) => set(e.target.checked ? 1 : 0)} aria-label={spec.name} />;
          } else {
            const exp = spec.curve === 'exp' && spec.min > 0;
            const pos = exp ? Math.log(value / spec.min) / Math.log(spec.max / spec.min) : (value - spec.min) / (spec.max - spec.min);
            control = (
              <input
                type="range"
                min={0}
                max={1}
                step={spec.curve === 'int' ? 1 / Math.max(1, spec.max - spec.min) : 0.001}
                value={pos}
                aria-label={spec.name}
                data-param={spec.id}
                onChange={(e) => {
                  const p = Number(e.target.value);
                  let v = exp ? spec.min * Math.pow(spec.max / spec.min, p) : spec.min + (spec.max - spec.min) * p;
                  if (spec.curve === 'int') v = Math.round(v);
                  set(v);
                }}
                onPointerUp={endGesture}
              />
            );
          }
          const shown = spec.curve === 'enum' || spec.curve === 'bool' ? '' : `${Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 100) / 100}${spec.unit ? ` ${spec.unit}` : ''}`;
          return (
            <div key={spec.id} style={{ display: 'contents' }}>
              <label>{spec.name}</label>
              {control}
              <span className={styles.editorValue}>{shown}</span>
            </div>
          );
        })}
      </div>
    </FloatingWindow>
  );
}
