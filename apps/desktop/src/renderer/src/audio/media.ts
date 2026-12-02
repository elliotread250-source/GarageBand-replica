import type { Project } from '@gbr/model';
import { useProject } from '../state/project';

/**
 * Where the open project's media lives: the saved project's folder, or a private
 * folder for an untitled project (created the first time something is recorded or
 * imported, and copied into the project folder on its first save).
 */
let untitledRoot: string | null = null;

export function folderOf(manifestPath: string): string {
  return manifestPath.replace(/[\\/][^\\/]*$/, '');
}

export function mediaRoot(): string | null {
  const path = useProject.getState().path;
  return path ? folderOf(path) : untitledRoot;
}

export async function ensureMediaRoot(): Promise<string> {
  const root = mediaRoot();
  if (root) return root;
  untitledRoot = await window.gbr.media.createUntitledRoot();
  return untitledRoot;
}

/** The untitled project's media folder, for crash recovery (null once saved or when none was needed). */
export function untitledMediaRoot(): string | null {
  return useProject.getState().path ? null : untitledRoot;
}

/** A new or opened project starts without an untitled media folder; recovery restores one. */
export function resetUntitledRoot(root: string | null = null): void {
  untitledRoot = root;
}

/** Every media file the project refers to, as "Audio Files/<name>" paths. */
export function referencedMedia(doc: Project): string[] {
  const files = new Set<string>();
  for (const track of doc.tracks) {
    for (const r of track.regions) {
      if (r.kind !== 'audio') continue;
      files.add(r.fileId);
      for (const take of r.takes ?? []) files.add(take.fileId);
    }
  }
  const out = [...files].map((f) => `Audio Files/${f}`);
  // Freeze renders travel too, so frozen tracks stay frozen after Save As.
  for (const track of doc.tracks) if (track.freeze) out.push(track.freeze.fileId);
  // The movie travels with the project too.
  if (doc.globals.movie) out.push(`Movie/${doc.globals.movie.fileId}`);
  return out;
}

/** Before saving to `manifestPath`: copies media from the current folder if the project is moving. */
export async function carryMediaTo(manifestPath: string, doc: Project): Promise<void> {
  const from = mediaRoot();
  const to = folderOf(manifestPath);
  if (!from || from === to) return;
  const rels = referencedMedia(doc);
  if (rels.length > 0) await window.gbr.media.copy(from, to, rels);
}
