#!/usr/bin/env node
/**
 * Builds the Windows installer and portable zip on Linux, with no Wine and no Windows runner.
 *
 * electron-builder normally runs the NSIS uninstaller generator under Wine to get the uninstaller. It also
 * has a pure JavaScript reader that pulls the uninstaller out of the generator file (its macOS Catalina
 * path); this script turns that path on, so the build needs nothing but Node. Use it when GitHub Actions is
 * unavailable. The Windows CI job stays the reference build: it also runs the tests and the install smoke
 * test on real Windows.
 *
 *   pnpm build && node tools/fetch-soundfont.mjs && node tools/package-win-linux.mjs [--arm64]
 *
 * Output: apps/desktop/release/GarageBand-Replica-Setup-<version>.exe (x64, or x64 + arm64 with --arm64).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'desktop');
const both = process.argv.includes('--arm64');

// electron-builder merges arrays from a config object into the file's, so the x64-only variant is a copy
// of electron-builder.yml with the architecture lists cut down (paths in it resolve against appDir).
const yml = readFileSync(join(appDir, 'electron-builder.yml'), 'utf8');
const trimmed = both ? yml : yml.replaceAll('arch: [x64, arm64]', 'arch: [x64]');
if (!both && trimmed === yml) throw new Error('electron-builder.yml no longer lists "arch: [x64, arm64]"; update this script.');
const tmp = mkdtempSync(join(tmpdir(), 'gbr-win-'));
const config = join(tmp, 'electron-builder.yml');
writeFileSync(config, trimmed);

const fromApp = createRequire(join(appDir, 'package.json'));
const fromBuilder = createRequire(fromApp.resolve('electron-builder'));
const lib = dirname(fromBuilder.resolve('app-builder-lib/package.json'));
fromBuilder(join(lib, 'out', 'util', 'macosVersion.js')).isMacOsCatalina = () => true;
const { build, Platform } = fromBuilder('electron-builder');

try {
  const files = await build({ projectDir: appDir, config, publish: 'never', targets: Platform.WINDOWS.createTarget() });
  console.log(files.map((f) => `built ${f}`).join('\n'));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
