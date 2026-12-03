import { readFile } from 'node:fs/promises';
import { applySettingsPatch, parseSettings, type Settings } from '@gbr/shared';
import { writeFileAtomic } from './atomic';

type Listener = (settings: Settings) => void;

export class SettingsStore {
  private current: Settings = parseSettings(undefined);
  private listeners = new Set<Listener>();
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly file: string) {}

  async load(): Promise<Settings> {
    try {
      this.current = parseSettings(JSON.parse(await readFile(this.file, 'utf8')));
    } catch {
      this.current = parseSettings(undefined);
    }
    return this.current;
  }

  get(): Settings {
    return this.current;
  }

  set(patch: unknown): Settings {
    this.current = applySettingsPatch(this.current, patch);
    const snapshot = JSON.stringify(this.current, null, 2);
    this.writing = this.writing.then(() => writeFileAtomic(this.file, snapshot)).catch(() => undefined);
    for (const l of this.listeners) l(this.current);
    return this.current;
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  flush(): Promise<void> {
    return this.writing;
  }
}
