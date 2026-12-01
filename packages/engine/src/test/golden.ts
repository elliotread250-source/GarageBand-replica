import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Fingerprint, compareFingerprints, fingerprint } from '../analysis';
import type { RenderResult } from '../offline';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'golden');

/**
 * Compares a render with its stored reference fingerprint. Run the tests with
 * UPDATE_GOLDEN=1 to (re)write references after an intentional sound change.
 * A missing reference fails in CI and is created locally.
 */
export function checkGolden(name: string, render: RenderResult, toleranceDb = 1): string[] {
  const file = join(dir, `${name}.json`);
  const actual = fingerprint(render.left, render.right, render.sampleRate);
  const update = process.env.UPDATE_GOLDEN === '1';
  if (update || !existsSync(file)) {
    if (!update && process.env.CI) return [`golden reference ${name}.json is missing`];
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, `${JSON.stringify(actual)}\n`);
    return [];
  }
  const expected = JSON.parse(readFileSync(file, 'utf8')) as Fingerprint;
  return compareFingerprints(actual, expected, toleranceDb);
}
