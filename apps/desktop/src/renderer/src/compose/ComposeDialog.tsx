import { findPatch, describeSong } from '@gbr/content';
import { findRegion } from '@gbr/model';
import { useMemo, useState } from 'react';
import { create } from 'zustand';
import { Dialog } from '../components/Dialog';
import dialogs from '../components/Dialogs.module.css';
import { t } from '../i18n';
import { useProject } from '../state/project';
import { useSelection } from '../state/selection';
import { useUi } from '../state/ui';
import { type ComposeRequest, composeAndOpen, composeRequest, regionMelody } from './build';
import styles from './Compose.module.css';

export const EXAMPLES = [
  'a sad piano ballad in A minor with strings',
  'upbeat house track, 2 minutes',
  'lofi beat with a melody C E G A G E',
  'dark trap with 808s',
  'happy acoustic folk song',
  'epic cinematic music with brass and choir',
  '80s synthwave with arpeggios',
  'funky bass groove with horns',
  'jazzy waltz with sax',
  'just piano, slow and gentle',
];

/** The last description and how many times "Try Another" was pressed, kept while the app runs. */
export const useComposer = create<{ text: string; variation: number; target: 'new' | 'add'; useRegion: boolean }>(() => ({ text: '', variation: 0, target: 'new', useRegion: false }));

function selectedMelodyRegion() {
  const doc = useProject.getState().doc;
  for (const id of useSelection.getState().regions) {
    const ref = findRegion(doc, id);
    if (ref?.region.kind === 'midi' && ref.region.notes.length >= 3 && ref.track.type === 'instrument') return ref.region;
  }
  return null;
}

interface Controller {
  inChooser: boolean;
  region: ReturnType<typeof selectedMelodyRegion>;
  busy: boolean;
  go(variation: number): Promise<void>;
}

/** The composer's state and actions, shared by the panel and the buttons around it. */
export function useComposeController(inChooser: boolean, onDone?: () => void): Controller {
  const region = useMemo(() => (inChooser ? null : selectedMelodyRegion()), [inChooser]);
  const [busy, setBusy] = useState(false);
  const go = async (variation: number) => {
    if (busy) return;
    setBusy(true);
    useComposer.setState({ variation });
    try {
      const song = await composeAndOpen(requestFor(inChooser, region, variation));
      if (song) onDone?.();
    } finally {
      setBusy(false);
    }
  };
  return { inChooser, region, busy, go };
}

function requestFor(inChooser: boolean, region: Controller['region'], variation: number): ComposeRequest {
  const s = useComposer.getState();
  const hasProject = useUi.getState().hasProject && !inChooser;
  return {
    text: s.text.trim() || 'happy pop song',
    variation,
    target: hasProject ? s.target : 'new',
    melody: region && s.useRegion ? regionMelody(region.notes) : undefined,
  };
}

/** The composer: describe a song (or give a melody) and it is written for the band. */
export function ComposePanel({ controller }: { controller: Controller }) {
  const state = useComposer();
  const { inChooser, region, go } = controller;
  const hasProject = useUi((s) => s.hasProject) && !inChooser;
  const target = hasProject ? state.target : 'new';
  const text = state.text;

  // What the composer understood, and who will play, updated as you type.
  const preview = useMemo(() => {
    try {
      return composeRequest(requestFor(inChooser, region, state.variation));
    } catch {
      return null;
    }
    // requestFor reads these from the store, so they are listed to recompute when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, state.variation, target, state.useRegion, inChooser, region]);

  const spec = preview?.spec ?? describeSong(text || 'happy pop song');
  const players = preview
    ? [...(preview.drums ? [t('compose.drummer')] : []), ...preview.tracks.map((tr) => findPatch(tr.patchId)?.name ?? tr.name)]
    : [];
  const bars = preview?.sections.reduce((n, s) => n + s.bars, 0) ?? 0;

  return (
    <div className={styles.compose} data-testid="compose-panel">
      <p className={styles.intro}>{t('compose.intro')}</p>
      <label className={styles.label} htmlFor="compose-text">{t('compose.prompt')}</label>
      <textarea
        id="compose-text"
        className={styles.text}
        value={text}
        placeholder={t('compose.placeholder')}
        data-autofocus=""
        data-testid="compose-text"
        onChange={(e) => useComposer.setState({ text: e.target.value, variation: 0 })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void go(state.variation);
          }
        }}
      />
      <div className={styles.examples} aria-label={t('compose.examples')} role="group">
        {EXAMPLES.map((ex) => (
          <button key={ex} className={styles.example} onClick={() => useComposer.setState({ text: ex, variation: 0 })}>
            {ex}
          </button>
        ))}
      </div>
      <div className={styles.understood} aria-live="polite" data-testid="compose-understood">
        <span className={styles.label}>{t('compose.understood')}</span>
        {spec.understood.map((u) => (
          <span key={u} className={styles.chip}>{u}</span>
        ))}
      </div>
      {preview ? (
        <div className={styles.band} data-testid="compose-band">
          {t('compose.band', { players: players.join(', '), sections: preview.sections.map((s) => s.name).join(' · '), bars })}
        </div>
      ) : null}
      {hasProject || region ? (
        <div className={styles.options}>
          {hasProject ? (
            <div className={styles.option} role="radiogroup" aria-label={t('compose.where')}>
              <label className={styles.option}>
                <input type="radio" name="compose-target" checked={target === 'new'} onChange={() => useComposer.setState({ target: 'new' })} />
                {t('compose.newProject')}
              </label>
              <label className={styles.option}>
                <input type="radio" name="compose-target" checked={target === 'add'} onChange={() => useComposer.setState({ target: 'add' })} data-testid="compose-add" />
                {t('compose.addToProject')}
              </label>
            </div>
          ) : null}
          {region ? (
            <label className={styles.option}>
              <input type="checkbox" checked={state.useRegion} onChange={(e) => useComposer.setState({ useRegion: e.target.checked })} data-testid="compose-use-region" />
              {t('compose.useRegion', { name: region.name || t('compose.selectedRegion') })}
            </label>
          ) : null}
        </div>
      ) : null}
      <p className={styles.note}>{t('compose.local')}</p>
    </div>
  );
}

/** The Project Chooser's "Compose a Song" section. */
export function ChooserCompose() {
  const controller = useComposeController(true);
  return (
    <div className={styles.chooserPane}>
      <ComposePanel controller={controller} />
      <button className={`${dialogs.button} ${dialogs.primary} ${styles.go}`} disabled={controller.busy} onClick={() => void controller.go(useComposer.getState().variation)} data-testid="compose-go">
        {t('compose.compose')}
      </button>
      <button className={styles.example} onClick={() => useUi.getState().openDialog('transcribe')} data-testid="compose-from-recording">
        {t('compose.fromRecording')}
      </button>
    </div>
  );
}

/** File > Compose a Song… */
export function ComposeDialog() {
  const close = () => useUi.getState().closeDialog();
  const controller = useComposeController(false, close);
  const variation = useComposer((s) => s.variation);
  return (
    <Dialog
      title={t('compose.title')}
      onClose={close}
      testId="compose-dialog"
      footer={
        <>
          <button className={dialogs.button} onClick={close}>{t('common.cancel')}</button>
          <button className={dialogs.button} disabled={controller.busy} onClick={() => void controller.go(variation + 1)} title={t('compose.tryAnotherTip')} data-testid="compose-another">
            {t('compose.tryAnother')}
          </button>
          <button className={`${dialogs.button} ${dialogs.primary}`} disabled={controller.busy} onClick={() => void controller.go(variation)} data-testid="compose-go">
            {t('compose.compose')}
          </button>
        </>
      }
    >
      <div className={dialogs.content}>
        <ComposePanel controller={controller} />
      </div>
    </Dialog>
  );
}
