import { APP_NAME, type AppInfo, DISCLAIMER } from '@gbr/shared';
import { t } from '../i18n';
import { AppIcon } from './AppIcon';
import { Dialog } from './Dialog';
import styles from './Dialogs.module.css';

export function AboutDialog({ info, onClose }: { info: AppInfo | null; onClose: () => void }) {
  return (
    <Dialog
      title={t('cmd.help.about')}
      onClose={onClose}
      testId="dialog-about"
      footer={<button className={`${styles.button} ${styles.primary}`} data-autofocus onClick={onClose}>{t('common.ok')}</button>}
    >
      <div className={styles.content}>
        <div className={styles.about}>
          <AppIcon size={72} />
          <div className={styles.aboutName}>{APP_NAME}</div>
          <div className={styles.aboutMuted} data-testid="about-version">{t('about.version', { version: info?.version ?? '' })}</div>
          <div className={styles.aboutDisclaimer} data-testid="about-disclaimer">{DISCLAIMER}</div>
          <div className={styles.aboutMuted}>{t('about.licences')}</div>
          {info ? (
            <div className={styles.aboutMuted}>
              {t('about.runtime', { electron: info.electron, chrome: info.chrome, platform: info.platform, arch: info.arch })}
            </div>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
