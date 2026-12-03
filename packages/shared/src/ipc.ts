import type { UpdateCheck } from './updates';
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
  /** Media folder of an untitled project (its recordings), if it had one. */
  mediaRoot?: string | null;
  date: string;
}

export type CloseChoice = 'save' | 'discard' | 'cancel';

export const EXPORT_FORMATS = ['wav', 'aiff', 'mp3', 'flac', 'ogg', 'm4a', 'm4r', 'mid', 'gbrz', 'webm', 'pdf'] as const;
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
    /** Help > Check for Updates: the newest published release on GitHub. */
    checkUpdates(): Promise<UpdateCheck>;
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
    /** `mediaRoot` keeps an untitled project's recordings findable after a crash. */
    writeRecovery(json: string, savedPath: string | null, mediaRoot?: string | null): Promise<void>;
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
    /** A folder for several files (stems); created if needed. */
    chooseFolder(suggestedName: string): Promise<string | null>;
    write(path: string, bytes: Uint8Array): Promise<void>;
    /** Renders a self-contained HTML page (no scripts) to an A4 PDF. */
    printPdf(html: string): Promise<Uint8Array>;
    /** Opens the system print dialog for a self-contained HTML page. Resolves false if cancelled. */
    print(html: string): Promise<boolean>;
  };
  /**
   * Project media (recordings, imports, peaks). A media root is a saved project's folder,
   * or a private folder for a project that has not been saved yet. Paths are "Folder/file".
   */
  media: {
    createUntitledRoot(): Promise<string>;
    read(root: string, rel: string): Promise<Uint8Array>;
    write(root: string, rel: string, bytes: Uint8Array): Promise<void>;
    list(root: string, folder: string): Promise<string[]>;
    copy(fromRoot: string, toRoot: string, rels: string[]): Promise<void>;
    freeSpace(root: string): Promise<number>;
    /** Streaming WAV recording: start returns a handle; append takes interleaved samples. */
    recordStart(root: string, rel: string, channels: number, sampleRate: number, bitDepth: 16 | 24): Promise<number>;
    recordAppend(id: number, samples: Float32Array): Promise<void>;
    recordFinish(id: number): Promise<{ frames: number }>;
    /** Open dialog for audio or MIDI files to import (several at once). */
    chooseImport(kind: 'audio' | 'midi' | 'movie'): Promise<string[]>;
    /** Reads a file chosen for import (audio or MIDI extensions only). */
    readExternal(path: string): Promise<Uint8Array>;
    /** The disk path of a file dropped from Explorer (no IPC; empty if unknown). */
    pathForFile(file: File): string;
  };
  /** User presets for effects, kept per effect type as JSON ({ name, values }). */
  presets: {
    list(typeId: string): Promise<string[]>;
    save(typeId: string, name: string, json: string): Promise<void>;
    delete(typeId: string, name: string): Promise<void>;
  };
  patches: {
    /** User patches saved with Library > Save, as JSON strings. */
    listUser(): Promise<string[]>;
    /** Saves (or replaces) a user patch. `fileName` is a slug; returns nothing. */
    saveUser(fileName: string, json: string): Promise<void>;
    deleteUser(fileName: string): Promise<void>;
    revealUserFolder(): Promise<void>;
  };
  /** Loops the user added with Add Region to Loop Library, as JSON strings. */
  loops: {
    listUser(): Promise<string[]>;
    saveUser(fileName: string, json: string): Promise<void>;
    deleteUser(fileName: string): Promise<void>;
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
/** File types File > Import accepts. */
export const IMPORT_EXTENSIONS = /\.(wav|wave|aif|aiff|aifc|flac|mp3|m4a|aac|ogg|oga|opus|mid|midi|smf|mp4|m4v|mov|webm)$/i;
const presetType = z.string().regex(/^[a-z0-9-]{1,40}$/);
const presetName = z.string().min(1).max(80).regex(/^[^\\/:*?"<>|]+$/);
const mediaRoot = z.string().min(3).max(4000);
const mediaRel = z.string().min(3).max(260).regex(/^(Audio Files|Peaks|Freeze|Movie)\/[^\\/:*?"<>|]+$/);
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
  'app.checkUpdates': z.tuple([]),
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
  'project.writeRecovery': z.tuple([z.string().max(200_000_000), projectPath.nullable(), mediaRoot.nullable().optional()]),
  'project.readRecovery': z.tuple([]),
  'project.clearRecovery': z.tuple([]),
  'project.reveal': z.tuple([z.string().min(1).max(4000)]),
  'project.exists': z.tuple([z.string().min(1).max(4000)]),
  'project.takeOpenRequest': z.tuple([]),
  'exports.chooseSavePath': z.tuple([z.string().max(300), z.enum(EXPORT_FORMATS), projectPath.nullable()]),
  'exports.write': z.tuple([z.string().min(4).max(4000).refine((p) => /\.(wav|aiff|aif|mp3|flac|ogg|m4a|m4r|mid|gbrz|webm|pdf)$/i.test(p), 'unsupported export type'), z.instanceof(Uint8Array)]),
  'exports.chooseFolder': z.tuple([z.string().max(300)]),
  'exports.printPdf': z.tuple([z.string().max(8_000_000)]),
  'exports.print': z.tuple([z.string().max(8_000_000)]),
  'window.setProgress': z.tuple([z.number().min(-1).max(1)]),
  'media.createUntitledRoot': z.tuple([]),
  'media.read': z.tuple([mediaRoot, mediaRel]),
  'media.write': z.tuple([mediaRoot, mediaRel, z.instanceof(Uint8Array)]),
  'media.list': z.tuple([mediaRoot, z.enum(['Audio Files', 'Peaks', 'Freeze', 'Movie'])]),
  'media.copy': z.tuple([mediaRoot, mediaRoot, z.array(mediaRel).max(100_000)]),
  'media.freeSpace': z.tuple([mediaRoot]),
  'media.recordStart': z.tuple([mediaRoot, mediaRel, z.number().int().min(1).max(2), z.number().int().min(8000).max(192000), z.union([z.literal(16), z.literal(24)])]),
  'media.recordAppend': z.tuple([z.number().int().min(1), z.instanceof(Float32Array)]),
  'media.recordFinish': z.tuple([z.number().int().min(1)]),
  'media.chooseImport': z.tuple([z.enum(['audio', 'midi', 'movie'])]),
  'media.readExternal': z.tuple([z.string().min(4).max(4000).refine((p) => IMPORT_EXTENSIONS.test(p), 'unsupported import type')]),
  'presets.list': z.tuple([presetType]),
  'presets.save': z.tuple([presetType, presetName, z.string().max(200_000)]),
  'presets.delete': z.tuple([presetType, presetName]),
  'patches.listUser': z.tuple([]),
  'patches.saveUser': z.tuple([patchFile, z.string().max(1_000_000)]),
  'patches.deleteUser': z.tuple([patchFile]),
  'patches.revealUserFolder': z.tuple([]),
  'loops.listUser': z.tuple([]),
  'loops.saveUser': z.tuple([patchFile, z.string().max(2_000_000)]),
  'loops.deleteUser': z.tuple([patchFile]),
} as const;

export type IpcChannel = keyof typeof ipcArgSchemas;
export { IPC_PREFIX, IPC_EVENTS } from './ipc-channels';
