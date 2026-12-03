import { mkdtempSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_BACKUPS, RecoveryStore, assertProjectPath, listBackups, projectManifestPath, readProject, writeBackup, writeProject } from './project-files';

const dir = () => mkdtempSync(join(tmpdir(), 'gbr-files-'));

describe('project files', () => {
  it('puts the manifest inside a folder named after the project', () => {
    expect(projectManifestPath(join('/music', 'My Song.gbrp'))).toBe(join('/music', 'My Song', 'My Song.gbrp'));
    expect(projectManifestPath(join('/music', 'My Song', 'My Song.gbrp'))).toBe(join('/music', 'My Song', 'My Song.gbrp'));
  });

  it('accepts only absolute .gbrp paths', () => {
    expect(() => assertProjectPath('relative.gbrp')).toThrow();
    expect(() => assertProjectPath(join(tmpdir(), 'evil.exe'))).toThrow();
    expect(() => assertProjectPath(join(tmpdir(), 'ok.gbrp'))).not.toThrow();
  });

  it('writes the folder layout and reads the manifest back', async () => {
    const manifest = join(dir(), 'Song', 'Song.gbrp');
    await writeProject(manifest, '{"a":1}');
    expect(await readProject(manifest)).toBe('{"a":1}');
    const folder = readdirSync(join(manifest, '..')).sort();
    expect(folder).toEqual(['Audio Files', 'Backups', 'Bounces', 'Freeze', 'Movie', 'Peaks', 'Song.gbrp']);
  });

  it('keeps the ten newest backups, newest first', async () => {
    const manifest = join(dir(), 'Song', 'Song.gbrp');
    await writeProject(manifest, '{}');
    for (let i = 0; i < 13; i++) await writeBackup(manifest, `{"v":${i}}`, new Date(2026, 11, 1, 14, 0, i));
    const backups = await listBackups(manifest);
    expect(backups).toHaveLength(MAX_BACKUPS);
    expect(readFileSync(backups[0]!.path, 'utf8')).toBe('{"v":12}');
    expect(backups[0]!.name).toBe('Song 2026-12-01 14-00-12');
  });

  it('stores, reads and clears crash recovery data', async () => {
    const store = new RecoveryStore(dir());
    expect(await store.read()).toBeNull();
    await store.write('{"x":1}', null);
    expect(await store.read()).toMatchObject({ json: '{"x":1}', savedPath: null });
    await store.clear();
    expect(await store.read()).toBeNull();
  });

  it('never leaves temporary files after a save', async () => {
    const root = dir();
    const manifest = join(root, 'S', 'S.gbrp');
    await writeProject(manifest, '{}');
    await writeProject(manifest, '{"b":2}');
    expect(readdirSync(join(root, 'S')).filter((f) => f.endsWith('.tmp'))).toEqual([]);
    expect(existsSync(manifest)).toBe(true);
  });
});
