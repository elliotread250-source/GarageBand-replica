import { create } from 'zustand';
import { audio } from './engine-client';
import { liveNoteOff, liveNoteOn } from './live-notes';

/** Physical key -> semitone offset from the window's base C (spec 8.4). */
export const WHITE_KEYS: readonly [string, string, number][] = [
  ['KeyA', 'A', 0], ['KeyS', 'S', 2], ['KeyD', 'D', 4], ['KeyF', 'F', 5], ['KeyG', 'G', 7], ['KeyH', 'H', 9],
  ['KeyJ', 'J', 11], ['KeyK', 'K', 12], ['KeyL', 'L', 14], ['Semicolon', ';', 16], ['Quote', "'", 17],
];
export const BLACK_KEYS: readonly [string, string, number][] = [
  ['KeyW', 'W', 1], ['KeyE', 'E', 3], ['KeyT', 'T', 6], ['KeyY', 'Y', 8], ['KeyU', 'U', 10], ['KeyO', 'O', 13], ['KeyP', 'P', 15],
];
const NOTE_OFFSETS = new Map<string, number>([...WHITE_KEYS, ...BLACK_KEYS].map(([code, , offset]) => [code, offset]));
/** Digits 3-8 set modulation: off, 25, 50, 75, 100, 127. */
export const MOD_LEVELS: Readonly<Record<string, number>> = { Digit3: 0, Digit4: 25, Digit5: 50, Digit6: 75, Digit7: 100, Digit8: 127 };

export const MIN_BASE = 0; // C-2
export const MAX_BASE = 120; // C8
export const DEFAULT_BASE = 60; // C3 (middle C)
export const DEFAULT_VELOCITY = 98;
const VELOCITY_STEP = 5;

interface MusicalTypingState {
  open: boolean;
  /** True while this window owns single-letter keys. */
  focused: boolean;
  view: 'typing' | 'piano';
  base: number;
  velocity: number;
  bend: -1 | 0 | 1;
  modulation: number;
  sustain: boolean;
  /** Computer keys currently held, for drawing pressed key caps. */
  pressed: readonly string[];
}

export const useMusicalTyping = create<MusicalTypingState>(() => ({
  open: false,
  focused: false,
  view: 'typing',
  base: DEFAULT_BASE,
  velocity: DEFAULT_VELOCITY,
  bend: 0,
  modulation: 0,
  sustain: false,
  pressed: [],
}));

/** The note each held key started, so changing octave mid-hold still releases the right note. */
const sounding = new Map<string, number>();

function setPressed(code: string, down: boolean): void {
  useMusicalTyping.setState((s) => ({ pressed: down ? [...s.pressed.filter((c) => c !== code), code] : s.pressed.filter((c) => c !== code) }));
}

export function setBase(base: number): void {
  const snapped = Math.round(base / 12) * 12;
  useMusicalTyping.setState({ base: Math.max(MIN_BASE, Math.min(MAX_BASE, snapped)) });
}

/** Handles a key press. Returns true if Musical Typing used the key. */
export function typingKeyDown(code: string): boolean {
  const s = useMusicalTyping.getState();
  const offset = NOTE_OFFSETS.get(code);
  if (offset !== undefined) {
    if (sounding.has(code)) return true;
    const note = s.base + offset;
    if (note > 127) return true;
    sounding.set(code, note);
    setPressed(code, true);
    liveNoteOn(note, s.velocity / 127);
    return true;
  }
  switch (code) {
    case 'KeyZ': setBase(s.base - 12); return true;
    case 'KeyX': setBase(s.base + 12); return true;
    case 'KeyC': useMusicalTyping.setState({ velocity: Math.max(1, s.velocity - VELOCITY_STEP) }); return true;
    case 'KeyV': useMusicalTyping.setState({ velocity: Math.min(127, s.velocity + VELOCITY_STEP) }); return true;
    case 'Digit1':
      useMusicalTyping.setState({ bend: -1 });
      setPressed(code, true);
      audio.pitchBend(-1);
      return true;
    case 'Digit2':
      useMusicalTyping.setState({ bend: 1 });
      setPressed(code, true);
      audio.pitchBend(1);
      return true;
    case 'Tab':
      if (!s.sustain) {
        useMusicalTyping.setState({ sustain: true });
        audio.controlChange(64, 127);
      }
      return true;
    default: {
      const mod = MOD_LEVELS[code];
      if (mod === undefined) return false;
      useMusicalTyping.setState({ modulation: mod });
      audio.controlChange(1, mod);
      return true;
    }
  }
}

/** Handles a key release. Returns true if Musical Typing used the key. */
export function typingKeyUp(code: string): boolean {
  const note = sounding.get(code);
  if (note !== undefined) {
    sounding.delete(code);
    setPressed(code, false);
    liveNoteOff(note);
    return true;
  }
  switch (code) {
    case 'Digit1':
    case 'Digit2': {
      setPressed(code, false);
      // Releasing one bend key while the other is still down keeps that direction.
      const other = code === 'Digit1' ? 'Digit2' : 'Digit1';
      const stillHeld = useMusicalTyping.getState().pressed.includes(other);
      const bend = stillHeld ? (other === 'Digit1' ? -1 : 1) : 0;
      useMusicalTyping.setState({ bend });
      audio.pitchBend(bend);
      return true;
    }
    case 'Tab':
      useMusicalTyping.setState({ sustain: false });
      audio.controlChange(64, 0);
      return true;
    default:
      return NOTE_OFFSETS.has(code) || code in MOD_LEVELS || ['KeyZ', 'KeyX', 'KeyC', 'KeyV'].includes(code);
  }
}

/** Releases everything this window is holding (on close, blur or loss of focus). */
export function typingReleaseAll(): void {
  for (const note of sounding.values()) liveNoteOff(note);
  sounding.clear();
  const s = useMusicalTyping.getState();
  if (s.sustain) audio.controlChange(64, 0);
  if (s.bend !== 0) audio.pitchBend(0);
  useMusicalTyping.setState({ pressed: [], sustain: false, bend: 0 });
}
