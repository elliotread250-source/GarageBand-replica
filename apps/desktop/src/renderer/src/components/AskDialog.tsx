import { useState } from 'react';
import { finishDialog, useDialogQueue } from '../state/dialogs';
import { t } from '../i18n';
import { Dialog } from './Dialog';
import styles from './Dialogs.module.css';

/** Renders whichever ask()/prompt() question is waiting. */
export function AskDialogHost() {
  const current = useDialogQueue((s) => s.current);
  if (!current) return null;
  if (current.kind === 'prompt') return <PromptBody key={current.title + current.value} />;
  const answer = (id: string) => {
    finishDialog();
    current.resolve(id);
  };
  const cancel = current.buttons.find((b) => b.cancel);
  return (
    <Dialog
      title={current.title}
      onClose={cancel ? () => answer(cancel.id) : undefined}
      testId="ask-dialog"
      footer={current.buttons.map((b) => (
        <button key={b.id} className={`${styles.button} ${b.primary ? styles.primary : ''}`} data-autofocus={b.primary ? '' : undefined} data-answer={b.id} onClick={() => answer(b.id)}>
          {b.label}
        </button>
      ))}
    >
      <div className={styles.content} style={{ width: 420 }}>
        <p style={{ margin: 0, fontSize: 13 }}>{current.message}</p>
        {current.detail ? <p style={{ margin: '8px 0 0', color: 'var(--text-secondary)' }}>{current.detail}</p> : null}
      </div>
    </Dialog>
  );
}

function PromptBody() {
  const current = useDialogQueue((s) => s.current);
  const [value, setValue] = useState(current?.kind === 'prompt' ? current.value : '');
  if (!current || current.kind !== 'prompt') return null;
  const done = (result: string | null) => {
    finishDialog();
    current.resolve(result);
  };
  return (
    <Dialog
      title={current.title}
      onClose={() => done(null)}
      testId="prompt-dialog"
      footer={
        <>
          <button className={styles.button} onClick={() => done(null)}>{t('common.cancel')}</button>
          <button className={`${styles.button} ${styles.primary}`} onClick={() => done(value)} data-answer="ok">{current.confirm}</button>
        </>
      }
    >
      <div className={styles.content} style={{ width: 380 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {current.label}
          <input
            type="text"
            value={value}
            data-autofocus
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') done(value);
            }}
            onFocus={(e) => e.target.select()}
          />
        </label>
      </div>
    </Dialog>
  );
}
