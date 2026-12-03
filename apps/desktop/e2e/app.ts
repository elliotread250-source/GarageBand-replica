import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type ElectronApplication, type Page, _electron as electron } from '@playwright/test';

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
  userData: string;
}

/** Starts the built app against a throwaway profile so tests never touch real settings. */
export async function launchApp(userData = mkdtempSync(join(tmpdir(), 'gbr-e2e-')), extraEnv: Record<string, string> = {}): Promise<LaunchedApp> {
  const appDir = join(import.meta.dirname, '..');
  const args = ['.'];
  if (process.platform === 'linux') args.push('--no-sandbox', '--disable-gpu');
  const env: Record<string, string> = { GBR_TEST: '1', GBR_USER_DATA: userData, ...extraEnv };
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== 'ELECTRON_RENDERER_URL' && k !== 'NODE_OPTIONS') env[k] ??= v;
  }
  const app = await electron.launch({ args, cwd: appDir, env });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="project-chooser"]');
  return { app, page, userData };
}

/**
 * Picks the Empty Project template. The New Track dialog opens; by default one
 * Software Instrument track is created so live playing has a target.
 */
export async function openEmptyProject(page: Page, options: { track?: boolean } = {}): Promise<void> {
  await page.click('[data-template="empty"]');
  await page.click('[data-testid="chooser-choose"]');
  await page.waitForSelector('[data-testid="tracks-area"]');
  await page.waitForSelector('[data-testid="new-track-dialog"]');
  if (options.track === false) await page.keyboard.press('Escape');
  else await page.click('[data-testid="new-track-create"]');
  await page.waitForSelector('[data-testid="new-track-dialog"]', { state: 'detached' });
}

/** Makes the next native Save dialog in the main process return `path` (dialogs cannot be clicked in tests). */
export async function stubSaveDialog(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(({ dialog }, p) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: p })) as unknown as typeof dialog.showSaveDialog;
  }, path);
}

export async function stubOpenDialog(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as unknown as typeof dialog.showOpenDialog;
  }, path);
}

export interface TestRegion {
  id: string;
  kind: string;
  name: string;
  start: number;
  length: number;
  loopLength: number;
  offset: number;
  mute: boolean;
  notes?: { tick: number; pitch: number }[];
}

export interface TestDoc {
  meta: { name: string };
  tempo: { bpm: number }[];
  key: { root: number; mode: string };
  timeSignature: { numerator: number; denominator: number };
  tracks: {
    id: string;
    type: string;
    name: string;
    mute: boolean;
    solo: boolean;
    volumeDb: number;
    pan: number;
    echoSend: number;
    reverbSend: number;
    regions: TestRegion[];
    patch: { patchId: string; name: string; smart: Record<string, number>; instrument: { typeId: string; state: Record<string, number> } | null; effects: { typeId: string; state: Record<string, number>; bypass?: boolean }[] };
  }[];
  ui: { selectedTrackId: string | null; zoom: number };
}

/** Shape of the handle the app exposes on `window.__gbrTest` in test mode. */
export interface TestHandle {
  audio: {
    getStatus(): string;
    transport(field: string): number;
    getLatency(): { baseMs: number; outputMs: number; totalMs: number; sampleRate: number };
    setTempo(bpm: number): void;
    shared: { readMeter(slot: number, out: number[]): void; transport: Float64Array };
  };
  useLiveNotes: { getState(): { held: Record<number, number> } };
  useTransport: { getState(): Record<string, unknown> };
  useProject: { getState(): { doc: TestDoc; revision: number; savedRevision: number; path: string | null } };
  useSelection: { getState(): { regions: string[]; set(ids: string[]): void } };
  useSoundLibrary: { getState(): { gm: string; gmPresets: number } };
  addNotes(trackIndex: number, start: number, length: number, notes: { tick: number; length: number; pitch: number; velocity: number }[]): string | null;
  useLesson: {
    getState(): {
      mode: string;
      chapter: number;
      step: number;
      view: string;
      speed: number;
      notes: { id: string; tick: number; pitch: number }[];
      scoring: { percent: number; counts: Record<'correct' | 'timing' | 'wrong' | 'missed', number>; done: boolean; bars: (number | null)[] } | null;
    };
  };
  liveNoteOn(note: number, velocity: number): void;
  noteOns(trackIndex: number): number[];
  liveNoteOff(note: number): void;
  useUi: { getState(): { settings: { lessons: { history: Record<string, unknown[]>; mySongs: { id: string; title: string }[] } } | null } };
}

declare global {
  interface Window {
    __gbrTest: TestHandle;
  }
}
