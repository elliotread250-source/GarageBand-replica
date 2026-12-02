import { create } from 'zustand';

/** Tracks-area viewport. Mirrors the scroll container so the ruler and headers can follow it. */
interface ViewState {
  scrollX: number;
  scrollY: number;
  viewWidth: number;
  viewHeight: number;
  automation: boolean;
  catchPlayhead: boolean;
  /** Set by actions that want the tracks area to scroll (zoom around pointer, catch playhead). */
  pendingScrollX: number | null;
  setScroll(x: number, y: number): void;
  setSize(w: number, h: number): void;
  requestScrollX(x: number): void;
}

export const useView = create<ViewState>((set) => ({
  scrollX: 0,
  scrollY: 0,
  viewWidth: 800,
  viewHeight: 400,
  automation: false,
  catchPlayhead: true,
  pendingScrollX: null,
  setScroll: (x, y) => set((s) => (s.scrollX === x && s.scrollY === y ? s : { scrollX: x, scrollY: y })),
  setSize: (w, h) => set((s) => (s.viewWidth === w && s.viewHeight === h ? s : { viewWidth: w, viewHeight: h })),
  requestScrollX: (x) => set({ pendingScrollX: Math.max(0, x) }),
}));
