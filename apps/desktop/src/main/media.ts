import { randomUUID } from 'node:crypto';
import { type FileHandle, copyFile, mkdir, open, readFile, readdir, statfs } from 'node:fs/promises';
import { isAbsolute, join, normalize } from 'node:path';
import { writeFileAtomic } from './atomic';

/** Folders inside a project (or untitled-project) folder that hold media. */
export const MEDIA_FOLDERS = ['Audio Files', 'Peaks', 'Freeze', 'Movie'] as const;

/** Validates a media root (absolute folder) and a "Folder/file" path inside it, and returns the full path. */
export function mediaPath(root: string, rel: string): string {
  if (!isAbsolute(root) || normalize(root).split(/[\\/]/).includes('..')) throw new Error('Media root must be an absolute folder');
  const parts = rel.split('/');
  if (parts.length !== 2) throw new Error('Media path must be Folder/file');
  const [folder, file] = parts as [string, string];
  if (!(MEDIA_FOLDERS as readonly string[]).includes(folder)) throw new Error(`Unknown media folder ${folder}`);
  if (!file || file === '.' || file === '..' || /[\\/:*?"<>|\0]/.test(file) || file.length > 200) throw new Error('Invalid media file name');
  return join(root, folder, file);
}

/** A folder for the media of a project that has not been saved yet. */
export async function createUntitledRoot(userData: string): Promise<string> {
  const root = join(userData, 'Untitled Projects', randomUUID());
  for (const folder of MEDIA_FOLDERS) await mkdir(join(root, folder), { recursive: true });
  return root;
}

export async function readMedia(root: string, rel: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(mediaPath(root, rel)));
}

export async function writeMedia(root: string, rel: string, bytes: Uint8Array): Promise<void> {
  await writeFileAtomic(mediaPath(root, rel), bytes);
}

export async function listMedia(root: string, folder: string): Promise<string[]> {
  if (!(MEDIA_FOLDERS as readonly string[]).includes(folder)) throw new Error(`Unknown media folder ${folder}`);
  try {
    return (await readdir(join(root, folder))).filter((f) => !f.endsWith('.tmp'));
  } catch {
    return [];
  }
}

/** Copies media into another project folder (Save As, first save of an untitled project). Existing files are kept. */
export async function copyMedia(fromRoot: string, toRoot: string, rels: string[]): Promise<void> {
  for (const rel of rels) {
    const from = mediaPath(fromRoot, rel);
    const to = mediaPath(toRoot, rel);
    if (from === to) continue;
    await mkdir(join(to, '..'), { recursive: true });
    await copyFile(from, to).catch(async (err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return; // missing media is reported when the project plays
      throw err;
    });
  }
}

export async function freeSpace(root: string): Promise<number> {
  try {
    const s = await statfs(root);
    return s.bavail * s.bsize;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/**
 * WAV files written while recording. The header is rewritten every couple of seconds,
 * so after a crash the file holds everything up to the last update.
 */
interface Recording {
  handle: FileHandle;
  channels: number;
  sampleRate: number;
  bitDepth: 16 | 24;
  frames: number;
  lastHeader: number;
  seed: number;
}

export class RecordingWriter {
  private readonly open = new Map<number, Recording>();
  private next = 1;

  async start(root: string, rel: string, channels: number, sampleRate: number, bitDepth: 16 | 24): Promise<number> {
    const file = mediaPath(root, rel);
    await mkdir(join(file, '..'), { recursive: true });
    const handle = await open(file, 'w');
    const rec: Recording = { handle, channels, sampleRate, bitDepth, frames: 0, lastHeader: 0, seed: 0x2545f491 };
    await handle.write(wavHeader(rec), 0, 44, 0);
    const id = this.next++;
    this.open.set(id, rec);
    return id;
  }

  /** Appends interleaved float samples. */
  async append(id: number, samples: Float32Array): Promise<void> {
    const rec = this.open.get(id);
    if (!rec) throw new Error('No such recording');
    const bytesPer = rec.bitDepth / 8;
    const out = Buffer.alloc(samples.length * bytesPer);
    for (let i = 0; i < samples.length; i++) {
      let v = samples[i]!;
      if (!Number.isFinite(v)) v = 0;
      if (rec.bitDepth === 16) {
        // TPDF dither for 16-bit.
        rec.seed ^= rec.seed << 13;
        rec.seed ^= rec.seed >>> 17;
        rec.seed ^= rec.seed << 5;
        const r1 = (rec.seed >>> 0) / 4294967296;
        rec.seed ^= rec.seed << 13;
        rec.seed ^= rec.seed >>> 17;
        rec.seed ^= rec.seed << 5;
        const r2 = (rec.seed >>> 0) / 4294967296;
        const q = Math.max(-32768, Math.min(32767, Math.round(v * 32767 + r1 - r2)));
        out.writeInt16LE(q, i * 2);
      } else {
        const q = Math.max(-8388608, Math.min(8388607, Math.round(v * 8388607)));
        out.writeIntLE(q, i * 3, 3);
      }
    }
    await rec.handle.write(out, 0, out.length, 44 + rec.frames * rec.channels * bytesPer);
    rec.frames += samples.length / rec.channels;
    if (rec.frames - rec.lastHeader >= rec.sampleRate * 2) {
      rec.lastHeader = rec.frames;
      await rec.handle.write(wavHeader(rec), 0, 44, 0);
      await rec.handle.datasync();
    }
  }

  async finish(id: number): Promise<{ frames: number }> {
    const rec = this.open.get(id);
    if (!rec) throw new Error('No such recording');
    this.open.delete(id);
    await rec.handle.write(wavHeader(rec), 0, 44, 0);
    await rec.handle.sync();
    await rec.handle.close();
    return { frames: rec.frames };
  }

  async closeAll(): Promise<void> {
    for (const id of [...this.open.keys()]) await this.finish(id).catch(() => undefined);
  }
}

function wavHeader(rec: Pick<Recording, 'channels' | 'sampleRate' | 'bitDepth' | 'frames'>): Buffer {
  const bytesPer = rec.bitDepth / 8;
  const dataBytes = rec.frames * rec.channels * bytesPer;
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + dataBytes, 4);
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(rec.channels, 22);
  h.writeUInt32LE(rec.sampleRate, 24);
  h.writeUInt32LE(rec.sampleRate * rec.channels * bytesPer, 28);
  h.writeUInt16LE(rec.channels * bytesPer, 32);
  h.writeUInt16LE(rec.bitDepth, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(dataBytes, 40);
  return h;
}
