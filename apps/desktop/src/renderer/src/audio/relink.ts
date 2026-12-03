import { encodeWav } from '@gbr/engine';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import { ensureClip, forgetMissing, useClips } from './clips';
import { decodeAudioFile } from './import';
import { ensureMediaRoot } from './media';

/**
 * Missing media: one toast per batch of missing files, with Locate… to point at each
 * file. The chosen file is copied into the project's Audio Files under the name the
 * project expects (converted to WAV when needed), so regions play again unchanged.
 */
export async function relinkMissing(): Promise<void> {
  const missing = Object.keys(useClips.getState().missing);
  for (const fileId of missing) {
    const [path] = await window.gbr.media.chooseImport('audio');
    if (!path) return;
    try {
      const bytes = await window.gbr.media.readExternal(path);
      const decoded = await decodeAudioFile(bytes, path);
      const root = await ensureMediaRoot();
      const isWav = /\.(wav|wave)$/i.test(path);
      await window.gbr.media.write(root, `Audio Files/${fileId}`, isWav ? bytes : encodeWav(decoded.channels, decoded.sampleRate, { bitDepth: 24 }));
      forgetMissing(fileId);
      await ensureClip(fileId);
    } catch (err) {
      useUi.getState().toast(t('import.failed', { file: fileId, detail: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }
}

let shownFor = '';
/** Watches for missing files and offers to locate them. */
export function startMissingMediaWatch(): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  useClips.subscribe((s, prev) => {
    if (s.missing === prev.missing) return;
    const names = Object.keys(s.missing).sort().join('|');
    if (!names || names === shownFor) return;
    if (timer) clearTimeout(timer);
    // Wait for the whole project to finish loading, then say it once.
    timer = setTimeout(() => {
      const list = Object.keys(useClips.getState().missing);
      if (list.length === 0) return;
      shownFor = list.sort().join('|');
      useUi.getState().toast(t('relink.missing', { count: list.length, first: list[0]! }), 'warning', [{ label: t('relink.locate'), run: () => void relinkMissing() }]);
    }, 400);
  });
}
