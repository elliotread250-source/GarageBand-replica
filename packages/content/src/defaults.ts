import type { Patch } from '@gbr/model';

/**
 * Patches a new track starts with until the Library (Phase 3) and the full
 * instrument set (Phase 6) exist. The specification's default instrument
 * patch is "Classic Electric Piano", which needs the electric piano engine;
 * until then new instrument tracks use this warm analog keys sound.
 */
export const DEFAULT_INSTRUMENT_PATCH: Patch = {
  patchId: 'synth/classics/soft-analog-keys',
  name: 'Soft Analog Keys',
  category: 'Synthesizer',
  instrument: {
    typeId: 'analog',
    state: {
      osc1Wave: 0, osc1Level: 0.7, osc2Wave: 1, osc2Level: 0.55, osc2Fine: 9, osc2Pw: 0.42, subLevel: 0.25,
      filter1Type: 2, filter1Cutoff: 1900, filter1Res: 0.18, filter1Env: 0.32, filter1Key: 0.35,
      fenvAttack: 0.004, fenvDecay: 0.45, fenvSustain: 0.25, fenvRelease: 0.35,
      ampAttack: 0.004, ampDecay: 0.6, ampSustain: 0.75, ampRelease: 0.28,
      velAmp: 0.65, velFilter: 0.35, chorusMix: 0.3, drift: 0.15, polyphony: 16, level: -7,
    },
  },
  effects: [],
  smart: {},
};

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
