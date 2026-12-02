import { create } from 'zustand';
import type { Settings, SettingsPatch } from '@gbr/shared';
import { Children, cloneElement, isValidElement, useEffect, useState } from 'react';
import { audio } from '../audio/engine-client';
import { resetMidi, useMidi } from '../audio/midi';
import { t } from '../i18n';
import { deviceLabel, useAudioDevices } from '../state/devices';
import { useUi } from '../state/ui';
import { Dialog } from './Dialog';
import styles from './Dialogs.module.css';

type Tab = 'general' | 'audio' | 'metronome' | 'loops' | 'myInfo' | 'advanced';
const TABS: Tab[] = ['general', 'audio', 'metronome', 'loops', 'myInfo', 'advanced'];

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  // The row's label names its select or field for screen readers.
  const named = Children.map(children, (child) =>
    isValidElement<{ 'aria-label'?: string }>(child) && (child.type === 'select' || child.type === 'input') && !child.props['aria-label'] ? cloneElement(child, { 'aria-label': label }) : child,
  );
  return (
    <>
      <label className={styles.formLabel}>{label}</label>
      <div className={styles.formControl}>{named}</div>
    </>
  );
}

function Check({ label, checked, onChange, disabled, title }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; title?: string }) {
  return (
    <label className={styles.formFull} title={title}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** The open Settings tab (Record > Metronome Settings opens it on Metronome). */
export const useSettingsTab = create<{ tab: Tab }>(() => ({ tab: 'general' }));

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const settings = useUi((s) => s.settings);
  const tab = useSettingsTab((s) => s.tab);
  const setTab = (id: Tab) => useSettingsTab.setState({ tab: id });
  const devices = useAudioDevices();
  const midi = useMidi();
  const [latency, setLatency] = useState(audio.getLatency());
  useEffect(() => {
    const timer = setInterval(() => setLatency(audio.getLatency()), 500);
    return () => clearInterval(timer);
  }, []);
  if (!settings) return null;

  const save = (patch: SettingsPatch) => void window.gbr.settings.set(patch).then((s) => useUi.getState().setSettings(s));
  const s: Settings = settings;
  const na = t('common.notAvailable');

  return (
    <Dialog title={t('settings.title')} onClose={onClose} testId="dialog-settings">
      <div className={styles.settings}>
        <div className={styles.tabs} role="tablist">
          {TABS.map((id) => (
            <button key={id} role="tab" aria-selected={tab === id} className={styles.tab} data-tab={id} onClick={() => setTab(id)}>
              {t(`settings.tabs.${id}`)}
            </button>
          ))}
        </div>
        <div className={styles.form} role="tabpanel">
          {tab === 'general' ? (
            <>
              <Row label={t('settings.cycleRecording')}>
                <select value={s.general.cycleRecordingMode} onChange={(e) => save({ general: { cycleRecordingMode: e.target.value as 'takes' | 'merge' } })} data-testid="setting-cycle-mode">
                  <option value="takes">{t('settings.createTakes')}</option>
                  <option value="merge">{t('settings.merge')}</option>
                </select>
              </Row>
              <Row label={t('settings.language')}>
                <select value="en" disabled><option value="en">{t('settings.english')}</option></select>
              </Row>
              <Row label={t('settings.density')}>
                <select value={s.general.density} onChange={(e) => save({ general: { density: e.target.value as 'comfortable' | 'compact' } })}>
                  <option value="comfortable">{t('settings.comfortable')}</option>
                  <option value="compact">{t('settings.compact')}</option>
                </select>
              </Row>
              <Check label={t('settings.showQuickHelp')} checked={s.general.showQuickHelpOnLaunch} onChange={(v) => save({ general: { showQuickHelpOnLaunch: v } })} />
              <Check label={t('settings.autoUpdates')} checked={s.general.autoCheckUpdates} onChange={(v) => save({ general: { autoCheckUpdates: v } })} />
            </>
          ) : null}
          {tab === 'audio' ? (
            <>
              <Row label={t('settings.outputDevice')}>
                <select value={s.audio.outputDeviceId} onChange={(e) => save({ audio: { outputDeviceId: e.target.value } })} data-testid="setting-output-device">
                  <option value="default">{t('chooser.systemDefault')}</option>
                  {devices.outputs.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{deviceLabel(d, i)}</option>)}
                </select>
              </Row>
              <Row label={t('settings.inputDevice')}>
                <select value={s.audio.inputDeviceId} onChange={(e) => save({ audio: { inputDeviceId: e.target.value } })}>
                  <option value="default">{t('chooser.systemDefault')}</option>
                  {devices.inputs.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{deviceLabel(d, i)}</option>)}
                </select>
              </Row>
              <Row label={t('settings.latencyMode')}>
                <select value={s.audio.latencyMode} onChange={(e) => save({ audio: { latencyMode: e.target.value as 'lowest' | 'balanced' | 'safe' } })}>
                  <option value="lowest">{t('settings.lowest')}</option>
                  <option value="balanced">{t('settings.balanced')}</option>
                  <option value="safe">{t('settings.safe')}</option>
                </select>
              </Row>
              <Row label={t('settings.keyboardSensitivity')}>
                <input type="range" min={0} max={1} step={0.01} value={s.audio.keyboardSensitivity} onChange={(e) => save({ audio: { keyboardSensitivity: Number(e.target.value) } })} />
              </Row>
              <Row label={t('settings.latency')}>
                <span data-testid="setting-latency">
                  {latency ? t('settings.latencyValue', { total: latency.totalMs.toFixed(1), base: latency.baseMs.toFixed(1), output: latency.outputMs.toFixed(1) }) : t('settings.latencyUnknown')}
                </span>
              </Row>
              <Row label={t('settings.midiStatus')}>
                <span data-testid="setting-midi-status">
                  {midi.error ? t('settings.midiError', { detail: midi.error }) : midi.inputs.length === 0 ? t('settings.midiNone') : `${t('settings.midiInputs', { count: midi.inputs.length })}: ${midi.inputs.map((i) => i.name).join(', ')}`}
                </span>
                <button className={styles.button} onClick={() => void resetMidi()}>{t('settings.resetMidi')}</button>
              </Row>
              <Check label={t('settings.thirdParty')} checked={false} onChange={() => undefined} disabled title={na} />
            </>
          ) : null}
          {tab === 'metronome' ? (
            <>
              <Row label={t('settings.clickSound')}>
                <select value={s.metronome.sound} onChange={(e) => save({ metronome: { sound: e.target.value as Settings['metronome']['sound'] } })} data-testid="setting-click-sound">
                  {(['classic', 'woodblock', 'cowbell', 'beep'] as const).map((v) => <option key={v} value={v}>{t(`settings.${v}`)}</option>)}
                </select>
              </Row>
              <Row label={t('settings.volume')}>
                <input type="range" min={0} max={1} step={0.01} value={s.metronome.volume} onChange={(e) => save({ metronome: { volume: Number(e.target.value) } })} />
              </Row>
              <Row label={t('settings.countInLength')}>
                <select value={s.metronome.countInBars} onChange={(e) => save({ metronome: { countInBars: Number(e.target.value) as 0 | 1 | 2 } })}>
                  <option value={0}>{t('settings.none')}</option>
                  <option value={1}>{t('settings.oneBar')}</option>
                  <option value={2}>{t('settings.twoBars')}</option>
                </select>
              </Row>
              <Check label={t('settings.accentBar')} checked={s.metronome.accentBar} onChange={(v) => save({ metronome: { accentBar: v } })} />
              <Check label={t('settings.whileRecording')} checked={s.metronome.whileRecording} onChange={(v) => save({ metronome: { whileRecording: v } })} />
              <Check label={t('settings.whilePlaying')} checked={s.metronome.whilePlaying} onChange={(v) => save({ metronome: { whilePlaying: v } })} />
            </>
          ) : null}
          {tab === 'loops' ? (
            <>
              <Check label={t('settings.filterRelevant')} checked={s.loops.filterRelevant} onChange={(v) => save({ loops: { filterRelevant: v } })} />
              <Check label={t('settings.showOriginal')} checked={s.loops.showOriginalTempoKey} onChange={(v) => save({ loops: { showOriginalTempoKey: v } })} />
            </>
          ) : null}
          {tab === 'myInfo' ? (
            <>
              <Row label={t('settings.composer')}>
                <input type="text" defaultValue={s.myInfo.composer} onBlur={(e) => save({ myInfo: { composer: e.target.value } })} data-testid="setting-composer" />
              </Row>
              <Row label={t('settings.artist')}>
                <input type="text" defaultValue={s.myInfo.artist} onBlur={(e) => save({ myInfo: { artist: e.target.value } })} />
              </Row>
              <Row label={t('settings.album')}>
                <input type="text" defaultValue={s.myInfo.album} onBlur={(e) => save({ myInfo: { album: e.target.value } })} />
              </Row>
            </>
          ) : null}
          {tab === 'advanced' ? (
            <>
              <Row label={t('settings.bitDepth')}>
                <select value={s.advanced.recordingBitDepth} onChange={(e) => save({ advanced: { recordingBitDepth: Number(e.target.value) as 16 | 24 } })}>
                  <option value={16}>{t('settings.bit16')}</option>
                  <option value={24}>{t('settings.bit24')}</option>
                </select>
              </Row>
              <Row label={t('settings.thumbnails')}>
                <select value={s.advanced.movieThumbnails} onChange={(e) => save({ advanced: { movieThumbnails: e.target.value as 'low' | 'high' } })}>
                  <option value="low">{t('settings.low')}</option>
                  <option value="high">{t('settings.high')}</option>
                </select>
              </Row>
              <Row label={t('settings.autosave')}>
                <input type="number" min={15} max={3600} defaultValue={s.advanced.autosaveSeconds} onBlur={(e) => save({ advanced: { autosaveSeconds: Math.max(15, Math.min(3600, Math.round(Number(e.target.value) || 60))) } })} />
              </Row>
              <Check label={t('settings.autoNormalize')} checked={s.advanced.autoNormalize} onChange={(v) => save({ advanced: { autoNormalize: v } })} />
              <Check label={t('settings.openLast')} checked={s.advanced.openLastProjectAtLaunch} onChange={(v) => save({ advanced: { openLastProjectAtLaunch: v } })} />
              <div className={styles.formFull}>
                <button className={styles.button} onClick={() => void window.gbr.app.openExternal('logs-folder')}>{t('settings.openLogs')}</button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
