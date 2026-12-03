import { mkdir, readFile, readdir, rename, stat, unlink } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join } from 'node:path';
import { writeFileAtomic } from './atomic';

export const PROJECT_SUBFOLDERS = ['Audio Files', 'Peaks', 'Freeze', 'Movie', 'Backups', 'Bounces'] as const;
export const MAX_BACKUPS = 10;

/** Only absolute paths to .gbrp files are accepted from the renderer. */
export function assertProjectPath(path: string): void {
  if (!isAbsolute(path) || extname(path).toLowerCase() !== '.gbrp' || path.includes('\0')) {
    throw new Error('Not a project file path');
  }
}

/**
 * A project is a folder "My Song/" holding "My Song.gbrp". When the user picks
 * "C:\Music\My Song.gbrp" in the save dialog, this returns
 * "C:\Music\My Song\My Song.gbrp" (unless the chosen file already sits in a
 * folder of the same name).
 */
export function projectManifestPath(chosen: string): string {
  const name = basename(chosen, extname(chosen));
  const parent = dirname(chosen);
  if (basename(parent) === name) return join(parent, `${name}.gbrp`);
  return join(parent, name, `${name}.gbrp`);
}

export async function ensureProjectFolders(manifest: string): Promise<void> {
  const root = dirname(manifest);
  await mkdir(root, { recursive: true });
  for (const sub of PROJECT_SUBFOLDERS) await mkdir(join(root, sub), { recursive: true });
}

export async function writeProject(manifest: string, json: string): Promise<{ modified: string }> {
  assertProjectPath(manifest);
  await ensureProjectFolders(manifest);
  await writeFileAtomic(manifest, json);
  return { modified: (await stat(manifest)).mtime.toISOString() };
}

export async function readProject(manifest: string): Promise<string> {
  assertProjectPath(manifest);
  return readFile(manifest, 'utf8');
}

function stamp(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}-${p(date.getMinutes())}-${p(date.getSeconds())}`;
}

export interface BackupInfo {
  path: string;
  name: string;
  date: string;
}

/** Writes Backups/<Name> <timestamp>.gbrp and keeps only the newest ten. */
export async function writeBackup(manifest: string, json: string, now = new Date()): Promise<BackupInfo> {
  assertProjectPath(manifest);
  const name = basename(manifest, '.gbrp');
  const dir = join(dirname(manifest), 'Backups');
  await mkdir(dir, { recursive: true });
  const file = join(dir, `${name} ${stamp(now)}.gbrp`);
  await writeFileAtomic(file, json);
  const all = await listBackups(manifest);
  for (const old of all.slice(MAX_BACKUPS)) await unlink(old.path).catch(() => undefined);
  return { path: file, name: basename(file, '.gbrp'), date: now.toISOString() };
}

/** Backups for a project, newest first. */
export async function listBackups(manifest: string): Promise<BackupInfo[]> {
  assertProjectPath(manifest);
  const dir = join(dirname(manifest), 'Backups');
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return [];
  }
  const out: BackupInfo[] = [];
  for (const f of files) {
    if (extname(f).toLowerCase() !== '.gbrp') continue;
    const path = join(dir, f);
    const info = await stat(path).catch(() => null);
    if (info?.isFile()) out.push({ path, name: basename(f, '.gbrp'), date: info.mtime.toISOString() });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.name.localeCompare(a.name));
}

export interface RecoveryRecord {
  json: string;
  /** Where the project was saved, or null for an untitled project. */
  savedPath: string | null;
  /** Media folder of an untitled project. */
  mediaRoot?: string | null;
  date: string;
}

/** Crash recovery: the newest autosave of the open project, kept in the user-data folder. */
export class RecoveryStore {
  private readonly file: string;
  constructor(dir: string) {
    this.file = join(dir, 'Recovery', 'session.json');
  }

  async write(json: string, savedPath: string | null, mediaRoot: string | null = null): Promise<void> {
    const record: RecoveryRecord = { json, savedPath, mediaRoot, date: new Date().toISOString() };
    await writeFileAtomic(this.file, JSON.stringify(record));
  }

  async read(): Promise<RecoveryRecord | null> {
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8')) as RecoveryRecord;
      return typeof raw.json === 'string' ? raw : null;
    } catch {
      return null;
    }
  }

  async clear(): Promise<void> {
    await unlink(this.file).catch(() => undefined);
  }

  /** Moves a damaged recovery file aside instead of offering it forever. */
  async quarantine(): Promise<void> {
    await rename(this.file, `${this.file}.bad`).catch(() => undefined);
  }
}
