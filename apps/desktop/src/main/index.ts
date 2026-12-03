import { extractArchive } from './archive';
import { join } from 'node:path';
import { BrowserWindow, Menu, app, nativeTheme, screen, session } from 'electron';
import { APP_ID, APP_NAME, IPC_EVENTS } from '@gbr/shared';
import { registerIpc, windowState } from './ipc';
import { Logger } from './logger';
import { APP_ORIGIN, handleAppProtocol, registerAppScheme } from './protocol';
import { RecoveryStore } from './project-files';
import { SettingsStore } from './settings-store';

const testMode = process.env.GBR_TEST === '1';
if (process.env.GBR_USER_DATA) app.setPath('userData', process.env.GBR_USER_DATA);
if (testMode) {
  // The CI and sandbox machines have no sound card, MIDI devices or GPU.
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
}
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer');

app.setName(APP_NAME);
app.setAppUserModelId(APP_ID);
registerAppScheme();

const devUrl = process.env.ELECTRON_RENDERER_URL || undefined;
const logger = new Logger(join(app.getPath('userData'), 'logs'));
const settings = new SettingsStore(join(app.getPath('userData'), 'settings.json'));
const recovery = new RecoveryStore(app.getPath('userData'));
let mainWindow: BrowserWindow | null = null;
let documentEdited = false;
let closing = false;
let pendingOpen: string | null = projectPathFromArgs(process.argv);

/** First .gbrp path in a command line (file association, "Open with", Jump List). */
function projectPathFromArgs(argv: readonly string[]): string | null {
  for (const arg of argv.slice(1)) if (/\.(gbrp|gbrz)$/i.test(arg) && !arg.startsWith('-')) return arg;
  return null;
}

/** A project to open: archives (.gbrz) are extracted first. */
async function openablePath(path: string): Promise<string | null> {
  if (!/\.gbrz$/i.test(path)) return path;
  return extractArchive(path, app.getPath('music')).catch((err: unknown) => {
    logger.error('Could not open archive', err);
    return null;
  });
}

function isTrustedUrl(url: string): boolean {
  if (url.startsWith(`${APP_ORIGIN}/`)) return true;
  return Boolean(devUrl) && url.startsWith(devUrl!);
}

/** Keeps a remembered window position only if it still lands on a connected display. */
function visibleBounds(saved: { x: number | null; y: number | null; width: number; height: number }) {
  const width = Math.max(960, saved.width);
  const height = Math.max(600, saved.height);
  if (saved.x === null || saved.y === null) return { width, height };
  const onScreen = screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return saved.x! + 80 < a.x + a.width && saved.x! + width - 80 > a.x && saved.y! >= a.y - 8 && saved.y! + 40 < a.y + a.height;
  });
  return onScreen ? { width, height, x: saved.x, y: saved.y } : { width, height };
}

function createWindow(): BrowserWindow {
  const saved = settings.get().window;
  const isWindows = process.platform === 'win32';
  const win = new BrowserWindow({
    ...visibleBounds(saved),
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: APP_NAME,
    backgroundColor: '#1C1C1E',
    titleBarStyle: 'hidden',
    ...(isWindows ? { titleBarOverlay: { color: '#1C1C1E', symbolColor: '#F2F2F7', height: 32 } } : { frame: false }),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  win.once('ready-to-show', () => {
    if (saved.maximized) win.maximize();
    win.show();
  });

  const sendState = () => win.webContents.send(IPC_EVENTS.windowState, windowState(win));
  for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'focus', 'blur'] as const) {
    win.on(ev as 'focus', sendState);
  }

  win.on('close', (event) => {
    // Unsaved changes: let the renderer ask Save / Don't Save / Cancel, then it calls forceClose().
    if (documentEdited && !closing) {
      event.preventDefault();
      win.webContents.send(IPC_EVENTS.closeRequested);
      return;
    }
    const maximized = win.isMaximized();
    const b = win.getNormalBounds();
    settings.set({ window: { width: b.width, height: b.height, x: b.x, y: b.y, maximized } });
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  // The window only ever shows this app. No navigation, no pop-ups.
  win.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedUrl(url)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Renderer crash: reload so the user can recover from autosave.
  win.webContents.on('render-process-gone', (_e, details) => {
    logger.error(`Renderer process gone: ${details.reason} (${details.exitCode})`);
    if (details.reason !== 'clean-exit' && !win.isDestroyed()) {
      setTimeout(() => !win.isDestroyed() && win.reload(), 300);
    }
  });

  void win.loadURL(devUrl ?? `${APP_ORIGIN}/index.html`);
  return win;
}

function configureSession(): void {
  const allowed = new Set(['media', 'midi', 'midiSysex', 'speaker-selection', 'fullscreen', 'clipboard-sanitized-write']);
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
    callback(isTrustedUrl(wc.getURL()) && allowed.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission) => {
    return Boolean(wc && isTrustedUrl(wc.getURL()) && allowed.has(permission));
  });
}

const gotLock = testMode || app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    // Double-clicking another project while the app runs: ask this window to switch to it.
    const path = projectPathFromArgs(argv);
    if (path) void openablePath(path).then((p) => p && mainWindow?.webContents.send(IPC_EVENTS.openRequest, p));
  });

  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    // An explicit quit (Exit after the renderer's own prompt, OS shutdown) must not be held up by the close prompt.
    closing = true;
    void settings.flush();
    void logger.flush();
  });

  process.on('uncaughtException', (err) => logger.error('Uncaught exception in main process', err));
  process.on('unhandledRejection', (err) => logger.error('Unhandled rejection in main process', err));

  void app.whenReady().then(async () => {
    nativeTheme.themeSource = 'dark';
    // The menu bar is drawn by the app. Without this, Electron's default menu would grab Alt and add
    // accelerators such as Ctrl+R (reload) and Ctrl+Shift+I (developer tools).
    Menu.setApplicationMenu(null);
    await settings.load();
    // Bundled content: resources/content in the installed app, apps/desktop/resources/content during development.
    const contentRoot = app.isPackaged ? join(process.resourcesPath, 'content') : join(app.getAppPath(), 'resources', 'content');
    handleAppProtocol(join(import.meta.dirname, '../renderer'), contentRoot);
    configureSession();
    registerIpc({
      getWindow: () => mainWindow,
      settings,
      logger,
      isTrustedUrl,
      testMode,
      recovery,
      takeOpenRequest: () => {
        const path = pendingOpen;
        pendingOpen = null;
        return path ? openablePath(path) : null;
      },
      setDocumentEdited: (edited) => {
        documentEdited = edited;
        mainWindow?.setDocumentEdited(edited);
      },
      forceClose: () => {
        closing = true;
        mainWindow?.close();
      },
    });
    mainWindow = createWindow();
    logger.info(`${APP_NAME} ${app.getVersion()} started on ${process.platform}/${process.arch}`);
  });
}
