import { useEffect } from 'react';
import { create } from 'zustand';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import { useCoach } from '../tutorials/engine';
import styles from './Help.module.css';
import dialogStyles from '../components/Dialogs.module.css';

const STEPS = 6;
export const useTour = create<{ step: number | null }>(() => ({ step: null }));

export function startTour(): void {
  useTour.setState({ step: 0 });
}

/** Ends the tour and remembers it was seen (also used when a tutorial starts: that teaches more). */
export function endTour(): void {
  useTour.setState({ step: null });
  const settings = useUi.getState().settings;
  if (settings && !settings.general.firstRunTourDone) void window.gbr.settings.set({ general: { ...settings.general, firstRunTourDone: true } }).then((s) => useUi.getState().setSettings(s));
}

/** The first-run tour (spec 20): six skippable steps from making a track to exporting. */
export function Tour() {
  const step = useTour((s) => s.step);
  const view = useUi((s) => s.view);
  if (step === null || view !== 'studio') return null;
  return (
    <div className={styles.tour} role="dialog" aria-label={t('cmd.help.tour')} data-testid="tour" data-step={step}>
      <div className={styles.tourStep}>{t('tour.step', { n: step + 1, total: STEPS })}</div>
      <h3>{t(`tour.steps.${step}.title`)}</h3>
      <p>{t(`tour.steps.${step}.body`)}</p>
      <div className={styles.tourButtons}>
        <button className={dialogStyles.button} onClick={endTour} data-testid="tour-skip">{t('tour.skip')}</button>
        <span>
          {step > 0 ? <button className={dialogStyles.button} onClick={() => useTour.setState({ step: step - 1 })}>{t('tour.back')}</button> : null}{' '}
          <button className={`${dialogStyles.button} ${dialogStyles.primary}`} onClick={() => (step + 1 >= STEPS ? endTour() : useTour.setState({ step: step + 1 }))} data-testid="tour-next">
            {step + 1 >= STEPS ? t('tour.done') : t('tour.next')}
          </button>
        </span>
      </div>
    </div>
  );
}

/** Starts the tour the first time a project opens, unless it was done or skipped before (never in UI tests). */
export function useFirstRunTour(testMode: boolean | undefined): void {
  const view = useUi((s) => s.view);
  const done = useUi((s) => s.settings?.general.firstRunTourDone);
  const coaching = useCoach((s) => s.tutorial !== null || s.starting);
  useEffect(() => {
    if (testMode === false && view === 'studio' && done === false && !coaching && useTour.getState().step === null) startTour();
  }, [testMode, view, done, coaching]);
}
