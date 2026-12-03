import type React from 'react';
import { create } from 'zustand';

interface PianoRollState {
  regionId: string | null;
  selected: readonly string[];
  /** Pixels per quarter note. */
  zoom: number;
  /** Notes sound when clicked or moved. */
  midiOut: boolean;
  showLane: boolean;
  /** Controller shown in the lane: CC number, -1 pitch bend, -2 aftertouch. */
  laneController: number;
  tab: 'pianoRoll' | 'score';
  /** Keyboard handler of the open Piano Roll, so keys pressed anywhere in the editor pane act on its notes. */
  keyHandler: ((e: KeyboardEvent | React.KeyboardEvent) => void) | null;
  setRegion(id: string): void;
  select(ids: readonly string[]): void;
  toggle(id: string): void;
}

export const usePianoRoll = create<PianoRollState>((set) => ({
  regionId: null,
  selected: [],
  zoom: 80,
  midiOut: true,
  showLane: false,
  laneController: 1,
  tab: 'pianoRoll',
  keyHandler: null,
  setRegion: (id) => set((s) => (s.regionId === id ? s : { regionId: id, selected: [] })),
  select: (ids) => set({ selected: [...new Set(ids)] }),
  toggle: (id) => set((s) => ({ selected: s.selected.includes(id) ? s.selected.filter((x) => x !== id) : [...s.selected, id] })),
}));
