import { History, type Project, createProject } from '@gbr/model';
import type { Draft } from 'immer';
import { create } from 'zustand';

interface ProjectState {
  doc: Project;
  /** Increases with every undoable change; compared with savedRevision for the "Edited" state. */
  revision: number;
  savedRevision: number;
  /** Manifest path on disk, or null for an untitled project. */
  path: string | null;
  undoLabel: string | null;
  redoLabel: string | null;
}

/** The open project. All edits go through `edit()` so they are undoable and the UI updates by reference. */
export const history = new History(createProject());

export const useProject = create<ProjectState>(() => ({
  doc: history.doc,
  revision: 0,
  savedRevision: 0,
  path: null,
  undoLabel: null,
  redoLabel: null,
}));

function publish(): void {
  useProject.setState({ doc: history.doc, revision: history.revision, undoLabel: history.undoLabel, redoLabel: history.redoLabel });
}

export interface EditOptions {
  coalesce?: string;
  silent?: boolean;
}

/** Applies a named, undoable change. Returns whatever the recipe returns. */
export function edit<T>(label: string, recipe: (draft: Draft<Project>) => T, options?: EditOptions): T {
  const result = history.apply(label, recipe, options);
  publish();
  return result;
}

/** A change to view state (zoom, scroll, selected track): saved, not undoable, not an edit. */
export function view(recipe: (draft: Draft<Project>) => void): void {
  history.apply('', recipe, { silent: true });
  if (history.doc !== useProject.getState().doc) useProject.setState({ doc: history.doc });
}

export function undo(): void {
  if (history.undo()) publish();
}

export function redo(): void {
  if (history.redo()) publish();
}

export function endGesture(): void {
  history.endGesture();
}

/** Replaces the open project (new, open, revert, recover). */
export function loadDocument(doc: Project, path: string | null, edited = false): void {
  history.reset(doc);
  useProject.setState({ doc, revision: edited ? 1 : 0, savedRevision: 0, path, undoLabel: null, redoLabel: null });
  if (edited) history.revision = 1;
}

export function markSaved(path: string): void {
  useProject.setState((s) => ({ savedRevision: s.revision, path }));
}

export function isEdited(): boolean {
  const s = useProject.getState();
  return s.revision !== s.savedRevision;
}

export function projectName(): string {
  return useProject.getState().doc.meta.name;
}
