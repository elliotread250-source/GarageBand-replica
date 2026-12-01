import { Icon } from '@gbr/ui-kit';
import { useState } from 'react';
import { t } from '../i18n';
import { useProject } from '../state/project';
import { useUi } from '../state/ui';
import { CommandButton } from './CommandButton';
import styles from './Shell.module.css';

export function Library({ width }: { width: number }) {
  return (
    <aside className={styles.pane} style={{ width, flex: 'none' }} aria-label={t('cmd.view.library')} data-testid="pane-library" data-qh="library">
      <div className={styles.libraryHero}>
        <Icon name="keys" size={44} />
        <span>{t('cmd.view.library')}</span>
      </div>
      <div className={styles.searchRow}>
        <Icon name="search" size={13} />
        <input type="search" placeholder={t('panes.search')} aria-label={t('panes.search')} disabled title={t('common.notAvailable')} />
      </div>
      <div className={styles.paneBody}>
        <div className={styles.empty}>{t('panes.libraryEmpty')}</div>
      </div>
    </aside>
  );
}

export function TracksArea() {
  const ts = useProject((s) => s.timeSignature);
  const bars = Array.from({ length: 64 }, (_, i) => i + 1);
  return (
    <section className={styles.tracksArea} aria-label="Tracks area" data-testid="tracks-area">
      <div className={styles.tracksHeaderRow}>
        <div className={styles.tracksTools}>
          <CommandButton command="track.new" qh="addTrack" icon="plus" />
          <CommandButton command="mix.showAutomation" qh="automation" icon="automation" />
          <CommandButton command="view.catchPlayhead" qh="catch" icon="catch" />
        </div>
        <div className={styles.ruler} data-qh="ruler" aria-label={`Ruler, ${ts.numerator}/${ts.denominator}`}>
          {bars.map((b) => (
            <div key={b} className={styles.rulerBar} style={{ left: (b - 1) * 96, width: 96 }}>{b}</div>
          ))}
        </div>
        <div className={styles.zoom} data-qh="zoom">
          <input type="range" min={0} max={100} defaultValue={40} disabled aria-label={t('qh.zoom.title')} title={`${t('qh.zoom.title')}: ${t('common.notAvailable')}`} />
        </div>
      </div>
      <div className={styles.tracksBody}>
        <div className={styles.trackHeaders} />
        <div className={styles.lanes} data-qh="tracksArea">
          <div className={styles.lanesHint}>{t('panes.tracksHint')}</div>
        </div>
      </div>
    </section>
  );
}

export function BottomPane({ height }: { height: number }) {
  const bottom = useUi((s) => s.bottom);
  if (!bottom) return null;
  const isSmart = bottom === 'smartControls';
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
        ) : (
          <div className={styles.empty}>{t(right === 'loops' ? 'panes.loopsEmpty' : 'panes.mediaEmpty')}</div>
        )}
      </div>
    </aside>
  );
}
