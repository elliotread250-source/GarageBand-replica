import { type Project, SCHEMA_VERSION, projectSchema } from './schema';

export class NewerVersionError extends Error {
  constructor(readonly fileVersion: number) {
    super('This project was made with a newer version of the app.');
  }
}

export class InvalidProjectError extends Error {
  constructor(readonly details: string) {
    super(`This project file is damaged or not a project: ${details}`);
  }
}

/**
 * Forward migrations: index i upgrades schema version i+1 to i+2. Each step
 * takes and returns plain JSON. Add a step whenever SCHEMA_VERSION goes up.
 */
const MIGRATIONS: ((raw: Record<string, unknown>) => Record<string, unknown>)[] = [];

export function migrate(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new InvalidProjectError('not a JSON object');
  let doc = raw as Record<string, unknown>;
  const version = doc.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new InvalidProjectError('missing schema version');
  if (version > SCHEMA_VERSION) throw new NewerVersionError(version);
  for (let v = version; v < SCHEMA_VERSION; v++) {
    const step = MIGRATIONS[v - 1];
    if (!step) throw new InvalidProjectError(`no migration from version ${v}`);
    doc = { ...step(doc), schemaVersion: v + 1 };
  }
  return doc;
}

/** Parses and validates a .gbrp manifest. Throws NewerVersionError or InvalidProjectError. */
export function parseProject(json: string): Project {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new InvalidProjectError('not valid JSON');
  }
  const result = projectSchema.safeParse(migrate(raw));
  if (!result.success) {
    const first = result.error.issues[0];
    throw new InvalidProjectError(first ? `${first.path.join('.')}: ${first.message}` : 'invalid data');
  }
  return result.data;
}

export function serializeProject(project: Project, modified = new Date()): string {
  return `${JSON.stringify({ ...project, meta: { ...project.meta, modified: modified.toISOString() } }, null, 1)}\n`;
}
