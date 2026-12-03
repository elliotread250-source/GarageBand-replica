import type { KeySignature, Settings, TimeSignature } from '@gbr/shared';
import { create } from 'zustand';

export type RightPane = 'loops' | 'notepad' | 'media';
export type BottomPane = 'smartControls' | 'editor';
export type DialogId = 'about' | 'settings' | 'shortcuts' | 'newTrack' | 'exportSong' | 'calibrate' | 'soundPacks' | 'addLoop' | 'userGuide' | 'compose' | 'transcribe' | 'tutorials';
export type LcdMode = 'beatsProject' | 'beatsTime' | 'beats' | 'time';
export type TemplateId = 'empty' | 'keyboard' | 'amp' | 'voice' | 'hiphop' | 'electronic' | 'songwriter';

export interface Toast {
  id: number;
  message: string;
  kind: 'info' | 'warning' | 'error';
  actions?: { label: string; run: () => void }[];
}

export interface NewProjectOptions {
  template: TemplateId;
  tempo: number;
  key: KeySignature;
  timeSignature: TimeSignature;
}

interface UiState {
  view: 'chooser' | 'studio' | 'lesson';
  /** Whether a project is open behind the chooser (so Escape can return to it). */
  hasProject: boolean;
  library: boolean;
  quickHelp: boolean;
  bottom: BottomPane | null;
  right: RightPane | null;
  sizes: { library: number; right: number; bottom: number };
  dialog: DialogId | null;
  fullScreen: boolean;
  lcdMode: LcdMode;
  toasts: Toast[];
  quickHelpTopic: string | null;
  settings: Settings | null;

  showChooser(): void;
  enterStudio(): void;
  toggleLibrary(): void;
  toggleQuickHelp(): void;
  toggleBottom(pane: BottomPane): void;
  toggleRight(pane: RightPane): void;
  setSize(key: keyof UiState['sizes'], px: number): void;
  openDialog(id: DialogId): void;
  closeDialog(): void;
  setFullScreen(on: boolean): void;
  setLcdMode(mode: LcdMode): void;
  setQuickHelpTopic(topic: string | null): void;
  setSettings(settings: Settings): void;
  openNewTrackDialog(): void;
  toast(message: string, kind?: Toast['kind'], actions?: Toast['actions']): number;
  dismissToast(id: number): void;
}

let nextToastId = 1;

export const useUi = create<UiState>((set) => ({
  view: 'chooser',
  hasProject: false,
  library: true,
  quickHelp: false,
  bottom: null,
  right: null,
  sizes: { library: 250, right: 320, bottom: 300 },
  dialog: null,
  fullScreen: false,
  lcdMode: 'beatsProject',
  toasts: [],
  quickHelpTopic: null,
  settings: null,

  showChooser: () => set({ view: 'chooser' }),
  enterStudio: () => set({ view: 'studio', hasProject: true }),
  toggleLibrary: () => set((s) => ({ library: !s.library })),
  toggleQuickHelp: () => set((s) => ({ quickHelp: !s.quickHelp })),
  toggleBottom: (pane) => set((s) => ({ bottom: s.bottom === pane ? null : pane })),
  toggleRight: (pane) => set((s) => ({ right: s.right === pane ? null : pane })),
  setSize: (key, px) => set((s) => ({ sizes: { ...s.sizes, [key]: Math.round(px) } })),
  openDialog: (id) => set({ dialog: id }),
  closeDialog: () => set({ dialog: null }),
  setFullScreen: (on) => set({ fullScreen: on }),
  setLcdMode: (mode) => set({ lcdMode: mode }),
  setQuickHelpTopic: (topic) => set((s) => (s.quickHelpTopic === topic ? s : { quickHelpTopic: topic })),
  setSettings: (settings) => set({ settings }),
  openNewTrackDialog: () => set({ dialog: 'newTrack' }),
  toast: (message, kind = 'info', actions) => {
    const id = nextToastId++;
    set((s) => ({ toasts: [...s.toasts, { id, message, kind, actions }] }));
    return id;
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
