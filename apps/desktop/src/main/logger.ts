import { appendFile, mkdir, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_BYTES = 1_000_000;
const KEEP = 3;

/** Rotating plain-text log. Never records audio content or personal data. */
export class Logger {
  private queue: Promise<void> = Promise.resolve();
  private readonly file: string;

  constructor(private readonly dir: string) {
    this.file = join(dir, 'app.log');
  }

  get directory(): string {
    return this.dir;
  }

  info(message: string): void {
    this.write('INFO', message);
  }
  warn(message: string): void {
    this.write('WARN', message);
  }
  error(message: string, err?: unknown): void {
    const detail = err instanceof Error ? ` :: ${err.stack ?? err.message}` : err ? ` :: ${String(err)}` : '';
    this.write('ERROR', message + detail);
  }

  private write(level: string, message: string): void {
    const line = `${new Date().toISOString()} ${level} ${message.replace(/\r?\n/g, '\n  ')}\n`;
    this.queue = this.queue
      .then(async () => {
        await mkdir(this.dir, { recursive: true });
        await this.rotateIfNeeded();
        await appendFile(this.file, line, 'utf8');
      })
      .catch(() => undefined);
  }

  private async rotateIfNeeded(): Promise<void> {
    const size = await stat(this.file).then((s) => s.size, () => 0);
    if (size < MAX_BYTES) return;
    for (let i = KEEP - 1; i >= 1; i--) {
      await rename(`${this.file}.${i}`, `${this.file}.${i + 1}`).catch(() => undefined);
    }
    await rename(this.file, `${this.file}.1`).catch(() => undefined);
  }

  flush(): Promise<void> {
    return this.queue;
  }
}
