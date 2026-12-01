/**
 * Event kinds in the engine's packed event lists ([tick, kind, d1, d2] per event).
 * Shared so the document model can build lists the engine plays directly.
 */
export const EV = { noteOn: 0, noteOff: 1, controlChange: 2, pitchBend: 3, aftertouch: 4 } as const;
export type EventKind = (typeof EV)[keyof typeof EV];
export const EVENT_FIELDS = 4;
