import { type ClipData, decodeWav } from '@gbr/engine';
import { create } from 'zustand';
import { audio } from './engine-client';
import { mediaRoot } from './media';

interface ClipState {
  /** Clip ids that could not be loaded (file missing or unreadable). */
  missing: Record<string, string>;
  /** Bumped whenever a clip loads, so waveforms redraw. */
  version: number;
}

export const useClips = create<ClipState>(() => ({ missing: {}, version: 0 }));

const loaded = new Map<string, ClipData>();
const loading = new Map<string, Promise<ClipData | null>>();

/** Copies decoded channels into shared memory, so the audio thread and the export worker read the same samples. */
export function sharedChannels(channels: readonly Float32Array[]): Float32Array[] {
  return channels.map((ch) => {
    const shared = new Float32Array(new SharedArrayBuffer(ch.length * 4));
    shared.set(ch);
    return shared;
  });
}

/** Hands a clip that is already in memory (a fresh recording, an import) to the engine. */
export function registerClip(clip: ClipData): void {
  loaded.set(clip.id, clip);
  audio.post({ type: 'loadClip', clip });
  useClips.setState((s) => {
    const missing = { ...s.missing };
    delete missing[clip.id];
    return { missing, version: s.version + 1 };
  });
}

export function clipData(id: string): ClipData | undefined {
  return loaded.get(id);
}

export function allClips(): ClipData[] {
  return [...loaded.values()];
}

/** Loads an audio file from the project's "Audio Files" folder (once). */
export function ensureClip(fileId: string): Promise<ClipData | null> {
  const have = loaded.get(fileId);
  if (have) return Promise.resolve(have);
  let pending = loading.get(fileId);
  if (!pending) {
    pending = (async () => {
      const root = mediaRoot();
      try {
        if (!root) throw new Error('The project has no media folder');
        const wav = decodeWav(await window.gbr.media.read(root, fileId.startsWith('Freeze/') ? fileId : `Audio Files/${fileId}`));
        const clip: ClipData = { id: fileId, sampleRate: wav.sampleRate, channels: sharedChannels(wav.channels) };
        registerClip(clip);
        return clip;
      } catch (err) {
        useClips.setState((s) => ({ missing: { ...s.missing, [fileId]: err instanceof Error ? err.message : String(err) } }));
        return null;
      } finally {
        loading.delete(fileId);
      }
    })();
    loading.set(fileId, pending);
  }
  return pending;
}

/** Forgets every clip (another project was opened). */
export function clearClips(): void {
  for (const id of loaded.keys()) audio.post({ type: 'unloadClip', id });
  loaded.clear();
  useClips.setState({ missing: {}, version: 0 });
}

/** Clears a file's missing mark so it can be loaded again (after relinking). */
export function forgetMissing(fileId: string): void {
  loaded.delete(fileId);
  useClips.setState((s) => {
    const missing = { ...s.missing };
    delete missing[fileId];
    return { missing };
  });
}
