import { Icon } from '@gbr/ui-kit';
import { Dialog } from '../components/Dialog';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import { endTour } from '../help/Tour';
import { TUTORIALS } from './content';
import { startTutorial, useCoach } from './engine';
import styles from './Tutorials.module.css';

/** The tutorials as cards: what each teaches, how long it takes and whether it was finished. */
export function TutorialList() {
  const completed = useCoach((s) => s.completed);
  return (
    <div className={styles.list}>
      <p className={styles.intro}>{t('tutorials.intro')}</p>
      <div className={styles.cards} role="list">
        {TUTORIALS.map((tut, i) => {
          const done = completed.includes(tut.id);
          return (
            <div key={tut.id} role="listitem">
              <button
                className={styles.card}
                data-tutorial={tut.id}
                data-testid={`tutorial-${tut.id}`}
                data-autofocus={i === 0 ? '' : undefined}
                onClick={() => {
                  endTour();
                  if (useUi.getState().dialog === 'tutorials') useUi.getState().closeDialog();
                  void startTutorial(tut);
                }}
              >
                <span className={styles.cardIcon}><Icon name={tut.icon} size={22} /></span>
                <span className={styles.cardText}>
                  <span className={styles.cardTitle}>
                    {t(`tutorials.${tut.id}.title`)}
                    {done ? <span className={styles.done} data-testid="tutorial-done"><Icon name="check" size={11} /> {t('tutorials.done')}</span> : null}
                  </span>
                  <span className={styles.cardSummary}>{t(`tutorials.${tut.id}.summary`)}</span>
                  <span className={styles.cardMeta}>{t('tutorials.meta', { minutes: tut.minutes, steps: tut.steps.length })}</span>
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Help > Tutorials. */
export function TutorialsDialog() {
  return (
    <Dialog title={t('tutorials.title')} onClose={() => useUi.getState().closeDialog()} testId="tutorials-dialog">
      <TutorialList />
    </Dialog>
  );
}
