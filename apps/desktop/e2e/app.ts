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
export async function launchApp(userData = mkdtempSync(join(tmpdir(), 'gbr-e2e-'))): Promise<LaunchedApp> {
  const appDir = join(import.meta.dirname, '..');
  const args = ['.'];
  if (process.platform === 'linux') args.push('--no-sandbox', '--disable-gpu');
  const env: Record<string, string> = { GBR_TEST: '1', GBR_USER_DATA: userData };
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== 'ELECTRON_RENDERER_URL' && k !== 'NODE_OPTIONS') env[k] ??= v;
  }
  const app = await electron.launch({ args, cwd: appDir, env });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="project-chooser"]');
  return { app, page, userData };
}

/** Picks the Empty Project template and waits for the studio window. */
export async function openEmptyProject(page: Page): Promise<void> {
  await page.click('[data-template="empty"]');
  await page.click('[data-testid="chooser-choose"]');
  await page.waitForSelector('[data-testid="tracks-area"]');
}
