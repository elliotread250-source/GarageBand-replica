import type { Patch } from '@gbr/model';

import { applySmart } from './patches/smart';
import { DEFAULT_INSTRUMENT_PATCH_ID, findPatch } from './patches/library';
import { DEFAULT_GUITAR_PATCH_ID, DEFAULT_VOICE_PATCH_ID } from './patches/audio';

/** New software instrument tracks start with "Classic Electric Piano" (spec 6.1). */
export const DEFAULT_INSTRUMENT_PATCH: Patch = applySmart(findPatch(DEFAULT_INSTRUMENT_PATCH_ID)!).patch;

/** Imported audio files keep their sound: the dry "No Effects" patch. */
export const DEFAULT_AUDIO_PATCH: Patch = applySmart(findPatch('audio/voice/no-effects')!).patch;

/** New microphone tracks start with Natural Vocal, new guitar or bass tracks with Clean Combo (spec 6.1). */
export const DEFAULT_VOICE_PATCH: Patch = applySmart(findPatch(DEFAULT_VOICE_PATCH_ID)!).patch;
export const DEFAULT_GUITAR_PATCH: Patch = applySmart(findPatch(DEFAULT_GUITAR_PATCH_ID)!).patch;

export const DEFAULT_DRUMMER_PATCH: Patch = {
  patchId: 'drummer/pending',
  name: 'Drummer',
  category: 'Drummer',
  instrument: null,
  effects: [],
  smart: {},
};
