import { type Draft, type Patch, applyPatches, enablePatches, produceWithPatches } from 'immer';
import type { Project } from './schema';

enablePatches();

export interface HistoryEntry {
  label: string;
  patches: Patch[];
  inverse: Patch[];
  /** Consecutive entries with the same key within the coalesce window merge into one undo step. */
  coalesceKey?: string;
  time: number;
}

export interface ApplyOptions {
  /** Merge with the previous step if it has the same key (one undo per fader gesture). */
  coalesce?: string;
  /** View changes (zoom, scroll, selected track): saved with the project, but not undoable and not "edited". */
  silent?: boolean;
}

const COALESCE_MS = 1500;

/**
 * Unlimited undo/redo built on Immer patches. Every change is a named command;
 * undo replays the inverse patches. The document is immutable, so the UI can
 * compare references to find what changed.
 */
export class History {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  /** Increases on every change that affects the saved file. */
  revision = 0;

  constructor(public doc: Project) {}

  apply<T>(label: string, recipe: (draft: Draft<Project>) => T, options: ApplyOptions = {}): T {
    let result: T | undefined;
    const [next, patches, inverse] = produceWithPatches(this.doc, (draft) => {
      result = recipe(draft);
    });
    if (patches.length === 0) return result as T;
    this.doc = next;
    if (options.silent) return result as T;
    this.revision++;
    const now = Date.now();
    const last = this.undoStack[this.undoStack.length - 1];
    if (options.coalesce && last && last.coalesceKey === options.coalesce && now - last.time < COALESCE_MS && this.redoStack.length === 0) {
      last.patches = [...last.patches, ...patches];
      last.inverse = [...inverse, ...last.inverse];
      last.time = now;
    } else {
      this.undoStack.push({ label, patches, inverse, coalesceKey: options.coalesce, time: now });
    }
    this.redoStack = [];
    return result as T;
  }

  /** Ends the current coalescing gesture so the next change starts a new undo step. */
  endGesture(): void {
    const last = this.undoStack[this.undoStack.length - 1];
    if (last) last.coalesceKey = undefined;
  }

  get undoLabel(): string | null {
    return this.undoStack[this.undoStack.length - 1]?.label ?? null;
  }

  get redoLabel(): string | null {
    return this.redoStack[this.redoStack.length - 1]?.label ?? null;
  }

  undo(): boolean {
    const entry = this.undoStack.pop();
    if (!entry) return false;
    this.doc = applyPatches(this.doc, entry.inverse);
    this.redoStack.push(entry);
    this.revision++;
    return true;
  }

  redo(): boolean {
    const entry = this.redoStack.pop();
    if (!entry) return false;
    this.doc = applyPatches(this.doc, entry.patches);
    entry.coalesceKey = undefined;
    this.undoStack.push(entry);
    this.revision++;
    return true;
  }

  /** Replaces the document and forgets all history (open, revert, new). */
  reset(doc: Project): void {
    this.doc = doc;
    this.undoStack = [];
    this.redoStack = [];
    this.revision = 0;
  }

  get depth(): number {
    return this.undoStack.length;
  }
}
