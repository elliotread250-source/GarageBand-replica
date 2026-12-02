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

export interface BackupInfo {
  path: string;
  name: string;
  date: string;
}

export interface RecoveryRecord {
  json: string;
  savedPath: string | null;
  date: string;
}

export type CloseChoice = 'save' | 'discard' | 'cancel';

export const EXPORT_FORMATS = ['wav', 'aiff', 'mp3'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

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
  project: {
    /** Save dialog. Returns the manifest path inside a new project folder, or null if cancelled. */
    chooseSavePath(suggestedName: string): Promise<string | null>;
    /** Open dialog for .gbrp files. Returns the chosen path or null. */
    chooseOpenPath(): Promise<string | null>;
    write(manifestPath: string, json: string): Promise<{ modified: string }>;
    read(manifestPath: string): Promise<string>;
    writeBackup(manifestPath: string, json: string): Promise<BackupInfo>;
    listBackups(manifestPath: string): Promise<BackupInfo[]>;
    writeRecovery(json: string, savedPath: string | null): Promise<void>;
    readRecovery(): Promise<RecoveryRecord | null>;
    clearRecovery(): Promise<void>;
    reveal(path: string): Promise<void>;
    exists(path: string): Promise<boolean>;
    /** A project path passed on the command line or by double-clicking a file, taken once. */
    takeOpenRequest(): Promise<string | null>;
    onOpenRequest(listener: (path: string) => void): () => void;
  };
  exports: {
    /** Save dialog for an export. `format` is the file extension. Returns the chosen path or null. */
    chooseSavePath(suggestedName: string, format: ExportFormat, projectPath: string | null): Promise<string | null>;
    write(path: string, bytes: Uint8Array): Promise<void>;
  };
  patches: {
    /** User patches saved with Library > Save, as JSON strings. */
    listUser(): Promise<string[]>;
    /** Saves (or replaces) a user patch. `fileName` is a slug; returns nothing. */
    saveUser(fileName: string, json: string): Promise<void>;
    deleteUser(fileName: string): Promise<void>;
    revealUserFolder(): Promise<void>;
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
    /** Tells the main process whether closing should first ask about unsaved changes. */
    setDocumentEdited(edited: boolean): Promise<void>;
    /** Closes the window after the renderer has dealt with unsaved changes. */
    forceClose(): Promise<void>;
    /** Fired when the user tries to close a window with unsaved changes. */
    onCloseRequested(listener: () => void): () => void;
    /** Taskbar progress: 0..1, or -1 to clear. */
    setProgress(fraction: number): Promise<void>;
  };
}

/** Absolute path ending in .gbrp (Windows or POSIX). Re-checked in the main process. */
const projectPath = z
  .string()
  .min(6)
  .max(4000)
  .refine((p) => /\.gbrp$/i.test(p) && (/^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('/') || p.startsWith('\\\\')), 'must be an absolute .gbrp path');

/** A user patch file name: lower-case slug, no path characters. */
const patchFile = z.string().regex(/^[a-z0-9][a-z0-9-]{0,80}$/);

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
  'window.setDocumentEdited': z.tuple([z.boolean()]),
  'window.forceClose': z.tuple([]),
  'project.chooseSavePath': z.tuple([z.string().max(300)]),
  'project.chooseOpenPath': z.tuple([]),
  'project.write': z.tuple([projectPath, z.string().max(200_000_000)]),
  'project.read': z.tuple([projectPath]),
  'project.writeBackup': z.tuple([projectPath, z.string().max(200_000_000)]),
  'project.listBackups': z.tuple([projectPath]),
  'project.writeRecovery': z.tuple([z.string().max(200_000_000), projectPath.nullable()]),
  'project.readRecovery': z.tuple([]),
  'project.clearRecovery': z.tuple([]),
  'project.reveal': z.tuple([z.string().min(1).max(4000)]),
  'project.exists': z.tuple([z.string().min(1).max(4000)]),
  'project.takeOpenRequest': z.tuple([]),
  'exports.chooseSavePath': z.tuple([z.string().max(300), z.enum(EXPORT_FORMATS), projectPath.nullable()]),
  'exports.write': z.tuple([z.string().min(4).max(4000).refine((p) => /\.(wav|aiff|aif|mp3)$/i.test(p), 'unsupported export type'), z.instanceof(Uint8Array)]),
  'window.setProgress': z.tuple([z.number().min(-1).max(1)]),
  'patches.listUser': z.tuple([]),
  'patches.saveUser': z.tuple([patchFile, z.string().max(1_000_000)]),
  'patches.deleteUser': z.tuple([patchFile]),
  'patches.revealUserFolder': z.tuple([]),
} as const;

export type IpcChannel = keyof typeof ipcArgSchemas;
export { IPC_PREFIX, IPC_EVENTS } from './ipc-channels';
