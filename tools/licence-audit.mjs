// Licence audit. Fails the build when:
//  1. a file in the repo looks like it came from an Apple product,
//  2. a binary asset (audio, SoundFont, font, image) is not declared in
//     packages/content/ASSETS.json with a source and a permissive licence,
//  3. an npm package that ships inside the app has a licence outside the allowlist.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const APPLE_PATH_PATTERNS = [
  /\.band(\/|$)/i, /\.logicx(\/|$)/i, /\.caf$/i, /\.exs$/i, /\.patch$/i, /\.cst$/i, /\.pst$/i, /\.aupreset$/i,
  /apple[ _-]?loops/i, /garageband\.app/i, /logic pro/i, /\.component(\/|$)/i, /SF-?Pro|SanFrancisco|SFNS/i,
];
export const ASSET_EXTENSIONS = new Set([
  '.wav', '.aif', '.aiff', '.flac', '.mp3', '.ogg', '.m4a', '.sf2', '.sfz', '.ttf', '.otf', '.woff', '.woff2',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.mp4', '.mov', '.webm', '.mid', '.midi',
]);
export const ALLOWED_ASSET_LICENCES = new Set(['Original', 'CC0-1.0', 'MIT', 'OFL-1.1', 'CC-BY-4.0', 'CC-BY-3.0', 'Apache-2.0', 'BSD-3-Clause', 'Public-Domain']);
export const ALLOWED_PACKAGE_LICENCES = /^(MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|0BSD|CC0-1\.0|Unlicense|BlueOak-1\.0\.0|MPL-2\.0|Python-2\.0|LGPL-[\d.]+(-or-later|-only)?)$/;
/** Packages bundled into the shipped app (everything else is build tooling). */
export const BUNDLED_PACKAGES = ['react', 'react-dom', 'scheduler', 'zustand', 'immer', 'zod', 'electron', '@breezystack/lamejs'];

export function findApplePaths(files) {
  return files.filter((f) => APPLE_PATH_PATTERNS.some((p) => p.test(f)));
}

export function findUndeclaredAssets(files, manifest) {
  const declared = new Map(manifest.assets.map((a) => [a.path, a]));
  const problems = [];
  for (const f of files) {
    if (!ASSET_EXTENSIONS.has(extname(f).toLowerCase())) continue;
    const entry = declared.get(f);
    if (!entry) problems.push(`${f}: not declared in packages/content/ASSETS.json`);
    else if (!ALLOWED_ASSET_LICENCES.has(entry.licence)) problems.push(`${f}: licence "${entry.licence}" is not on the allowlist`);
    else if (entry.licence !== 'Original' && !entry.source) problems.push(`${f}: third-party asset needs a source URL`);
  }
  return problems;
}

export function checkPackageLicences(rootDir, names = BUNDLED_PACKAGES) {
  const problems = [];
  for (const name of names) {
    const file = join(rootDir, 'node_modules', name, 'package.json');
    if (!existsSync(file)) continue;
    const licence = JSON.parse(readFileSync(file, 'utf8')).license;
    if (typeof licence !== 'string' || !ALLOWED_PACKAGE_LICENCES.test(licence)) problems.push(`${name}: licence "${licence}" is not on the allowlist`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
    .split('\n').filter(Boolean);
  const manifest = JSON.parse(readFileSync(join(root, 'packages', 'content', 'ASSETS.json'), 'utf8'));
  const notices = readFileSync(join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  const problems = [
    ...findApplePaths(files).map((f) => `${f}: path looks like Apple content`),
    ...findUndeclaredAssets(files, manifest),
    ...checkPackageLicences(root),
    ...manifest.assets.filter((a) => a.licence !== 'Original' && !notices.includes(a.path)).map((a) => `${a.path}: missing from THIRD_PARTY_NOTICES.md`),
    ...(manifest.downloaded ?? []).filter((a) => !ALLOWED_ASSET_LICENCES.has(a.licence) || !a.source || !notices.includes(a.notice)).map((a) => `${a.path}: downloaded asset needs an allowed licence, a source and a notice entry`),
    ...BUNDLED_PACKAGES.filter((n) => !notices.includes(`\`${n}\``)).map((n) => `${n}: bundled package missing from THIRD_PARTY_NOTICES.md`),
  ];
  if (problems.length > 0) {
    console.error(`Licence audit failed (${problems.length}):\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`Licence audit passed: ${files.length} files checked, ${manifest.assets.length} declared assets, no Apple content.`);
}
