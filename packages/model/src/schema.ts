import { z } from 'zod';

/**
 * The project document (.gbrp manifest). Everything here is plain JSON so it
 * can be saved, diffed and undone. Types are inferred from these schemas so
 * the file format and the in-memory model can never drift apart.
 */
export const SCHEMA_VERSION = 1;

const id = z.string().min(1).max(64);
const tick = z.number().int().min(0);
const finite = z.number().refine(Number.isFinite, 'must be a finite number');
const params = z.record(z.string(), finite);

export const processorSchema = z.object({
  typeId: z.string().min(1).max(64),
  state: params,
  bypass: z.boolean().optional(),
});

export const patchSchema = z.object({
  /** Library patch id this track was loaded from ("" for none). */
  patchId: z.string().max(200),
  name: z.string().max(200),
  /** Library category used for the track icon and the Library header. */
  category: z.string().max(100),
  instrument: processorSchema.nullable(),
  effects: z.array(processorSchema).max(16),
  /** Smart Controls screen values keyed by control id. */
  smart: params,
  /** Synthesised stand-in used when the instrument's sample library is not installed. */
  fallback: processorSchema.nullable().optional(),
  /** Arpeggiator in front of the instrument (typeId 'arpeggiator'; its "on" parameter switches it). */
  arp: processorSchema.nullable().optional(),
  /** A second instrument layered with the first (same notes), e.g. a pad under a piano. */
  layer: processorSchema.nullable().optional(),
});

export const noteSchema = z.object({
  id,
  /** Relative to the region's content start (see region.offset). */
  tick,
  length: z.number().int().min(1),
  pitch: z.number().int().min(0).max(127),
  velocity: z.number().int().min(1).max(127),
});

/** controller 0-127 = CC number, -1 = pitch bend (value 0..16383), -2 = channel pressure (0..127). */
export const controllerEventSchema = z.object({
  tick,
  controller: z.number().int().min(-2).max(127),
  value: z.number().int().min(0).max(16383),
});

export const QUANTIZE_VALUES = [
  'off', '1/1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/64', '1/4T', '1/8T', '1/16T',
  '1/8 swing light', '1/8 swing medium', '1/8 swing heavy', '1/16 swing light', '1/16 swing medium', '1/16 swing heavy',
] as const;
export const quantizeSchema = z.object({ grid: z.enum(QUANTIZE_VALUES), strength: z.number().min(0).max(100) });

const regionBase = {
  id,
  name: z.string().max(200),
  /** Absolute start on the timeline. */
  start: tick,
  /** Length of one pass of the content. */
  length: z.number().int().min(1),
  /** Content ticks hidden before the region's left edge (left-edge trim). */
  offset: tick,
  /** Total looped length; 0 = not looped. When set it is greater than `length`. */
  loopLength: tick,
  mute: z.boolean(),
};

export const takeSchema = z.object({ notes: z.array(noteSchema), controllers: z.array(controllerEventSchema) });

export const midiRegionSchema = z.object({
  ...regionBase,
  kind: z.literal('midi'),
  notes: z.array(noteSchema),
  controllers: z.array(controllerEventSchema),
  /** Cycle-recording takes. `notes`/`controllers` always mirror the active take. */
  takes: z.array(takeSchema).optional(),
  activeTake: z.number().int().min(0).optional(),
  transpose: z.number().int().min(-36).max(36),
  velocityOffset: z.number().int().min(-127).max(127),
  quantize: quantizeSchema,
});

export const audioRegionSchema = z.object({
  ...regionBase,
  kind: z.literal('audio'),
  fileId: z.string().max(200),
  gainDb: z.number().min(-30).max(30),
  transpose: z.number().int().min(-12).max(12),
  followTempo: z.boolean(),
  reverse: z.boolean(),
  /** Imported files that do not follow tempo are drawn orange. */
  imported: z.boolean(),
  /** Tempo of the source material, for follow-tempo stretching. */
  sourceTempo: z.number().positive(),
  /** Cycle-recording takes (take folder). `fileId` always mirrors the active take. */
  takes: z.array(z.object({ fileId: z.string().max(200) })).optional(),
  activeTake: z.number().int().min(0).optional(),
  /** Flex markers: the moment `src` (seconds into the file) moved to content tick `dst`. */
  flex: z.array(z.object({ src: z.number().min(0), dst: z.number().min(0) })).optional(),
  /** Audio Time Quantize (moves transients to the grid). Missing means off. */
  quantize: quantizeSchema.optional(),
});

export const drummerRegionSchema = z.object({
  ...regionBase,
  kind: z.literal('drummer'),
  settings: z.record(z.string(), z.union([finite, z.string(), z.boolean()])),
  seed: z.number().int(),
});

export const regionSchema = z.discriminatedUnion('kind', [midiRegionSchema, audioRegionSchema, drummerRegionSchema]);

export const automationPointSchema = z.object({
  tick,
  value: finite,
  /** -1..1 bend of the segment that starts at this point (0 = straight). */
  curve: z.number().min(-1).max(1),
});

export const automationLaneSchema = z.object({
  /** "volume", "pan", "echo", "reverb", "smart:<id>", "fx:<slot>:<param>". */
  param: z.string().max(200),
  points: z.array(automationPointSchema),
});

export const TRACK_TYPES = ['instrument', 'audio', 'drummer'] as const;
export type TrackType = (typeof TRACK_TYPES)[number];

export const trackSchema = z.object({
  id,
  type: z.enum(TRACK_TYPES),
  name: z.string().max(200),
  icon: z.string().max(100),
  /** Palette index overriding the type colour's hue, or null. */
  color: z.number().int().min(0).max(23).nullable(),
  patch: patchSchema,
  volumeDb: z.number().min(-96).max(6),
  pan: z.number().int().min(-64).max(63),
  mute: z.boolean(),
  solo: z.boolean(),
  armed: z.boolean(),
  monitor: z.boolean(),
  locked: z.boolean(),
  echoSend: z.number().min(0).max(1),
  reverbSend: z.number().min(0).max(1),
  /** Audio input channel selection, e.g. "1", "2", "1+2". */
  input: z.string().max(20),
  /** Audio Editor > Track: Pitch Correction (0 = off) and Limit to Key. */
  pitchCorrection: z.object({ amount: z.number().min(0).max(100), limitToKey: z.boolean() }).optional(),
  /** Audio Editor > Track: Enable Flex. */
  flex: z.boolean().optional(),
  /** Freeze: the track's render in the project's Freeze folder, and a key of what it was rendered from. */
  freeze: z.object({ fileId: z.string().max(200), key: z.string().max(64) }).optional(),
  /** Groove Track (spec 6.3): this track sets the groove, or follows the groove track's timing. */
  grooveMaster: z.boolean().optional(),
  grooveFollow: z.boolean().optional(),
  /** Drummer tracks: who plays (a drummer id from the content package). */
  drummer: z.string().max(100).optional(),
  /** Smart Controls > Recording Settings (audio tracks). Missing means the defaults. */
  recording: z
    .object({
      levelDb: z.number().min(-96).max(12),
      alc: z.boolean(),
      gate: z.boolean(),
      gateDb: z.number().min(-100).max(0),
      feedbackProtection: z.boolean(),
    })
    .optional(),
  automationOn: z.boolean(),
  automation: z.array(automationLaneSchema),
  regions: z.array(regionSchema),
});

export const markerSchema = z.object({ id, name: z.string().max(100), start: tick, length: z.number().int().min(1), color: z.number().int().min(0).max(23) });
export const tempoPointSchema = z.object({ tick, bpm: z.number().min(5).max(990), ramp: z.boolean() });
export const transpositionPointSchema = z.object({ tick, semitones: z.number().int().min(-12).max(12) });

export const projectSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  meta: z.object({
    name: z.string().max(300),
    created: z.string(),
    modified: z.string(),
    appVersion: z.string(),
    composer: z.string().max(300),
    artist: z.string().max(300),
    album: z.string().max(300),
  }),
  /** At least one point at tick 0. The LCD tempo is the tempo at the playhead. */
  tempo: z.array(tempoPointSchema).min(1),
  key: z.object({ root: z.number().int().min(0).max(11), mode: z.enum(['major', 'minor']) }),
  timeSignature: z.object({ numerator: z.number().int().min(1).max(32), denominator: z.union([z.literal(2), z.literal(4), z.literal(8), z.literal(16)]) }),
  tracks: z.array(trackSchema).max(255),
  master: z.object({
    volumeDb: z.number().min(-96).max(6),
    pan: z.number().int().min(-64).max(63),
    patch: patchSchema,
    echo: processorSchema,
    reverb: processorSchema,
    automation: z.array(automationLaneSchema),
  }),
  globals: z.object({
    showMaster: z.boolean(),
    showArrangement: z.boolean(),
    showTempo: z.boolean(),
    showTransposition: z.boolean(),
    showMovie: z.boolean(),
    arrangement: z.array(markerSchema),
    transposition: z.array(transpositionPointSchema),
    movie: z.object({ fileId: z.string(), offset: z.number().int() }).nullable(),
  }),
  cycle: z.object({ on: z.boolean(), start: tick, end: tick }),
  ui: z.object({
    /** Horizontal zoom in pixels per quarter note. */
    zoom: z.number().min(1).max(800),
    trackHeight: z.enum(['small', 'medium', 'large']),
    scrollX: z.number().min(0),
    scrollY: z.number().min(0),
    selectedTrackId: z.string().nullable(),
    snap: z.boolean(),
    grid: z.string().max(20),
    alignmentGuides: z.boolean(),
    header: z.object({ recordEnable: z.boolean(), monitoring: z.boolean(), lock: z.boolean(), groove: z.boolean() }),
  }),
  notePad: z.string().max(1_000_000),
});

export type Processor = z.infer<typeof processorSchema>;
export type Patch = z.infer<typeof patchSchema>;
export type Note = z.infer<typeof noteSchema>;
export type Take = z.infer<typeof takeSchema>;
export type ControllerEvent = z.infer<typeof controllerEventSchema>;
export type Quantize = z.infer<typeof quantizeSchema>;
export type QuantizeValue = (typeof QUANTIZE_VALUES)[number];
export type MidiRegion = z.infer<typeof midiRegionSchema>;
export type AudioRegion = z.infer<typeof audioRegionSchema>;
export type DrummerRegion = z.infer<typeof drummerRegionSchema>;
export type Region = z.infer<typeof regionSchema>;
export type AutomationPoint = z.infer<typeof automationPointSchema>;
export type AutomationLane = z.infer<typeof automationLaneSchema>;
export type Track = z.infer<typeof trackSchema>;
export type Marker = z.infer<typeof markerSchema>;
export type TempoPoint = z.infer<typeof tempoPointSchema>;
export type TranspositionPoint = z.infer<typeof transpositionPointSchema>;
export type Project = z.infer<typeof projectSchema>;
