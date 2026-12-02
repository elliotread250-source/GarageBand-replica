import { extractArchive } from './archive';
import { access, mkdir, readFile, readdir, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { writeFileAtomic } from './atomic';
import { BrowserWindow, type IpcMainInvokeEvent, app, dialog, ipcMain, net, shell } from 'electron';
import {
  APP_NAME, IPC_EVENTS, IPC_PREFIX, ISSUES_URL, RELEASES_URL, REPO_NAME, REPO_OWNER, REPO_URL, updateFromRelease,
  type AppInfo, type ExternalTarget, type IpcChannel, type WindowState, ipcArgSchemas,
} from '@gbr/shared';
import type { z } from 'zod';
import type { Logger } from './logger';
import { RecordingWriter, copyMedia, createUntitledRoot, freeSpace, listMedia, readMedia, writeMedia } from './media';
import { type RecoveryStore, listBackups, projectManifestPath, readProject, writeBackup, writeProject } from './project-files';
import type { SettingsStore } from './settings-store';

type Args<C extends IpcChannel> = z.infer<(typeof ipcArgSchemas)[C]>;
type Handlers = { [C in IpcChannel]: (event: IpcMainInvokeEvent, ...args: Args<C>) => unknown };

export interface IpcContext {
  getWindow(): BrowserWindow | null;
  settings: SettingsStore;
  logger: Logger;
  isTrustedUrl(url: string): boolean;
  testMode: boolean;
  recovery: RecoveryStore;
  /** Project path waiting to be opened (command line, file association, second instance). */
  takeOpenRequest(): string | null | Promise<string | null>;
  setDocumentEdited(edited: boolean): void;
  forceClose(): void;
}

/** %APPDATA%/GarageBand Replica/Patches */
function userLoopDir(): string {
  return join(app.getPath('userData'), 'Loops');
}

function userPatchDir(): string {
  return join(app.getPath('userData'), 'Patches');
}

export function windowState(win: BrowserWindow): WindowState {
  return { maximized: win.isMaximized(), fullScreen: win.isFullScreen(), focused: win.isFocused() };
}

function externalUrl(target: ExternalTarget, ctx: IpcContext): { kind: 'url' | 'path'; value: string } {
  switch (target) {
    case 'repo': return { kind: 'url', value: REPO_URL };
    case 'issues': return { kind: 'url', value: ISSUES_URL };
    case 'releases': return { kind: 'url', value: RELEASES_URL };
    case 'microphone-privacy': return { kind: 'url', value: 'ms-settings:privacy-microphone' };
    case 'sound-settings': return { kind: 'url', value: 'ms-settings:sound' };
    case 'logs-folder': return { kind: 'path', value: ctx.logger.directory };
  }
}

export function registerIpc(ctx: IpcContext): void {
  const recordings = new RecordingWriter();
  app.on('before-quit', () => void recordings.closeAll());
  const handlers: Handlers = {
    'app.getInfo': (): AppInfo => ({
      name: APP_NAME,
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      electron: process.versions.electron ?? '',
      chrome: process.versions.chrome ?? '',
      isPackaged: app.isPackaged,
      userDataPath: app.getPath('userData'),
      testMode: ctx.testMode,
    }),
    'app.openExternal': async (_e, target) => {
      const resolved = externalUrl(target, ctx);
      if (ctx.testMode) {
        ctx.logger.info(`openExternal(${target}) skipped in test mode`);
        return;
      }
      if (resolved.kind === 'path') await shell.openPath(resolved.value);
      else await shell.openExternal(resolved.value);
    },
    'app.checkUpdates': async () => {
      // Tests never reach the network; GBR_TEST_LATEST stands in for the newest release.
      if (ctx.testMode) return process.env.GBR_TEST_LATEST ? updateFromRelease(app.getVersion(), { tag_name: process.env.GBR_TEST_LATEST }) : { status: 'none' as const };
      try {
        const res = await net.fetch(`https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'GarageBand-Replica-update-check' } });
        if (res.status === 404) return { status: 'none' as const };
        if (!res.ok) return { status: 'error' as const, message: `GitHub answered ${res.status}` };
        return updateFromRelease(app.getVersion(), await res.json());
      } catch (err) {
        return { status: 'error' as const, message: err instanceof Error ? err.message : String(err) };
      }
    },
    'app.quit': () => {
      app.quit();
    },
    'app.log': (_e, level, message) => {
      ctx.logger[level](`[renderer] ${message}`);
    },
    'settings.get': () => ctx.settings.get(),
    'settings.set': (_e, patch) => ctx.settings.set(patch),
    'window.minimize': () => ctx.getWindow()?.minimize(),
    'window.toggleMaximize': () => {
      const win = ctx.getWindow();
      if (!win) return;
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    },
    'window.close': () => ctx.getWindow()?.close(),
    'window.setFullScreen': (_e, on) => ctx.getWindow()?.setFullScreen(on),
    'window.setTitle': (_e, title) => ctx.getWindow()?.setTitle(title),
    'window.getState': () => {
      const win = ctx.getWindow();
      return win ? windowState(win) : { maximized: false, fullScreen: false, focused: false };
    },
    'window.setDocumentEdited': (_e, edited) => ctx.setDocumentEdited(edited),
    'window.forceClose': () => ctx.forceClose(),
    'project.chooseSavePath': async (_e, suggestedName) => {
      const win = ctx.getWindow();
      // Characters Windows does not allow in file names, plus control characters.
      const safe = [...suggestedName].filter((ch) => ch.charCodeAt(0) >= 32 && !'<>:"/\\|?*'.includes(ch)).join('').trim() || 'Untitled';
      const options = {
        title: 'Save Project',
        defaultPath: `${app.getPath('music')}/${safe}.gbrp`,
        filters: [{ name: 'GarageBand Replica Project', extensions: ['gbrp'] }],
        properties: ['createDirectory', 'showOverwriteConfirmation'] as ('createDirectory' | 'showOverwriteConfirmation')[],
      };
      const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return null;
      const path = result.filePath.toLowerCase().endsWith('.gbrp') ? result.filePath : `${result.filePath}.gbrp`;
      return projectManifestPath(path);
    },
    'project.chooseOpenPath': async () => {
      const win = ctx.getWindow();
      const options = {
        title: 'Open Project',
        defaultPath: app.getPath('music'),
        filters: [{ name: 'GarageBand Replica Project or Archive', extensions: ['gbrp', 'gbrz'] }],
        properties: ['openFile'] as 'openFile'[],
      };
      const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
      const chosen = result.canceled ? null : (result.filePaths[0] ?? null);
      // An archive opens from a fresh copy of the project it holds.
      return chosen && /\.gbrz$/i.test(chosen) ? extractArchive(chosen, app.getPath('music')) : chosen;
    },
    'project.write': (_e, path, json) => writeProject(path, json),
    'project.read': (_e, path) => readProject(path),
    'project.writeBackup': (_e, path, json) => writeBackup(path, json),
    'project.listBackups': (_e, path) => listBackups(path),
    'project.writeRecovery': (_e, json, savedPath, mediaRoot) => ctx.recovery.write(json, savedPath, mediaRoot ?? null),
    'project.readRecovery': () => ctx.recovery.read(),
    'project.clearRecovery': () => ctx.recovery.clear(),
    'project.reveal': (_e, path) => {
      if (ctx.testMode) return;
      shell.showItemInFolder(path);
    },
    'project.exists': async (_e, path) => access(path).then(() => true, () => false),
    'project.takeOpenRequest': () => ctx.takeOpenRequest(),
    'exports.chooseSavePath': async (_e, suggestedName, format, projectPath) => {
      const win = ctx.getWindow();
      const safe = [...suggestedName].filter((ch) => ch.charCodeAt(0) >= 32 && !'<>:"/\\|?*'.includes(ch)).join('').trim() || 'Untitled';
      // Exports of a saved project go to its Bounces folder by default.
      const folder = projectPath ? join(dirname(projectPath), 'Bounces') : app.getPath('music');
      await mkdir(folder, { recursive: true }).catch(() => undefined);
      const names: Record<string, string> = {
        wav: 'WAVE Audio', aiff: 'AIFF Audio', mp3: 'MP3 Audio', flac: 'FLAC Audio', ogg: 'Ogg Opus Audio', m4a: 'AAC Audio', m4r: 'Ringtone',
        mid: 'MIDI File', gbrz: 'GarageBand Replica Archive', webm: 'Movie', pdf: 'PDF Document',
      };
      const titles: Record<string, string> = { m4r: 'Export Ringtone', mid: 'Export MIDI', gbrz: 'Save as Archive', webm: 'Export Movie', pdf: 'Export Score as PDF' };
      const options = { title: titles[format] ?? 'Export Song to Disk', defaultPath: join(folder, `${safe}.${format}`), filters: [{ name: names[format] ?? format, extensions: [format] }] };
      const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return null;
      return /\.[a-z0-9]+$/i.test(result.filePath) ? result.filePath : `${result.filePath}.${format}`;
    },
    'exports.chooseFolder': async (_e, suggestedName) => {
      const win = ctx.getWindow();
      const options = { title: 'Export Tracks', defaultPath: app.getPath('music'), buttonLabel: 'Export Here', properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] };
      void suggestedName;
      const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    'exports.write': async (_e, path, bytes) => {
      if (!isAbsolute(path)) throw new Error('Export path must be absolute');
      await writeFileAtomic(path, bytes);
    },
    'exports.printPdf': async (_e, html) => {
      // A hidden, script-free window renders the page; Chromium's printer makes the PDF.
      const win = new BrowserWindow({ show: false, width: 800, height: 1100, webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
      try {
        await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
        const pdf = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true });
        return new Uint8Array(pdf);
      } finally {
        win.destroy();
      }
    },
    'exports.print': async (_e, html) => {
      const win = new BrowserWindow({ show: false, width: 800, height: 1100, webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
      try {
        await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
        return await new Promise<boolean>((resolve) => win.webContents.print({ silent: false, printBackground: true }, (ok) => resolve(ok)));
      } finally {
        win.destroy();
      }
    },
    'window.setProgress': (_e, fraction) => {
      ctx.getWindow()?.setProgressBar(fraction < 0 ? -1 : fraction);
    },
    'media.createUntitledRoot': () => createUntitledRoot(app.getPath('userData')),
    'media.read': (_e, root, rel) => readMedia(root, rel),
    'media.write': (_e, root, rel, bytes) => writeMedia(root, rel, bytes),
    'media.list': (_e, root, folder) => listMedia(root, folder),
    'media.copy': (_e, from, to, rels) => copyMedia(from, to, rels),
    'media.freeSpace': (_e, root) => freeSpace(root),
    'media.recordStart': (_e, root, rel, channels, sampleRate, bitDepth) => recordings.start(root, rel, channels, sampleRate, bitDepth),
    'media.recordAppend': (_e, id, samples) => recordings.append(id, samples),
    'media.recordFinish': (_e, id) => recordings.finish(id),
    'media.chooseImport': async (_e, kind) => {
      const win = ctx.getWindow();
      const filters =
        kind === 'audio'
          ? [
              { name: 'Audio and Movie Files', extensions: ['wav', 'aif', 'aiff', 'aifc', 'flac', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'mp4', 'm4v', 'mov', 'webm'] },
              { name: 'Audio Files', extensions: ['wav', 'aif', 'aiff', 'aifc', 'flac', 'mp3', 'm4a', 'aac', 'ogg', 'opus'] },
              { name: 'Movies', extensions: ['mp4', 'm4v', 'mov', 'webm'] },
            ]
          : kind === 'movie'
            ? [{ name: 'Movies', extensions: ['mp4', 'm4v', 'mov', 'webm'] }]
            : [{ name: 'MIDI Files', extensions: ['mid', 'midi', 'smf'] }];
      const title = kind === 'audio' ? 'Import Audio File' : kind === 'movie' ? 'Open Movie' : 'Import MIDI File';
      const props: ('openFile' | 'multiSelections')[] = kind === 'movie' ? ['openFile'] : ['openFile', 'multiSelections'];
      const options = { title, defaultPath: app.getPath(kind === 'movie' ? 'videos' : 'music'), filters, properties: props };
      const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
      return result.canceled ? [] : result.filePaths;
    },
    'media.readExternal': async (_e, path) => {
      if (!isAbsolute(path)) throw new Error('Import path must be absolute');
      return new Uint8Array(await readFile(path));
    },
    'presets.list': async (_e, typeId) => {
      const dir = join(app.getPath('userData'), 'Presets', typeId);
      const files = await readdir(dir).catch(() => [] as string[]);
      const out: string[] = [];
      for (const f of files.filter((x) => x.endsWith('.json')).sort()) out.push(await readFile(join(dir, f), 'utf8').catch(() => ''));
      return out.filter(Boolean);
    },
    'presets.save': (_e, typeId, name, json) => writeFileAtomic(join(app.getPath('userData'), 'Presets', typeId, `${name}.json`), json),
    'presets.delete': (_e, typeId, name) => unlink(join(app.getPath('userData'), 'Presets', typeId, `${name}.json`)).catch(() => undefined),
    'patches.listUser': async () => {
      const dir = userPatchDir();
      const files = await readdir(dir).catch(() => [] as string[]);
      const out: string[] = [];
      for (const f of files.filter((x) => x.endsWith('.json'))) {
        const text = await readFile(join(dir, f), 'utf8').catch(() => null);
        if (text) out.push(text);
      }
      return out;
    },
    'patches.saveUser': async (_e, fileName, json) => {
      JSON.parse(json);
      await writeFileAtomic(join(userPatchDir(), `${fileName}.json`), json);
    },
    'patches.deleteUser': async (_e, fileName) => {
      await unlink(join(userPatchDir(), `${fileName}.json`)).catch(() => undefined);
    },
    'patches.revealUserFolder': async () => {
      await mkdir(userPatchDir(), { recursive: true });
      if (!ctx.testMode) await shell.openPath(userPatchDir());
    },
    'loops.listUser': async () => {
      const dir = userLoopDir();
      const files = await readdir(dir).catch(() => [] as string[]);
      const out: string[] = [];
      for (const f of files.filter((x) => x.endsWith('.json'))) {
        const text = await readFile(join(dir, f), 'utf8').catch(() => null);
        if (text) out.push(text);
      }
      return out;
    },
    'loops.saveUser': async (_e, fileName, json) => {
      JSON.parse(json);
      await writeFileAtomic(join(userLoopDir(), `${fileName}.json`), json);
    },
    'loops.deleteUser': async (_e, fileName) => {
      await unlink(join(userLoopDir(), `${fileName}.json`)).catch(() => undefined);
    },
  };

  for (const channel of Object.keys(handlers) as IpcChannel[]) {
    ipcMain.handle(IPC_PREFIX + channel, async (event, ...raw: unknown[]) => {
      const senderUrl = event.senderFrame?.url ?? '';
      if (!ctx.isTrustedUrl(senderUrl)) {
        ctx.logger.warn(`Rejected IPC ${channel} from untrusted sender`);
        throw new Error('Untrusted sender');
      }
      const parsed = ipcArgSchemas[channel].safeParse(raw);
      if (!parsed.success) {
        ctx.logger.warn(`Rejected IPC ${channel}: invalid arguments`);
        throw new Error(`Invalid arguments for ${channel}`);
      }
      const fn = handlers[channel] as (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;
      const result = await fn(event, ...(parsed.data as unknown[]));
      return result === undefined ? null : result;
    });
  }

  ctx.settings.onChange((settings) => {
    ctx.getWindow()?.webContents.send(IPC_EVENTS.settingsChanged, settings);
  });
}
