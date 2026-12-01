import { Icon } from '@gbr/ui-kit';
import { useEffect } from 'react';
import { primaryShortcut } from '../commands/shortcuts';
import { hasString, t } from '../i18n';
import { useUi } from '../state/ui';
import styles from './Shell.module.css';

/** Floating panel describing whatever control is under the pointer. */
export function QuickHelp() {
  const open = useUi((s) => s.quickHelp);
  const topic = useUi((s) => s.quickHelpTopic);
  const overrides = useUi((s) => s.settings?.shortcuts) ?? {};

  useEffect(() => {
    if (!open) return;
    const onMove = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('[data-qh]') as HTMLElement | null;
      useUi.getState().setQuickHelpTopic(el?.dataset.qh ?? null);
    };
    window.addEventListener('mouseover', onMove);
    return () => window.removeEventListener('mouseover', onMove);
  }, [open]);

  if (!open) return null;
  const id = topic && hasString(`qh.${topic}.title`) ? topic : 'default';
  const command = topic ? document.querySelector<HTMLElement>(`[data-qh="${topic}"][data-command]`)?.dataset.command : undefined;
  const shortcut = command ? primaryShortcut(command, overrides) : undefined;
  return (
    <div className={styles.quickHelp} role="status" aria-live="polite" data-testid="quick-help">
      <div className={styles.quickHelpTitle}>{t(`qh.${id}.title`)}</div>
      <div>{t(`qh.${id}.body`)}</div>
      {shortcut ? <div className={styles.quickHelpKeys}>{shortcut}</div> : null}
    </div>
  );
}

export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const dismiss = useUi((s) => s.dismissToast);
  if (toasts.length === 0) return null;
  return (
    <div className={styles.toasts} role="region" aria-label="Notifications">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.kind === 'error' ? 'alert' : 'status'}
          className={`${styles.toast} ${toast.kind === 'warning' ? styles.toastWarning : toast.kind === 'error' ? styles.toastError : ''}`}
        >
          <span className={styles.toastText}>{toast.message}</span>
          {toast.actions?.map((a) => (
            <button
              key={a.label}
              className={styles.toastAction}
              onClick={() => {
                a.run();
                dismiss(toast.id);
              }}
            >
              {a.label}
            </button>
          ))}
          <button className={styles.toastClose} aria-label={t('common.close')} onClick={() => dismiss(toast.id)}>
            <Icon name="close" size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
