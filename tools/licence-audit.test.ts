import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs tool without type declarations
import { checkPackageLicences, findApplePaths, findUndeclaredAssets } from './licence-audit.mjs';

describe('licence audit', () => {
  it('flags Apple-looking paths', () => {
    expect(findApplePaths(['content/Apple Loops/Beat 01.caf', 'x/My Song.band/projectData', 'src/a.ts'])).toHaveLength(2);
    expect(findApplePaths(['apps/desktop/src/main/index.ts', 'packages/content/patches/piano/concert-grand.json'])).toEqual([]);
  });
  it('requires every binary asset to be declared with an allowed licence', () => {
    const manifest = { assets: [
      { path: 'a/icon.png', licence: 'Original' },
      { path: 'a/font.woff2', licence: 'OFL-1.1', source: 'https://example.org/font' },
      { path: 'a/bad.wav', licence: 'Proprietary', source: 'https://example.org' },
      { path: 'a/nosource.sf2', licence: 'MIT' },
    ] };
    const problems = findUndeclaredAssets(['a/icon.png', 'a/font.woff2', 'a/bad.wav', 'a/nosource.sf2', 'a/unknown.wav', 'a/code.ts'], manifest);
    expect(problems).toHaveLength(3);
    expect(problems.join('\n')).toContain('a/unknown.wav: not declared');
    expect(problems.join('\n')).toContain('a/bad.wav: licence "Proprietary"');
    expect(problems.join('\n')).toContain('a/nosource.sf2: third-party asset needs a source URL');
  });
  it('accepts the bundled runtime packages', () => {
    expect(checkPackageLicences(process.cwd())).toEqual([]);
  });
});
