import { clone } from './clone';
import { DEFAULT_TEMPO, type KeySignature, PPQ, type TimeSignature, ticksPerBar } from '@gbr/shared';
import { newId } from './ids';
import { type AudioRegion, type DrummerRegion, type MidiRegion, type Patch, type Project, SCHEMA_VERSION, type Track, type TrackType } from './schema';

export const EMPTY_PATCH: Patch = { patchId: '', name: '', category: '', instrument: null, effects: [], smart: {} };

/** Default track names per type (GarageBand numbers duplicates as "Name 2", "Name 3"…). */
const DEFAULT_NAMES: Record<TrackType, string> = { instrument: 'Software Instrument', audio: 'Audio', drummer: 'Drummer' };
const DEFAULT_ICONS: Record<TrackType, string> = { instrument: 'keyboard', audio: 'microphone', drummer: 'drum-kit' };

export interface NewProjectOptions {
  name?: string;
  tempo?: number;
  key?: KeySignature;
  timeSignature?: TimeSignature;
  appVersion?: string;
  now?: Date;
}

export function createProject(options: NewProjectOptions = {}): Project {
  const now = (options.now ?? new Date()).toISOString();
  const ts = options.timeSignature ?? { numerator: 4, denominator: 4 };
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: { name: options.name ?? 'Untitled', created: now, modified: now, appVersion: options.appVersion ?? '0.0.0', composer: '', artist: '', album: '' },
    tempo: [{ tick: 0, bpm: options.tempo ?? DEFAULT_TEMPO, ramp: false }],
    key: options.key ?? { root: 0, mode: 'major' },
    timeSignature: { numerator: ts.numerator, denominator: ts.denominator as 2 | 4 | 8 | 16 },
    tracks: [],
    master: {
      volumeDb: 0,
      pan: 0,
      patch: { ...EMPTY_PATCH, patchId: 'master/factory-default', name: 'Factory Default', category: 'Master' },
      echo: { typeId: 'echo', state: { sync: 1, division: 8, feedback: 0.35, color: -0.3 } },
      reverb: { typeId: 'reverb', state: { size: 0.55, decay: 1.8, preDelay: 12, damping: 0.45 } },
      automation: [],
    },
    globals: {
      showMaster: false,
      showArrangement: false,
      showTempo: false,
      showTransposition: false,
      showMovie: false,
      arrangement: [],
      transposition: [],
      movie: null,
    },
    cycle: { on: false, start: 0, end: ticksPerBar(ts) * 4 },
    ui: {
      zoom: 24,
      trackHeight: 'medium',
      scrollX: 0,
      scrollY: 0,
      selectedTrackId: null,
      snap: true,
      grid: 'auto',
      alignmentGuides: true,
      header: { recordEnable: false, monitoring: false, lock: false, groove: false },
    },
    notePad: '',
  };
}

/** Next free "Name N" among existing track names. */
export function uniqueTrackName(project: Project, base: string): string {
  const names = new Set(project.tracks.map((t) => t.name));
  if (!names.has(base)) return base;
  for (let n = 2; ; n++) if (!names.has(`${base} ${n}`)) return `${base} ${n}`;
}

export function createTrack(project: Project, type: TrackType, patch: Patch = EMPTY_PATCH, name?: string): Track {
  return {
    id: newId('t'),
    type,
    name: uniqueTrackName(project, name ?? (patch.name || DEFAULT_NAMES[type])),
    icon: DEFAULT_ICONS[type],
    color: null,
    patch: clone(patch),
    volumeDb: 0,
    pan: 0,
    mute: false,
    solo: false,
    armed: false,
    monitor: false,
    locked: false,
    echoSend: 0,
    reverbSend: type === 'drummer' ? 0.1 : 0.15,
    input: '1',
    automationOn: true,
    automation: [],
    regions: [],
  };
}

export function createMidiRegion(start: number, length: number, name = ''): MidiRegion {
  return {
    id: newId('r'),
    kind: 'midi',
    name,
    start: Math.max(0, Math.round(start)),
    length: Math.max(1, Math.round(length)),
    offset: 0,
    loopLength: 0,
    mute: false,
    notes: [],
    controllers: [],
    transpose: 0,
    velocityOffset: 0,
    quantize: { grid: 'off', strength: 100 },
  };
}

/** A drummer region: the drummer plays it from `settings` (see the content package) and `seed`. */
export function createDrummerRegion(start: number, length: number, settings: Record<string, number | string | boolean>, seed: number, name = 'Drummer'): DrummerRegion {
  return {
    id: newId('r'),
    kind: 'drummer',
    name,
    start: Math.max(0, Math.round(start)),
    length: Math.max(1, Math.round(length)),
    offset: 0,
    loopLength: 0,
    mute: false,
    settings: { ...settings },
    seed: Math.round(seed) | 0,
  };
}

/** An audio region playing `fileId` from its first sample. Imported files are orange until they follow tempo. */
export function createAudioRegion(start: number, length: number, fileId: string, options: { name?: string; imported?: boolean; sourceTempo?: number } = {}): AudioRegion {
  return {
    id: newId('r'),
    kind: 'audio',
    name: options.name ?? fileId.replace(/\.[^.]+$/, ''),
    start: Math.max(0, Math.round(start)),
    length: Math.max(1, Math.round(length)),
    offset: 0,
    loopLength: 0,
    mute: false,
    fileId,
    gainDb: 0,
    transpose: 0,
    followTempo: false,
    reverse: false,
    imported: options.imported ?? false,
    sourceTempo: options.sourceTempo ?? 120,
  };
}

/** One bar at the project's time signature. */
export function barTicks(project: Project): number {
  return ticksPerBar(project.timeSignature);
}

export { PPQ };

export type RecordingSettings = NonNullable<Track['recording']>;
export const DEFAULT_RECORDING: RecordingSettings = { levelDb: 0, alc: false, gate: false, gateDb: -60, feedbackProtection: true };

/** A track's recording settings, with defaults filled in. */
export function recordingSettings(track: Track): RecordingSettings {
  return track.recording ?? DEFAULT_RECORDING;
}

/** "1" -> [0, -1], "1+2" -> [0, 1]: interface channels for an input selection. */
export function inputChannels(input: string): [number, number] {
  const m = /^(\d+)(?:\+(\d+))?$/.exec(input.trim());
  if (!m) return [0, -1];
  const a = Math.max(0, Number(m[1]) - 1);
  return [a, m[2] ? Math.max(0, Number(m[2]) - 1) : -1];
}
