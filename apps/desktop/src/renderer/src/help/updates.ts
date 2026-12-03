import { t } from '../i18n';
import { ask } from '../state/dialogs';
import { useUi } from '../state/ui';

/** Help > Check for Updates. */
export async function checkForUpdates(): Promise<void> {
  const result = await window.gbr.app.checkUpdates();
  if (result.status === 'available') {
    const choice = await ask(t('updates.availableTitle'), t('updates.available', { version: result.latest }), [
      { id: 'later', label: t('updates.later'), cancel: true },
      { id: 'download', label: t('updates.download'), primary: true },
    ]);
    if (choice === 'download') void window.gbr.app.openExternal('releases');
  } else if (result.status === 'current') {
    await ask(t('updates.title'), t('updates.current', { version: result.latest }), [{ id: 'ok', label: t('common.ok'), primary: true }]);
  } else if (result.status === 'none') {
    await ask(t('updates.title'), t('updates.none'), [{ id: 'ok', label: t('common.ok'), primary: true }]);
  } else {
    await ask(t('updates.title'), t('updates.failed', { detail: result.message }), [{ id: 'ok', label: t('common.ok'), primary: true }]);
  }
}

/** With "Check for updates automatically" on, a newer release shows a quiet notice once per launch. */
export function checkForUpdatesQuietly(): void {
  if (!useUi.getState().settings?.general.autoCheckUpdates) return;
  void window.gbr.app.checkUpdates().then((result) => {
    if (result.status !== 'available') return;
    useUi.getState().toast(t('updates.available', { version: result.latest }), 'info', [{ label: t('updates.download'), run: () => void window.gbr.app.openExternal('releases') }]);
  });
}
