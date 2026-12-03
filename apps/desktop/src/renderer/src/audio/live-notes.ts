import { create } from 'zustand';
import { audio } from './engine-client';

interface LiveNotesState {
  /** Count of sources holding each note (computer keyboard, mouse, MIDI hardware). */
  held: Readonly<Record<number, number>>;
}

/** Notes currently held by any live source, for lighting keys on screen. */
export const useLiveNotes = create<LiveNotesState>(() => ({ held: {} }));

/** Global keyboard-sensitivity curve: 0.5 is linear, higher makes soft playing louder. */
let sensitivity = 0.5;
export function setKeyboardSensitivity(value: number): void {
  sensitivity = Math.max(0, Math.min(1, value));
}

export function shapeVelocity(velocity: number): number {
  const v = Math.max(0, Math.min(1, velocity));
  return Math.pow(v, Math.pow(2, 1 - 2 * sensitivity));
}

const noteListeners = new Set<(note: number, velocity: number) => void>();
/** Hears every live note-on (MIDI hardware, computer keyboard, on-screen keys), e.g. for lesson scoring. */
export function onLiveNote(listener: (note: number, velocity: number) => void): () => void {
  noteListeners.add(listener);
  return () => noteListeners.delete(listener);
}

/** Plays a live note on every live-input track and records it for the on-screen keys. */
export function liveNoteOn(note: number, velocity: number): void {
  if (note < 0 || note > 127) return;
  for (const l of noteListeners) l(note, velocity);
  audio.noteOn(note, Math.max(1 / 127, shapeVelocity(velocity)));
  useLiveNotes.setState((s) => ({ held: { ...s.held, [note]: (s.held[note] ?? 0) + 1 } }));
}

export function liveNoteOff(note: number): void {
  if (note < 0 || note > 127) return;
  audio.noteOff(note);
  useLiveNotes.setState((s) => {
    const count = (s.held[note] ?? 0) - 1;
    const held = { ...s.held };
    if (count > 0) held[note] = count;
    else delete held[note];
    return { held };
  });
}

export function liveAllNotesOff(): void {
  audio.allNotesOff();
  useLiveNotes.setState({ held: {} });
}
