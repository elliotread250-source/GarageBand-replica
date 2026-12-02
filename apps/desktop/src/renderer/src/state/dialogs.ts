import { create } from 'zustand';

export interface DialogButton {
  id: string;
  label: string;
  primary?: boolean;
  /** Pressed by Escape. */
  cancel?: boolean;
}

interface AskRequest {
  kind: 'ask';
  title: string;
  message: string;
  detail?: string;
  buttons: DialogButton[];
  resolve: (id: string) => void;
}

interface PromptRequest {
  kind: 'prompt';
  title: string;
  label: string;
  value: string;
  confirm: string;
  resolve: (value: string | null) => void;
}

interface DialogQueue {
  current: AskRequest | PromptRequest | null;
}

/** One modal question at a time, answered through a promise. */
export const useDialogQueue = create<DialogQueue>(() => ({ current: null }));
const waiting: (AskRequest | PromptRequest)[] = [];

function show(next: AskRequest | PromptRequest): void {
  if (useDialogQueue.getState().current) waiting.push(next);
  else useDialogQueue.setState({ current: next });
}

export function finishDialog(): void {
  useDialogQueue.setState({ current: waiting.shift() ?? null });
}

/** Asks a question with buttons; resolves with the chosen button id. */
export function ask(title: string, message: string, buttons: DialogButton[], detail?: string): Promise<string> {
  return new Promise((resolve) => show({ kind: 'ask', title, message, detail, buttons, resolve }));
}

/** Asks for a line of text; resolves with the text, or null if cancelled. */
export function prompt(title: string, label: string, value: string, confirm = 'OK'): Promise<string | null> {
  return new Promise((resolve) => show({ kind: 'prompt', title, label, value, confirm, resolve }));
}
