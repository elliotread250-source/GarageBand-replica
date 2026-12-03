export const NOTE_NAMES_SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const;
export const NOTE_NAMES_FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'] as const;

export type KeyMode = 'major' | 'minor';
export interface KeySignature {
  /** Pitch class 0-11, C = 0. */
  root: number;
  mode: KeyMode;
}

/** Keys conventionally spelled with flats (by root pitch class, per mode). */
const FLAT_MAJOR = new Set([5, 10, 3, 8, 1, 6]);
const FLAT_MINOR = new Set([2, 7, 0, 5, 10, 3]);

export function keyUsesFlats(key: KeySignature): boolean {
  return key.mode === 'major' ? FLAT_MAJOR.has(key.root) : FLAT_MINOR.has(key.root);
}

export function pitchClassName(pc: number, flats = false): string {
  const i = ((pc % 12) + 12) % 12;
  return (flats ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP)[i]!;
}

/** "Cmaj", "Amin", "E♭maj" as shown in the LCD. */
export function keyLabel(key: KeySignature): string {
  return `${pitchClassName(key.root, keyUsesFlats(key))}${key.mode === 'major' ? 'maj' : 'min'}`;
}

/** MIDI note name with middle C (60) = C3, the convention this app's keyboard range C-2..C8 uses. */
export function midiNoteName(note: number, flats = false): string {
  return `${pitchClassName(note, flats)}${Math.floor(note / 12) - 2}`;
}

export function midiToHz(note: number, a4 = 440): number {
  return a4 * Math.pow(2, (note - 69) / 12);
}

export function hzToMidi(hz: number, a4 = 440): number {
  return 69 + 12 * Math.log2(hz / a4);
}

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10];

export function scalePitchClasses(key: KeySignature): number[] {
  return (key.mode === 'major' ? MAJOR_SCALE : MINOR_SCALE).map((s) => (s + key.root) % 12);
}

export function isBlackKey(note: number): boolean {
  const pc = ((note % 12) + 12) % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

export function dbToGain(db: number): number {
  return db <= -96 ? 0 : Math.pow(10, db / 20);
}

export function gainToDb(gain: number): number {
  return gain <= 0.000015849 ? -96 : 20 * Math.log10(gain);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
