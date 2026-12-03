import { type SoundFontMeta, parseSf2 } from '@gbr/engine';
import { create } from 'zustand';
import { audio } from './engine-client';

/** 'idle' until something needs the library, then 'loading', then 'ready' or 'missing'. */
export type LibraryState = 'idle' | 'loading' | 'ready' | 'missing';

interface SoundLibraryState {
  /** The General MIDI SoundFont that the sampled patches use. */
  gm: LibraryState;
  gmPresets: number;
}

export const useSoundLibrary = create<SoundLibraryState>(() => ({ gm: 'idle', gmPresets: 0 }));

let loading: Promise<void> | null = null;
let loaded: { meta: SoundFontMeta; data: Int16Array } | null = null;

/** The parsed General MIDI SoundFont in shared memory (for the export worker), once loaded. */
export function generalMidiData(): { meta: SoundFontMeta; data: Int16Array } | null {
  return loaded;
}

/**
 * Loads the bundled General MIDI SoundFont into shared memory and hands it to the
 * audio engine without copying. If it is not installed, sampled patches play their
 * synthesised fallbacks.
 */
export function loadGeneralMidi(): Promise<void> {
  loading ??= (async () => {
    useSoundLibrary.setState({ gm: 'loading' });
    try {
      const res = await fetch('/content/soundfonts/FluidR3_GM.sf2');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const plain = new Uint8Array(await res.arrayBuffer());
      const shared = new Uint8Array(new SharedArrayBuffer(plain.byteLength));
      shared.set(plain);
      const parsed = parseSf2(shared);
      loaded = { meta: parsed.meta, data: parsed.data };
      audio.post({ type: 'loadSoundFont', id: 'gm', meta: parsed.meta, data: parsed.data });
      useSoundLibrary.setState({ gm: 'ready', gmPresets: parsed.meta.presets.length });
    } catch (err) {
      void window.gbr.app.log('warn', `General MIDI SoundFont not loaded: ${String(err)}`);
      useSoundLibrary.setState({ gm: 'missing' });
    }
  })();
  return loading;
}

/** After an engine restart the SoundFont must be sent again. */
export function reloadGeneralMidi(): Promise<void> {
  loading = null;
  return loadGeneralMidi();
}
