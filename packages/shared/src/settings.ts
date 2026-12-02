import { z } from 'zod';

export const SETTINGS_SCHEMA_VERSION = 1;

const songNote = z.object({ tick: z.number().int().min(0), length: z.number().int().min(1), pitch: z.number().int().min(0).max(127), velocity: z.number().int().min(1).max(127) });
/** A play-along lesson made from the user's own MIDI file or project track. */
export const mySongSchema = z.object({
  id: z.string().min(1).max(80),
  title: z.string().max(200),
  created: z.string().max(40),
  instrument: z.enum(['piano', 'guitar']),
  tempo: z.number().min(20).max(300),
  numerator: z.number().int().min(1).max(16),
  denominator: z.number().int().min(1).max(16),
  keyRoot: z.number().int().min(0).max(11),
  keyMode: z.enum(['major', 'minor']),
  patchId: z.string().max(200),
  teacher: z.array(songNote).max(20000),
  band: z.array(z.object({ name: z.string().max(200), patchId: z.string().max(200), drums: z.boolean(), notes: z.array(songNote).max(20000) })).max(16),
});
export type MySong = z.infer<typeof mySongSchema>;

export const settingsSchema = z.object({
  schemaVersion: z.number().int(),
  general: z.object({
    cycleRecordingMode: z.enum(['takes', 'merge']),
    showQuickHelpOnLaunch: z.boolean(),
    language: z.literal('en'),
    density: z.enum(['comfortable', 'compact']),
    autoCheckUpdates: z.boolean(),
    firstRunTourDone: z.boolean(),
  }),
  audio: z.object({
    outputDeviceId: z.string(),
    inputDeviceId: z.string(),
    latencyMode: z.enum(['lowest', 'balanced', 'safe']),
    keyboardSensitivity: z.number().min(0).max(1),
    enableThirdPartyPlugins: z.boolean(),
    /** Stored round-trip offsets in milliseconds, keyed by "<inputId>|<outputId>". */
    calibration: z.record(z.string(), z.number()),
  }),
  metronome: z.object({
    sound: z.enum(['classic', 'woodblock', 'cowbell', 'beep']),
    accentBar: z.boolean(),
    volume: z.number().min(0).max(1),
    whileRecording: z.boolean(),
    whilePlaying: z.boolean(),
    countInBars: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  }),
  loops: z.object({
    filterRelevant: z.boolean(),
    showOriginalTempoKey: z.boolean(),
    libraryLocation: z.string(),
    favorites: z.array(z.string()),
    /** Sound packs the user removed from the Loop Browser (spec 15: install and remove packs). */
    removedPacks: z.array(z.string()).default([]),
  }),
  /** Learn to Play (spec 19): practice history, the user's own song lessons and lesson setup. */
  lessons: z
    .object({
      history: z.record(z.string().max(120), z.array(z.object({ date: z.string().max(40), percent: z.number().min(0).max(100), speed: z.number().min(0.25).max(1) })).max(200)),
      mySongs: z.array(z.lazy(() => mySongSchema)).max(30),
      leftHanded: z.boolean(),
      narration: z.boolean(),
      input: z.enum(['midi', 'audio']),
      playerView: z.boolean(),
    })
    .default({ history: {}, mySongs: [], leftHanded: false, narration: false, input: 'midi', playerView: false }),
  myInfo: z.object({
    composer: z.string(),
    artist: z.string(),
    album: z.string(),
  }),
  advanced: z.object({
    autoNormalize: z.boolean(),
    recordingBitDepth: z.union([z.literal(16), z.literal(24)]),
    movieThumbnails: z.enum(['low', 'high']),
    autosaveSeconds: z.number().int().min(15).max(3600),
    openLastProjectAtLaunch: z.boolean(),
  }),
  /** User remapped shortcuts: command id -> key chord string (see renderer shortcuts.ts). */
  shortcuts: z.record(z.string(), z.string()),
  recentProjects: z.array(
    z.object({ path: z.string(), name: z.string(), modified: z.string(), tempo: z.number(), key: z.string() }),
  ),
  window: z.object({
    width: z.number().int(),
    height: z.number().int(),
    x: z.number().int().nullable(),
    y: z.number().int().nullable(),
    maximized: z.boolean(),
  }),
});

export type Settings = z.infer<typeof settingsSchema>;

export const defaultSettings: Settings = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  general: {
    cycleRecordingMode: 'takes',
    showQuickHelpOnLaunch: false,
    language: 'en',
    density: 'comfortable',
    autoCheckUpdates: true,
    firstRunTourDone: false,
  },
  audio: {
    outputDeviceId: 'default',
    inputDeviceId: 'default',
    latencyMode: 'lowest',
    keyboardSensitivity: 0.5,
    enableThirdPartyPlugins: false,
    calibration: {},
  },
  metronome: {
    sound: 'classic',
    accentBar: true,
    volume: 0.7,
    whileRecording: true,
    whilePlaying: true,
    countInBars: 1,
  },
  loops: { filterRelevant: false, showOriginalTempoKey: true, libraryLocation: '', favorites: [], removedPacks: [] },
  lessons: { history: {}, mySongs: [], leftHanded: false, narration: false, input: 'midi', playerView: false },
  myInfo: { composer: '', artist: '', album: '' },
  advanced: {
    autoNormalize: true,
    recordingBitDepth: 24,
    movieThumbnails: 'low',
    autosaveSeconds: 60,
    openLastProjectAtLaunch: false,
  },
  shortcuts: {},
  recentProjects: [],
  window: { width: 1440, height: 900, x: null, y: null, maximized: false },
};

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Recursively overlays `patch` onto `base` (arrays and scalars replace). */
export function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlain(base) || !isPlain(patch)) return (patch === undefined ? base : patch) as T;
  const out: Plain = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    out[k] = k in base ? deepMerge((base as Plain)[k], v) : v;
  }
  return out as T;
}

/**
 * Turns whatever was on disk into valid settings. Unknown or damaged sections
 * fall back to defaults one section at a time so a single bad value never
 * wipes the user's whole configuration.
 */
export function parseSettings(raw: unknown): Settings {
  if (!isPlain(raw)) return structuredClone(defaultSettings);
  const merged = deepMerge(defaultSettings, raw);
  const whole = settingsSchema.safeParse(merged);
  if (whole.success) return { ...whole.data, schemaVersion: SETTINGS_SCHEMA_VERSION };
  const out = structuredClone(defaultSettings) as unknown as Plain;
  for (const key of Object.keys(settingsSchema.shape) as (keyof Settings)[]) {
    const section = settingsSchema.shape[key].safeParse((merged as Plain)[key]);
    if (section.success) out[key] = section.data;
  }
  out.schemaVersion = SETTINGS_SCHEMA_VERSION;
  return out as unknown as Settings;
}

/** A partial update: any subset of sections, each a subset of its fields. */
export type SettingsPatch = { [K in keyof Settings]?: Settings[K] extends Plain ? Partial<Settings[K]> : Settings[K] };

export function applySettingsPatch(current: Settings, patch: unknown): Settings {
  return parseSettings(deepMerge(current, patch));
}
