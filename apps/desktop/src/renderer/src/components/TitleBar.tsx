import { APP_NAME } from '@gbr/shared';
import { Icon } from '@gbr/ui-kit';
import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { useProject } from '../state/project';
import { useUi } from '../state/ui';
import { AppIcon } from './AppIcon';
import styles from './Shell.module.css';

export function TitleBar({ platform }: { platform: string }) {
  const name = useProject((s) => s.doc.meta.name);
  const dirty = useProject((s) => s.revision !== s.savedRevision);
  const view = useUi((s) => s.view);
  const [maximized, setMaximized] = useState(false);

  const title = view === 'studio' ? `${name} — ${dirty ? t('common.edited') : t('common.tracks')}` : APP_NAME;

  useEffect(() => {
    void window.gbr.window.setTitle(view === 'studio' ? `${title} · ${APP_NAME}` : APP_NAME);
  }, [title, view]);

  useEffect(() => {
    void window.gbr.window.getState().then((s) => setMaximized(s.maximized));
    return window.gbr.window.onState((s) => {
      setMaximized(s.maximized);
      useUi.getState().setFullScreen(s.fullScreen);
    });
  }, []);

  return (
    <header className={styles.titleBar} onDoubleClick={() => void window.gbr.window.toggleMaximize()}>
      <AppIcon className={styles.titleIcon} />
      <div className={styles.titleText} data-testid="window-title">{title}</div>
      {platform === 'win32' ? null : (
        <div className={styles.windowButtons} onDoubleClick={(e) => e.stopPropagation()}>
          <button className={styles.windowButton} aria-label="Minimize" onClick={() => void window.gbr.window.minimize()}>
            <Icon name="minimize" />
          </button>
          <button className={styles.windowButton} aria-label={maximized ? 'Restore' : 'Maximize'} onClick={() => void window.gbr.window.toggleMaximize()}>
            <Icon name={maximized ? 'restore' : 'maximize'} />
          </button>
          <button className={`${styles.windowButton} ${styles.windowButtonClose}`} aria-label="Close" onClick={() => void window.gbr.window.close()}>
            <Icon name="close" />
          </button>
        </div>
      )}
    </header>
  );
}
