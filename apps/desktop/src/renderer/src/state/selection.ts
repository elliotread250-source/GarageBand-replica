import { create } from 'zustand';

/** Selected regions. Not part of the document or undo history, as in GarageBand. */
interface SelectionState {
  regions: readonly string[];
  set(ids: readonly string[]): void;
  toggle(id: string): void;
  clear(): void;
}

export const useSelection = create<SelectionState>((set) => ({
  regions: [],
  set: (ids) => set({ regions: [...new Set(ids)] }),
  toggle: (id) => set((s) => ({ regions: s.regions.includes(id) ? s.regions.filter((r) => r !== id) : [...s.regions, id] })),
  clear: () => set((s) => (s.regions.length ? { regions: [] } : s)),
}));
