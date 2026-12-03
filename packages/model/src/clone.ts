import { type Draft, current, isDraft } from 'immer';

/** Deep copy that also works on Immer drafts (structuredClone cannot copy a draft proxy). */
export function clone<T>(value: T): T {
  return structuredClone(isDraft(value) ? (current(value as Draft<T>) as T) : value);
}
