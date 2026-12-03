import { Icon } from '@gbr/ui-kit';
import { useEffect } from 'react';
import { primaryShortcut } from '../commands/shortcuts';
import { hasString, t } from '../i18n';
import { useUi } from '../state/ui';
import { useTransport } from '../state/transport';
import styles from './Shell.module.css';

/** Floating panel describing whatever control is under the pointer. */
export function QuickHelp() {
  const open = useUi((s) => s.quickHelp);
  const topic = useUi((s) => s.quickHelpTopic);
  const overrides = useUi((s) => s.settings?.shortcuts) ?? {};

  useEffect(() => {
    if (!open) return;
    const onMove = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      // A labelled control explains itself; otherwise the help topic of the area it sits in.
      const control = target?.closest?.('button, input, select, [role="slider"], [role="tab"], [role="menuitem"], [role="option"]') as HTMLElement | null;
      const labelled = control && (control.getAttribute('aria-label') || control.title) && !control.dataset.qh ? control : null;
      if (labelled) {
        useUi.getState().setQuickHelpTopic(`@${labelled.getAttribute('aria-label') ?? ''}|${labelled.title}|${labelled.dataset.command ?? ''}`);
        return;
      }
      const el = target?.closest?.('[data-qh]') as HTMLElement | null;
      useUi.getState().setQuickHelpTopic(el?.dataset.qh ?? null);
    };
    window.addEventListener('mouseover', onMove);
    return () => window.removeEventListener('mouseover', onMove);
  }, [open]);

  if (!open) return null;
  if (topic?.startsWith('@')) {
    const [label, title, command] = topic.slice(1).split('|') as [string, string, string];
    const shortcut = command ? primaryShortcut(command, overrides) : undefined;
    const name = label || title;
    const body = command && hasString(`help.${command}`) ? t(`help.${command}`) : title && title !== name ? title : t('qh.control.body');
    return (
      <div className={styles.quickHelp} role="status" aria-live="polite" data-testid="quick-help">
        <div className={styles.quickHelpTitle}>{name}</div>
        <div>{body}</div>
        {shortcut ? <div className={styles.quickHelpKeys}>{shortcut}</div> : null}
      </div>
    );
  }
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
    <div className={styles.toasts} role="region" aria-label="Notifications" data-testid="toasts">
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

/** Announces transport changes to screen readers (Narrator): playing, recording, stopped. */
export function TransportAnnouncer() {
  const playing = useTransport((s) => s.playing);
  const recording = useTransport((s) => s.recording);
  const text = recording ? t('announce.recording') : playing ? t('announce.playing') : t('announce.stopped');
  return (
    <div className={styles.srOnly} role="status" aria-live="polite" data-testid="announcer">
      {text}
    </div>
  );
}
