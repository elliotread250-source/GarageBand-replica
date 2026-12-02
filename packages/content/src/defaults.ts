import type { Patch } from '@gbr/model';

import { applySmart } from './patches/smart';
import { DEFAULT_INSTRUMENT_PATCH_ID, findPatch } from './patches/library';

/** New software instrument tracks start with "Classic Electric Piano" (spec 6.1). */
export const DEFAULT_INSTRUMENT_PATCH: Patch = applySmart(findPatch(DEFAULT_INSTRUMENT_PATCH_ID)!).patch;

/** Audio tracks start with a clean chain; voice and amp patches arrive with the effects in Phase 5. */
export const DEFAULT_AUDIO_PATCH: Patch = {
  patchId: 'audio/no-effects',
  name: 'No Effects',
  category: 'Voice',
  instrument: null,
  effects: [],
  smart: {},
};

export const DEFAULT_DRUMMER_PATCH: Patch = {
  patchId: 'drummer/pending',
  name: 'Drummer',
  category: 'Drummer',
  instrument: null,
  effects: [],
  smart: {},
};
