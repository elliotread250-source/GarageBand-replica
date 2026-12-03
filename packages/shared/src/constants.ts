/** Engine and timeline constants shared by every package. */
export const SAMPLE_RATE = 44_100;
export const BLOCK_SIZE = 128;
/** Pulses (ticks) per quarter note. */
export const PPQ = 960;
/** A division is a sixteenth note. */
export const TICKS_PER_DIVISION = PPQ / 4;
export const MAX_TRACKS = 255;
export const TEMPO_MIN = 5;
export const TEMPO_MAX = 990;
export const DEFAULT_TEMPO = 120;
export const VOLUME_MIN_DB = -96;
export const VOLUME_MAX_DB = 6;
export const PAN_MIN = -64;
export const PAN_MAX = 63;

export const TIME_SIGNATURES = [
  [2, 2], [2, 4], [3, 4], [4, 4], [5, 4], [7, 4], [6, 8], [7, 8], [9, 8], [12, 8],
] as const;

export const TRACK_HEIGHTS = { small: 44, medium: 68, large: 110 } as const;
export type TrackHeight = keyof typeof TRACK_HEIGHTS;
