import { type BrowserWindow, type IpcMainInvokeEvent, app, ipcMain, shell } from 'electron';
import {
  APP_NAME, IPC_EVENTS, IPC_PREFIX, ISSUES_URL, RELEASES_URL, REPO_URL,
  type AppInfo, type ExternalTarget, type IpcChannel, type WindowState, ipcArgSchemas,
} from '@gbr/shared';
import type { z } from 'zod';
import type { Logger } from './logger';
import type { SettingsStore } from './settings-store';

type Args<C extends IpcChannel> = z.infer<(typeof ipcArgSchemas)[C]>;
type Handlers = { [C in IpcChannel]: (event: IpcMainInvokeEvent, ...args: Args<C>) => unknown };

export interface IpcContext {
  getWindow(): BrowserWindow | null;
  settings: SettingsStore;
  logger: Logger;
  isTrustedUrl(url: string): boolean;
  testMode: boolean;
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
