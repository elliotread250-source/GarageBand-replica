import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { unzipStore } from '@gbr/shared';

/**
 * Opens a project archive (.gbrz): extracts it under Music/GarageBand Replica/Archives/<name> (a new folder each
 * time, never over existing work) and returns the project file inside.
 */
export async function extractArchive(archivePath: string, musicFolder: string): Promise<string> {
  const files = unzipStore(new Uint8Array(await readFile(archivePath)));
  const manifest = files.find((f) => /\.gbrp$/i.test(f.name) && !f.name.includes('/Audio Files/'));
  if (!manifest) throw new Error('The archive holds no project');
  const name = basename(archivePath).replace(/\.gbrz$/i, '').replace(/[<>:"/\\|?*]/g, '_') || 'Archive';
  const root = join(musicFolder, 'GarageBand Replica', 'Archives');
  let target = join(root, name);
  for (let n = 2; await exists(target); n++) target = join(root, `${name} ${n}`);
  const prefix = manifest.name.includes('/') ? manifest.name.slice(0, manifest.name.lastIndexOf('/') + 1) : '';
  for (const f of files) {
    if (!f.name.startsWith(prefix) || f.name.endsWith('/')) continue;
    const rel = f.name.slice(prefix.length);
    // Never write outside the target folder.
    if (rel.split('/').some((part) => part === '..' || part === '') || /^[a-zA-Z]:/.test(rel)) continue;
    const dest = join(target, ...rel.split('/'));
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, f.data);
  }
  const project = join(target, manifest.name.slice(prefix.length));
  // The project file is named after its folder.
  const renamed = join(target, `${basename(target)}.gbrp`);
  if (project !== renamed) await writeFile(renamed, await readFile(project));
  return renamed;
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}
