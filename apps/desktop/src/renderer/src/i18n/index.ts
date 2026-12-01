import en from './en.json';

type Dict = { [key: string]: string | Dict };
const dict: Dict = en;

/** Looks up a dotted key in en.json. `{name}` placeholders are filled from vars. Missing keys return the key. */
export function t(key: string, vars?: Record<string, string | number>): string {
  let node: string | Dict | undefined = dict;
  for (const part of splitKey(key)) {
    if (typeof node !== 'object' || node === null) return key;
    node = node[part];
  }
  if (typeof node !== 'string') return key;
  return vars ? node.replace(/\{(\w+)\}/g, (_m, name: string) => String(vars[name] ?? `{${name}}`)) : node;
}

export function hasString(key: string): boolean {
  return t(key) !== key;
}

/** Command ids contain dots ("file.new"), so "cmd.<id>" keeps everything after the namespace as one key. */
function splitKey(key: string): string[] {
  if (key.startsWith('cmd.')) return ['cmd', key.slice(4)];
  return key.split('.');
}
