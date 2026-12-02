/**
 * Event kinds in the engine's packed event lists ([tick, kind, d1, d2] per event).
 * Shared so the document model can build lists the engine plays directly.
 */
export const EV = { noteOn: 0, noteOff: 1, controlChange: 2, pitchBend: 3, aftertouch: 4 } as const;
export type EventKind = (typeof EV)[keyof typeof EV];
export const EVENT_FIELDS = 4;

/**
 * One contiguous piece of an audio region on the timeline (a loop pass, or the whole
 * region). The clip's first sample plays at `origin`; the engine maps every output
 * sample to a clip position from that, so seeking and cycling need no state.
 */
export interface AudioSegment {
  /** Clip id: the region's file, or a rendered variant of it. */
  clip: string;
  /** Timeline span in ticks, end exclusive. */
  start: number;
  end: number;
  /** Tick at which the clip's first sample plays (may be before `start` after a left trim). */
  origin: number;
  /** Linear gain. */
  gain: number;
  /** Plays the visible span backwards. */
  reverse: boolean;
  /** 5 ms fades at the edges, so cuts never click. Seamless loops turn them off between passes. */
  fadeIn: boolean;
  fadeOut: boolean;
}
