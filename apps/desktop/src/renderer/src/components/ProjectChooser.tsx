import { TEMPLATE_TEMPO } from '@gbr/content';
import { DEFAULT_TEMPO, type KeyMode, NOTE_NAMES_SHARP, TEMPO_MAX, TEMPO_MIN, TIME_SIGNATURES } from '@gbr/shared';
import { Icon } from '@gbr/ui-kit';
import { useRef, useState } from 'react';
import { create } from 'zustand';
import { t } from '../i18n';
import { deviceLabel, useAudioDevices } from '../state/devices';
import { newProject, open, openPath } from '../state/file-actions';
import { type TemplateId, useUi } from '../state/ui';
import { Dialog } from './Dialog';
import { showContextMenu } from './Menu';
import styles from './Dialogs.module.css';
import { TemplateArt } from './TemplateArt';
import { ChooserCompose } from '../compose/ComposeDialog';
import { LessonTiles } from '../lessons/LessonTiles';
import { TutorialList } from '../tutorials/TutorialList';
import tutorialStyles from '../tutorials/Tutorials.module.css';

const TEMPLATES: TemplateId[] = ['empty', 'keyboard', 'amp', 'voice', 'hiphop', 'electronic', 'songwriter'];
/** Templates whose track content exists yet. The rest are shown disabled until their phase lands. */
const AVAILABLE = new Set<TemplateId>(['empty', 'keyboard', 'amp', 'voice', 'hiphop', 'electronic', 'songwriter']);

type Section = 'new' | 'compose' | 'learn' | 'tutorials' | 'recent';

const SECTION_ICONS = { new: 'plus', compose: 'sparkle', learn: 'note', tutorials: 'help', recent: 'clock' } as const;

/** The chooser's section and lesson tab, kept while it is closed (leaving a lesson returns to Learn to Play). */
export const useChooser = create<{ section: Section; lessonTab: 'guitar' | 'piano' | 'mine' }>(() => ({ section: 'new', lessonTab: 'piano' }));

export function ProjectChooser() {
  const hasProject = useUi((s) => s.hasProject);
  const settings = useUi((s) => s.settings);
  const section = useChooser((s) => s.section);
  const setSection = (id: Section) => useChooser.setState({ section: id });
  const [template, setTemplate] = useState<TemplateId>('empty');
  const [details, setDetails] = useState(false);
  const [tempo, setTempo] = useState(DEFAULT_TEMPO);
  const [root, setRoot] = useState(0);
  const [mode, setMode] = useState<KeyMode>('major');
  const [signature, setSignature] = useState('4/4');
  const devices = useAudioDevices();
  const taps = useRef<number[]>([]);

  const choose = () => {
    if (section !== 'new') return;
    const [numerator, denominator] = signature.split('/').map(Number) as [number, number];
    void newProject({ template, tempo, key: { root, mode }, timeSignature: { numerator, denominator } });
  };

  const tap = () => {
    const now = performance.now();
    const recent = taps.current.filter((x) => now - x < 2500);
    recent.push(now);
    taps.current = recent.slice(-6);
    if (taps.current.length >= 2) {
      const first = taps.current[0]!;
      const avg = (now - first) / (taps.current.length - 1);
      setTempo(Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, Math.round(60000 / avg))));
    }
  };

  const na = t('common.notAvailable');
  const recent = settings?.recentProjects ?? [];

  return (
    <Dialog
      title={t('chooser.title')}
      testId="project-chooser"
      onClose={hasProject ? () => useUi.getState().enterStudio() : undefined}
      footer={
        <>
          <button className={styles.disclosure} aria-expanded={details} onClick={() => setDetails((d) => !d)} data-testid="chooser-details-toggle">
            <Icon name={details ? 'chevronDown' : 'chevronRight'} size={12} />
            {t('chooser.details')}
          </button>
          <button className={styles.button} onClick={() => void open()} data-testid="chooser-open">{t('chooser.openExisting')}</button>
          <button className={`${styles.button} ${styles.primary}`} disabled={section !== 'new'} onClick={choose} data-testid="chooser-choose">
            {t('common.choose')}
          </button>
        </>
      }
    >
      <div
        className={styles.chooser}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLSelectElement)) choose();
        }}
      >
        <div className={styles.chooserMain}>
          <nav className={styles.sidebar} aria-label="Project chooser sections" role="tablist" aria-orientation="vertical">
            {(['new', 'compose', 'learn', 'tutorials', 'recent'] as const).map((id) => (
              <button key={id} role="tab" className={styles.sideItem} aria-selected={section === id} onClick={() => setSection(id)} data-section={id}>
                <Icon name={SECTION_ICONS[id]} size={14} />
                {t(`chooser.${id === 'new' ? 'newProject' : id}`)}
              </button>
            ))}
          </nav>
          {section === 'new' ? (
            <div className={styles.grid} role="listbox" aria-label={t('chooser.newProject')}>
              {TEMPLATES.map((id, i) => {
                const available = AVAILABLE.has(id);
                return (
                  <button
                    key={id}
                    role="option"
                    aria-selected={template === id}
                    className={styles.tile}
                    disabled={!available}
                    title={available ? undefined : na}
                    data-template={id}
                    data-autofocus={i === 0 ? '' : undefined}
                    onClick={() => {
                      setTemplate(id);
                      // Templates suggest a tempo that suits them; Details can still change it.
                      const suggested = TEMPLATE_TEMPO[id as keyof typeof TEMPLATE_TEMPO];
                      setTempo(suggested ?? DEFAULT_TEMPO);
                    }}
                    onDoubleClick={choose}
                  >
                    <TemplateArt id={id} className={styles.tileArt} />
                    <span className={styles.tileName}>{t(`chooser.templates.${id}.name`)}</span>
                    <span className={styles.tileDesc}>{t(`chooser.templates.${id}.desc`)}</span>
                  </button>
                );
              })}
            </div>
          ) : section === 'compose' ? (
            <ChooserCompose />
          ) : section === 'learn' ? (
            <LessonTiles />
          ) : section === 'tutorials' ? (
            <div className={tutorialStyles.chooserPane}>
              <TutorialList />
            </div>
          ) : (
            section === 'recent' && recent.length > 0 ? (
              <div className={styles.recentList} role="listbox" aria-label={t('chooser.recent')}>
                {recent.map((r) => (
                  <button
                    key={r.path}
                    role="option"
                    className={styles.recentRow}
                    data-recent={r.name}
                    title={r.path}
                    onDoubleClick={() => void openPath(r.path)}
                    onKeyDown={(e) => e.key === 'Enter' && void openPath(r.path)}
                    onContextMenu={(e) =>
                      showContextMenu(e, [
                        { kind: 'action', label: t('chooser.open'), run: () => void openPath(r.path) },
                        { kind: 'action', label: t('chooser.showInExplorer'), run: () => void window.gbr.project.reveal(r.path) },
                        { kind: 'action', label: t('chooser.removeFromList'), run: () => void window.gbr.settings.set({ recentProjects: recent.filter((x) => x.path !== r.path) }).then((s) => useUi.getState().setSettings(s)) },
                      ])
                    }
                  >
                    <span className={styles.recentName}>{r.name}</span>
                    <span className={styles.recentMeta}>{new Date(r.modified).toLocaleString()}</span>
                    <span className={styles.recentMeta}>{Math.round(r.tempo)} BPM · {r.key}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className={styles.listEmpty}>{t('chooser.noRecent')}</div>
            )
          )}
        </div>
        {details && section === 'new' ? (
          <div className={styles.details} data-testid="chooser-details">
            <span className={styles.detailsLabel}>{t('chooser.tempo')}</span>
            <div className={styles.detailsControl}>
              <input type="range" min={40} max={240} value={Math.min(240, Math.max(40, tempo))} onChange={(e) => setTempo(Number(e.target.value))} aria-label={t('chooser.tempo')} />
              <input
                type="number"
                className={styles.tempoField}
                min={TEMPO_MIN}
                max={TEMPO_MAX}
                value={tempo}
                onChange={(e) => setTempo(Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, Math.round(Number(e.target.value) || DEFAULT_TEMPO))))}
                aria-label={`${t('chooser.tempo')} BPM`}
                data-testid="chooser-tempo"
              />
              <button className={styles.button} onClick={tap} data-testid="chooser-tap">{t('chooser.tapTempo')}</button>
            </div>
            <span className={styles.detailsLabel}>{t('chooser.key')}</span>
            <div className={styles.detailsControl}>
              <select value={root} onChange={(e) => setRoot(Number(e.target.value))} aria-label={t('chooser.key')} data-testid="chooser-key">
                {NOTE_NAMES_SHARP.map((n, i) => <option key={n} value={i}>{n}</option>)}
              </select>
              <div className={styles.segment} role="group">
                <button aria-pressed={mode === 'major'} onClick={() => setMode('major')}>{t('chooser.major')}</button>
                <button aria-pressed={mode === 'minor'} onClick={() => setMode('minor')} data-testid="chooser-minor">{t('chooser.minor')}</button>
              </div>
            </div>
            <span className={styles.detailsLabel}>{t('chooser.timeSignature')}</span>
            <div className={styles.detailsControl}>
              <select value={signature} onChange={(e) => setSignature(e.target.value)} aria-label={t('chooser.timeSignature')} data-testid="chooser-signature">
                {TIME_SIGNATURES.map(([n, d]) => <option key={`${n}/${d}`} value={`${n}/${d}`}>{n}/{d}</option>)}
              </select>
            </div>
            <span className={styles.detailsLabel}>{t('chooser.outputDevice')}</span>
            <div className={styles.detailsControl}>
              <select
                value={settings?.audio.outputDeviceId ?? 'default'}
                onChange={(e) => void window.gbr.settings.set({ audio: { outputDeviceId: e.target.value } }).then((s) => useUi.getState().setSettings(s))}
                aria-label={t('chooser.outputDevice')}
              >
                <option value="default">{t('chooser.systemDefault')}</option>
                {devices.outputs.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{deviceLabel(d, i)}</option>)}
              </select>
            </div>
            <span className={styles.detailsLabel}>{t('chooser.inputDevice')}</span>
            <div className={styles.detailsControl}>
              <select
                value={settings?.audio.inputDeviceId ?? 'default'}
                onChange={(e) => void window.gbr.settings.set({ audio: { inputDeviceId: e.target.value } }).then((s) => useUi.getState().setSettings(s))}
                aria-label={t('chooser.inputDevice')}
              >
                <option value="default">{t('chooser.systemDefault')}</option>
                {devices.inputs.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{deviceLabel(d, i)}</option>)}
              </select>
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
