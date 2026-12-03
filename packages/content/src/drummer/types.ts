/** Drummer (spec section 14): virtual session drummers that play a region from a handful of settings. */

export const DRUMMER_GENRES = ['Rock', 'Alternative', 'Songwriter', 'R&B', 'Electronic', 'Hip Hop', 'Percussion'] as const;
export type DrummerGenre = (typeof DRUMMER_GENRES)[number];

/** Which sound a drummer plays and how its pattern slots map to drums. */
export type DrummerKit = 'acoustic' | 'machine' | 'percussion';
export type CymbalPiece = 'auto' | 'hat' | 'ride';
export type PercPiece = 'tambourine' | 'shaker' | 'clap' | 'cowbell' | 'conga';
export type TempoFeel = 'half' | 'normal' | 'double';
export type FillStyle = 'toms' | 'snare' | 'machine' | 'hands';

/**
 * A drummer's playing style. Patterns are one bar of 4/4 in sixteenths, simplest first; characters:
 * `X` accent, `x` normal, `o` soft, `g` ghost note, `O` open hi-hat (or a second voice), `-` rest.
 */
export interface DrummerStyle {
  kit: DrummerKit;
  kick: readonly string[];
  snare: readonly string[];
  hat: readonly string[];
  perc: readonly string[];
  /** Built-in swing (0..1) added to the region's own. */
  swing: number;
  /** How readily the drummer adds ghost notes (0..1). */
  ghost: number;
  /** Timing looseness in ticks (0 for machines). */
  humanize: number;
  fill: FillStyle;
  hatPiece: 'hat' | 'ride';
  percPiece: PercPiece;
  /** Hi-hat rolls (trap). */
  rolls?: boolean;
  /** Plays a side stick instead of the snare when soft. */
  sidestick?: boolean;
  /** Pitches per slot for percussionists (kick, snare, hat, open hat, perc). */
  notes?: Partial<Record<'kick' | 'snare' | 'hat' | 'open' | 'perc' | 'perc2', number>>;
}

/** Everything a drummer region stores (region.settings), all optional with defaults. */
export interface DrummerSettings {
  drummer: string;
  preset: string;
  /** XY pad: simple to complex, soft to loud (0..1). */
  complexity: number;
  loudness: number;
  /** Section switches and their pattern sliders (0..7). */
  kickSnare: boolean;
  kickPattern: number;
  cymbals: boolean;
  cymbalPattern: number;
  cymbalPiece: CymbalPiece;
  perc: boolean;
  percPattern: number;
  percPiece: PercPiece | 'auto';
  toms: boolean;
  /** Fill amount and swing (0..1), swing on eighths or sixteenths. */
  fill: number;
  swing: number;
  swingGrid: '8' | '16';
  /** Details: pull (-1) to push (1), ghost notes and hi-hat openness (0..1). */
  feel: number;
  ghost: number;
  hatOpen: number;
  tempoFeel: TempoFeel;
  /** Track whose rhythm the kick and snare follow ('' = none). */
  follow: string;
}

export interface DrummerPreset {
  name: string;
  settings: Partial<DrummerSettings>;
}

export interface DrummerDef {
  id: string;
  name: string;
  genre: DrummerGenre;
  /** One line about the drummer's playing. */
  description: string;
  /** Drum kit (or percussion) patch the drummer plays. */
  kitPatchId: string;
  style: DrummerStyle;
  presets: DrummerPreset[];
}

export interface DrummerNote {
  tick: number;
  length: number;
  pitch: number;
  velocity: number;
}
