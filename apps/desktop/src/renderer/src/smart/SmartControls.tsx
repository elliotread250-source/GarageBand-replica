import { defaultSmart } from '@gbr/content';
import { RecordingSettings } from './RecordingSettings';
import { ARP_PRESETS, channelEqResponseDb, processorSpecs } from '@gbr/engine';
import { type Track } from '@gbr/model';
import { Icon, Knob } from '@gbr/ui-kit';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { FloatingWindow } from '../components/FloatingWindow';
import { showContextMenu } from '../components/Menu';
import { t } from '../i18n';
import { prompt } from '../state/dialogs';
import { useCompare } from '../state/compare';
import { MASTER_ID, defForPatch, setSmart } from '../state/patches';
import { MasterControls } from './MasterControls';
import { EqView } from './EqView';
import { AmpEditor } from './AmpEditor';
import { PedalboardEditor } from './PedalboardEditor';
import { endGesture, useProject } from '../state/project';
import { arpOn, setArpPreset, toggleArp, MAX_EFFECT_SLOTS, setMasterSendParam, addEffect, applyPreset, pluginMenu, presetsFor, moveEffect, pluginName, removeEffect, setPluginParam, setSend, toggleBypass, usePluginEditor } from './plugins';
import styles from './Smart.module.css';

const useInspector = create<{ open: boolean }>(() => ({ open: true }));

/** Track or Master tab of the Smart Controls pane. */
export const useSmartTab = create<{ tab: 'track' | 'master'; view: 'controls' | 'eq' }>(() => ({ tab: 'track', view: 'controls' }));

export function SmartControlsPane() {
  const doc = useProject((s) => s.doc);
  const compare = useCompare((s) => s.trackId);
  const inspector = useInspector((s) => s.open);
  const track = doc.tracks.find((tr) => tr.id === doc.ui.selectedTrackId) ?? null;
  const tab = useSmartTab((s) => s.tab);
  const view = useSmartTab((s) => s.view);

  return (
    <div className={styles.pane} data-testid="pane-smart-controls">
      <div className={styles.bar}>
        <button className={styles.btn} aria-pressed={inspector} title={t('smart.inspector')} onClick={() => useInspector.setState({ open: !inspector })} data-testid="smart-inspector-toggle">
          <Icon name="info" size={14} />
        </button>
        <div className={styles.seg} role="group">
          <button aria-pressed={tab === 'track'} onClick={() => useSmartTab.setState({ tab: 'track' })} data-testid="smart-tab-track">{t('smart.track')}</button>
          <button aria-pressed={tab === 'master'} onClick={() => useSmartTab.setState({ tab: 'master' })} data-testid="smart-tab-master">{t('smart.master')}</button>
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
          <button aria-pressed={view === 'controls'} onClick={() => useSmartTab.setState({ view: 'controls' })} data-testid="smart-view-controls">{t('smart.controls')}</button>
          <button aria-pressed={view === 'eq'} onClick={() => useSmartTab.setState({ view: 'eq' })} data-testid="smart-view-eq">{t('smart.eq')}</button>
        </div>
        <span className={styles.spacer} />
        {track && tab === 'track'
          ? (['amp-designer', 'bass-amp-designer', 'pedalboard'] as const).map((typeId) => {
              const slot = track.patch.effects.findIndex((fx) => fx.typeId === typeId);
              if (slot < 0) return null;
              return (
                <button key={typeId} className={styles.btn} onClick={() => usePluginEditor.setState({ trackId: track.id, target: slot })} data-testid={`smart-open-${typeId}`}>
                  {pluginName(typeId, 'effect')}
                </button>
              );
            })
          : null}
        {track && tab === 'track' && track.type === 'instrument' ? (
          <>
            <button className={styles.btn} aria-pressed={arpOn(track.patch)} onClick={() => toggleArp(track.id)} title={t('smart.arpeggiatorHint')} data-testid="smart-arp">
              {t('smart.arpeggiator')}
            </button>
            <select
              value=""
              onChange={(e) => {
                const preset = ARP_PRESETS.find((p) => p.name === e.target.value);
                if (preset) setArpPreset(track.id, preset.values, preset.name);
              }}
              aria-label={t('smart.arpPresets')}
              data-testid="smart-arp-preset"
            >
              <option value="" disabled>{t('smart.arpPresets')}</option>
              {ARP_PRESETS.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
            </select>
            {track.patch.arp ? (
              <button className={styles.btn} onClick={() => usePluginEditor.setState({ trackId: track.id, target: 'arp' })} title={t('smart.arpEdit')} data-testid="smart-arp-edit">…</button>
            ) : null}
          </>
        ) : null}
      </div>
      {view === 'eq' && (tab === 'master' || track) ? (
        <EqView ownerId={tab === 'master' ? MASTER_ID : track!.id} patch={tab === 'master' ? doc.master.patch : track!.patch} />
      ) : tab === 'master' ? (
        <MasterControls />
      ) : track ? (
        <div className={styles.body}>
          {inspector || track.type === 'audio' ? <Inspector track={track} /> : null}
          <Face ownerId={track.id} patch={track.patch} type={track.type} />
        </div>
      ) : (
        <div className={styles.empty}>{t('panes.smartEmpty')}</div>
      )}
    </div>
  );
}

export function Face({ ownerId, patch, type }: { ownerId: string; patch: Track['patch']; type: Track['type'] | 'master' }) {
  const def = defForPatch(patch, type);
  const values = { ...defaultSmart(def), ...patch.smart };
  if (def.layout.controls.length === 0) return <div className={styles.empty}>{t('smart.noControls')}</div>;
  return (
    <div className={styles.panel}>
      <div className={`${styles.face} ${styles[def.layout.skin]}`} data-testid="smart-face" data-skin={def.layout.skin} data-engine={patch.instrument?.typeId ?? ''}>
        {patch.instrument ? (
          <div className={styles.plate} data-testid="smart-plate">
            {pluginName(patch.instrument.typeId, 'instrument')}
            {patch.layer ? ` + ${pluginName(patch.layer.typeId, 'instrument')}` : ''}
          </div>
        ) : null}
        {def.layout.controls.map((c) => {
          const v = values[c.id] ?? c.default;
          return (
            <div key={c.id} className={styles.control} data-smart={c.id}>
              {c.kind === 'switch' ? (
                <button className={styles.switch} aria-pressed={v >= 0.5} aria-label={c.label} onClick={() => setSmart(ownerId, c.id, v >= 0.5 ? 0 : 1)} />
              ) : (
                <Knob
                  value={v}
                  min={0}
                  max={1}
                  defaultValue={defaultSmart(def)[c.id] ?? c.default}
                  label={c.label}
                  size={54}
                  format={(x) => `${Math.round(x * 100)}%`}
                  onChange={(x) => setSmart(ownerId, c.id, x)}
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
  // Keyboard Sensitivity drives whichever velocity parameter the instrument has.
  const sensSpec = inst ? processorSpecs(inst.typeId).find((p) => p.id === 'velSens' || p.id === 'velAmp' || p.id === 'velocity') : undefined;
  const sensParam = sensSpec?.id ?? null;
  const sensMax = sensSpec?.max ?? 1;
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
              value={inst.state[sensParam] ?? sensSpec?.default ?? sensMax / 2}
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
              showContextMenu(e, pluginMenu((id) => addEffect(track.id, id)));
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
  const isMaster = trackId === MASTER_ID;
  const track = isMaster ? { id: MASTER_ID, name: t('smart.master'), patch: doc.master.patch } : doc.tracks.find((tr) => tr.id === trackId);
  if (!track || target === null) return null;
  const proc = target === 'echo' || target === 'reverb' ? doc.master[target] : target === 'instrument' ? track.patch.instrument : target === 'arp' ? (track.patch.arp ?? null) : track.patch.effects[target];
  if (!proc) return null;
  // The shared Echo and Reverb always run fully wet on their buses.
  const specs = processorSpecs(proc.typeId).filter((p) => p.automatable !== false && p.max > p.min && !((target === 'echo' || target === 'reverb') && p.id === 'mix'));
  const title = target === 'echo' ? t('smart.masterEcho') : target === 'reverb' ? t('smart.masterReverb') : target === 'arp' ? `${track.name}: ${t('smart.arpeggiator')}` : `${track.name}: ${pluginName(proc.typeId, target === 'instrument' ? 'instrument' : 'effect')}`;
  return (
    <FloatingWindow title={title} onClose={() => usePluginEditor.setState({ trackId: null, target: null })} initial={{ x: Math.max(20, window.innerWidth / 2 - 210), y: 140 }} testId="plugin-editor">
      {typeof target === 'number' ? <EffectHeader key={`${track.id}:${target}:${proc.typeId}`} trackId={track.id} index={target} typeId={proc.typeId} state={proc.state} bypass={Boolean(proc.bypass)} /> : null}
      {proc.typeId === 'channel-eq' ? <EqCurve state={proc.state} /> : null}
      {(proc.typeId === 'amp-designer' || proc.typeId === 'bass-amp-designer') && typeof target === 'number' ? (
        <AmpEditor trackId={track.id} index={target} typeId={proc.typeId} state={proc.state} />
      ) : proc.typeId === 'pedalboard' && typeof target === 'number' ? (
        <PedalboardEditor trackId={track.id} index={target} state={proc.state} />
      ) : (
      <div className={styles.editor}>
        {specs.map((spec) => {
          const value = proc.state[spec.id] ?? spec.default;
          const set = (v: number) => (target === 'echo' || target === 'reverb' ? setMasterSendParam(target, spec.id, v, spec.name) : setPluginParam(track.id, target, spec.id, v, spec.name));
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
              {shown ? <ValueEntry text={shown} onSet={(v) => set(Math.max(spec.min, Math.min(spec.max, v)))} param={spec.id} /> : <span />}
            </div>
          );
        })}
      </div>
      )}
    </FloatingWindow>
  );
}

/** A parameter's value; double-click to type a new one. */
function ValueEntry({ text, onSet, param }: { text: string; onSet: (v: number) => void; param: string }) {
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <span className={styles.editorValue} onDoubleClick={() => setEditing(true)} title={t('smart.typeValue')} data-value={param}>
        {text}
      </span>
    );
  }
  return (
    <input
      className={styles.editorValue}
      autoFocus
      defaultValue={parseFloat(text)}
      data-value-input={param}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          const v = Number((e.target as HTMLInputElement).value);
          if (Number.isFinite(v)) onSet(v);
          setEditing(false);
        } else if (e.key === 'Escape') setEditing(false);
      }}
      onBlur={() => setEditing(false)}
    />
  );
}

/** Effect editor header: power, preset menu (factory and user), Save, Compare. */
function EffectHeader({ trackId, index, typeId, state, bypass }: { trackId: string; index: number; typeId: string; state: Record<string, number>; bypass: boolean }) {
  const [lists, setLists] = useState<Awaited<ReturnType<typeof presetsFor>> | null>(null);
  const [preset, setPreset] = useState('');
  // Compare toggles between the edited settings and those of the last loaded preset (or as opened).
  const saved = useRef<Record<string, number>>({ ...state });
  const edited = useRef<Record<string, number> | null>(null);
  const [comparing, setComparing] = useState(false);
  useEffect(() => {
    void presetsFor(typeId).then(setLists);
  }, [typeId]);
  const load = (name: string) => {
    const all = [...(lists?.factory ?? []), ...(lists?.user ?? [])];
    const p = all.find((x) => x.name === name);
    if (!p) return;
    applyPreset(trackId, index, p.values, p.name);
    saved.current = { ...p.values };
    edited.current = null;
    setComparing(false);
    setPreset(name);
  };
  return (
    <div className={styles.editorHeader}>
      <button className={styles.power} aria-pressed={!bypass} aria-label={bypass ? t('smart.off') : t('smart.on')} onClick={() => toggleBypass(trackId, index)} data-testid="editor-bypass">
        <Icon name="power" size={11} />
      </button>
      <select value={preset} onChange={(e) => load(e.target.value)} aria-label={t('smart.presets')} data-testid="editor-presets">
        <option value="" disabled>{t('smart.presets')}</option>
        <optgroup label={t('smart.factoryPresets')}>
          {(lists?.factory ?? []).map((p) => <option key={`f:${p.name}`} value={p.name}>{p.name}</option>)}
        </optgroup>
        {lists?.user.length ? (
          <optgroup label={t('smart.userPresets')}>
            {lists.user.map((p) => <option key={`u:${p.name}`} value={p.name}>{p.name}</option>)}
          </optgroup>
        ) : null}
      </select>
      <button
        className={styles.btn}
        onClick={() =>
          void prompt(t('smart.savePreset'), t('smart.presetName'), preset || pluginName(typeId, 'effect'), t('common.save')).then(async (name) => {
            if (!name) return;
            await window.gbr.presets.save(typeId, name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80), JSON.stringify({ name, values: state }));
            setLists(await presetsFor(typeId));
            setPreset(name);
            saved.current = { ...state };
          })
        }
        data-testid="editor-save-preset"
      >
        {t('smart.savePreset')}
      </button>
      <button
        className={styles.btn}
        aria-pressed={comparing}
        onClick={() => {
          if (!comparing) {
            edited.current = { ...state };
            applyPreset(trackId, index, saved.current, t('smart.compare'));
          } else if (edited.current) applyPreset(trackId, index, edited.current, t('smart.compare'));
          setComparing(!comparing);
        }}
        data-testid="editor-compare"
      >
        {t('smart.compare')}
      </button>
    </div>
  );
}

/** Channel EQ response curve (20 Hz to 20 kHz, ±24 dB). */
function EqCurve({ state }: { state: Record<string, number> }) {
  const w = 400;
  const h = 110;
  const points: string[] = [];
  for (let x = 0; x <= w; x += 2) {
    const f = 20 * Math.pow(1000, x / w);
    const db = Math.max(-24, Math.min(24, channelEqResponseDb(state, f)));
    points.push(`${x},${(h / 2 - (db / 24) * (h / 2 - 4)).toFixed(1)}`);
  }
  return (
    <svg className={styles.eqCurve} viewBox={`0 0 ${w} ${h}`} width="100%" height={h} aria-label="EQ curve" data-testid="eq-curve">
      <line x1="0" x2={w} y1={h / 2} y2={h / 2} stroke="var(--separator)" />
      {[100, 1000, 10000].map((f) => {
        const x = (Math.log(f / 20) / Math.log(1000)) * w;
        return <line key={f} x1={x} x2={x} y1="0" y2={h} stroke="var(--separator)" strokeDasharray="2 3" />;
      })}
      <polyline points={points.join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2" />
    </svg>
  );
}
