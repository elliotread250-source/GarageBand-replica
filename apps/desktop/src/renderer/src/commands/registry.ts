import { COMMAND_DEFS, type CommandDef } from './definitions';

export interface CommandImpl {
  run: () => void;
  /** Defaults to enabled. */
  enabled?: () => boolean;
  /** For toggles and radio items: draws a tick in menus and lights buttons. */
  checked?: () => boolean;
  /** Overrides the menu title (e.g. "Undo Move Region"). */
  label?: () => string;
}

const defs = new Map<string, CommandDef>(COMMAND_DEFS.map((d) => [d.id, d]));
const impls = new Map<string, CommandImpl>();
const listeners = new Set<() => void>();

/** Attaches behaviour to commands. Later phases call this as features land. */
export function registerCommands(map: Record<string, CommandImpl>): void {
  for (const [id, impl] of Object.entries(map)) {
    if (!defs.has(id)) throw new Error(`Unknown command id: ${id}`);
    impls.set(id, impl);
  }
  for (const l of listeners) l();
}

export function onCommandsChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCommandDef(id: string): CommandDef | undefined {
  return defs.get(id);
}

/** A command with no behaviour attached is shown disabled with "Not available yet". */
export function isImplemented(id: string): boolean {
  return impls.has(id);
}

export function isEnabled(id: string): boolean {
  const impl = impls.get(id);
  return Boolean(impl && (impl.enabled ? impl.enabled() : true));
}

export function isChecked(id: string): boolean {
  return Boolean(impls.get(id)?.checked?.());
}

/** Runs a command if it is available. Returns whether it ran. */
export function runCommand(id: string): boolean {
  const impl = impls.get(id);
  if (!impl || (impl.enabled && !impl.enabled())) return false;
  impl.run();
  return true;
}

export function commandLabel(id: string): string | null {
  return impls.get(id)?.label?.() ?? null;
}

export function implementedCommandIds(): string[] {
  return [...impls.keys()];
}
