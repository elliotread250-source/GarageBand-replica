import { z } from 'zod';
import type { Settings, SettingsPatch } from './settings';

/** Fixed set of things the renderer may ask the OS to open. Never a free-form URL. */
export const externalTargets = ['repo', 'issues', 'releases', 'microphone-privacy', 'sound-settings', 'logs-folder'] as const;
export type ExternalTarget = (typeof externalTargets)[number];

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  arch: string;
  electron: string;
  chrome: string;
  isPackaged: boolean;
  userDataPath: string;
  /** True when the app was launched by the automated UI tests. */
  testMode: boolean;
}

export interface WindowState {
  maximized: boolean;
  fullScreen: boolean;
  focused: boolean;
}

/** The complete preload surface (window.gbr). Grouped by namespace. */
export interface GbrApi {
  app: {
    getInfo(): Promise<AppInfo>;
    openExternal(target: ExternalTarget): Promise<void>;
    quit(): Promise<void>;
    log(level: 'info' | 'warn' | 'error', message: string): Promise<void>;
  };
  settings: {
    get(): Promise<Settings>;
    set(patch: SettingsPatch): Promise<Settings>;
    onChange(listener: (settings: Settings) => void): () => void;
  };
  window: {
    minimize(): Promise<void>;
    toggleMaximize(): Promise<void>;
    close(): Promise<void>;
    setFullScreen(on: boolean): Promise<void>;
    setTitle(title: string): Promise<void>;
    getState(): Promise<WindowState>;
    onState(listener: (state: WindowState) => void): () => void;
  };
}

/** Argument validators for every invoke channel, keyed "<namespace>.<method>". */
export const ipcArgSchemas = {
  'app.getInfo': z.tuple([]),
  'app.openExternal': z.tuple([z.enum(externalTargets)]),
  'app.quit': z.tuple([]),
  'app.log': z.tuple([z.enum(['info', 'warn', 'error']), z.string().max(4000)]),
  'settings.get': z.tuple([]),
  'settings.set': z.tuple([z.record(z.string(), z.unknown())]),
  'window.minimize': z.tuple([]),
  'window.toggleMaximize': z.tuple([]),
  'window.close': z.tuple([]),
  'window.setFullScreen': z.tuple([z.boolean()]),
  'window.setTitle': z.tuple([z.string().max(300)]),
  'window.getState': z.tuple([]),
} as const;

export type IpcChannel = keyof typeof ipcArgSchemas;
export { IPC_PREFIX, IPC_EVENTS } from './ipc-channels';
