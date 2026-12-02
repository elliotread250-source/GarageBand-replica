import { LoopBrowser } from '../loops/LoopBrowser';
import { useState } from 'react';
import { EditorPane } from '../editors/EditorPane';
import { LibraryPane } from '../library/LibraryPane';
import { SmartControlsPane } from '../smart/SmartControls';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import styles from './Shell.module.css';

export function Library({ width }: { width: number }) {
  return (
    <aside className={styles.pane} style={{ width, flex: 'none' }} aria-label={t('cmd.view.library')}>
      <LibraryPane />
    </aside>
  );
}

export function BottomPane({ height }: { height: number }) {
  const bottom = useUi((s) => s.bottom);
  if (!bottom) return null;
  if (bottom === 'editor') {
    return (
      <section className={styles.pane} style={{ height, flex: 'none' }} aria-label={t('cmd.view.editor')}>
        <EditorPane />
      </section>
    );
  }
  const isSmart = bottom === 'smartControls';
  if (isSmart) {
    return (
      <section className={styles.pane} style={{ height, flex: 'none' }} aria-label={t('cmd.view.smartControls')}>
        <SmartControlsPane />
      </section>
    );
  }
  return (
    <section
      className={styles.pane}
      style={{ height, flex: 'none' }}
      aria-label={t(isSmart ? 'cmd.view.smartControls' : 'cmd.view.editor')}
      data-testid={isSmart ? 'pane-smart-controls' : 'pane-editor'}
    >
      <div className={styles.paneHeader}>{t(isSmart ? 'cmd.view.smartControls' : 'cmd.view.editor')}</div>
      <div className={styles.paneBody}>
        <div className={styles.empty}>{t(isSmart ? 'panes.smartEmpty' : 'panes.editorEmpty')}</div>
      </div>
    </section>
  );
}

export function RightPane({ width }: { width: number }) {
  const right = useUi((s) => s.right);
  const [notes, setNotes] = useState('');
  if (!right) return null;
  const titleKey = right === 'loops' ? 'cmd.view.loopBrowser' : right === 'notepad' ? 'cmd.view.notePad' : 'cmd.view.mediaBrowser';
  const testId = right === 'loops' ? 'pane-loops' : right === 'notepad' ? 'pane-notepad' : 'pane-media';
  return (
    <aside className={styles.pane} style={{ width, flex: 'none' }} aria-label={t(titleKey)} data-testid={testId}>
      <div className={styles.paneHeader}>{t(titleKey)}</div>
      <div className={styles.paneBody}>
        {right === 'notepad' ? (
          <textarea
            className={styles.notePad}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('panes.notePadPlaceholder')}
            aria-label={t('cmd.view.notePad')}
          />
        ) : right === 'loops' ? (
          <LoopBrowser />
        ) : (
          <div className={styles.empty}>{t('panes.mediaEmpty')}</div>
        )}
      </div>
    </aside>
  );
}
