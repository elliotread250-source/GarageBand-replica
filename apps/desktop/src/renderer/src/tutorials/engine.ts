import type { Project } from '@gbr/model';
import type { IconName } from '@gbr/ui-kit';
import { create } from 'zustand';
import { useExport } from '../audio/export';
import { onLiveNote, useLiveNotes } from '../audio/live-notes';
import { useMusicalTyping } from '../audio/musical-typing';
import { useProject } from '../state/project';
import { useTransport } from '../state/transport';
import { useUi } from '../state/ui';

/** What the user has done since the current step began. */
export interface Watch {
  /** Note-ons from any live source (computer keys, on-screen keys, MIDI keyboard). */
  notes: number[];
  /** Every set of two or more notes held at the same moment. */
  chords: number[][];
  /** Musical Typing's octave (base note) and velocity, first value at the step's start. */
  bases: number[];
  velocities: number[];
  /** The transport played (not recording) or recorded at some point. */
  played: boolean;
  recorded: boolean;
  /** Undo labels of edits made. */
  edits: string[];
  /** A song export ran to the end. */
  exported: boolean;
  /** The project as it was when the step began. */
  startDoc: Project;
  startedAt: number;
}

export interface TutorialStep {
  /** i18n: tutorials.<tutorial>.steps.<key>.title and .body */
  key: string;
  /** Key caps shown under the text, e.g. ['Ctrl', 'K']. */
  keys?: string[];
  /** Spotlit control: a CSS selector, tried in order until one is on screen. */
  target?: string | string[];
  /** Run when the step begins (open the window it talks about, focus Musical Typing...). */
  enter?: () => void;
  /** The step is passed when this returns true. Steps without it wait for Next. */
  done?: (w: Watch) => boolean;
  /** "Show Me" does the step for the user. */
  showMe?: () => void | Promise<void>;
}

export interface Tutorial {
  id: string;
  icon: IconName;
  minutes: number;
  /** Gets the project ready (a piano track, a song to mix...). False if the user cancelled. */
  prepare?: () => Promise<boolean>;
  steps: TutorialStep[];
}

interface CoachState {
  tutorial: Tutorial | null;
  step: number;
  /** The current step's check has passed; the coach moves on after a short pause. */
  passed: boolean;
  /** Completed tutorial ids, kept in this computer's browser storage. */
  completed: readonly string[];
  /** Bumped when Watch changes, so the coach can show live progress (notes played so far). */
  tick: number;
  /** A tutorial is getting its project ready. */
  starting: boolean;
}

const STORE_KEY = 'gbr.tutorials.completed';

function loadCompleted(): string[] {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const useCoach = create<CoachState>(() => ({ tutorial: null, step: 0, passed: false, completed: loadCompleted(), tick: 0, starting: false }));

let watch: Watch | null = null;
let unsubscribe: (() => void) | null = null;
let advanceTimer: ReturnType<typeof setTimeout> | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;

/** The live record of the current step, for the coach's progress line. */
export function currentWatch(): Watch | null {
  return watch;
}

function freshWatch(): Watch {
  const typing = useMusicalTyping.getState();
  return {
    notes: [],
    chords: [],
    bases: [typing.base],
    velocities: [typing.velocity],
    played: false,
    recorded: false,
    edits: [],
    exported: false,
    startDoc: useProject.getState().doc,
    startedAt: performance.now(),
  };
}

function bump(): void {
  useCoach.setState((s) => ({ tick: s.tick + 1 }));
  check();
}

function listen(): void {
  unsubscribe?.();
  const offs: (() => void)[] = [];
  offs.push(
    onLiveNote((note) => {
      watch?.notes.push(note);
      bump();
    }),
  );
  offs.push(
    useLiveNotes.subscribe((s) => {
      const held = Object.keys(s.held).map(Number).sort((a, b) => a - b);
      if (!watch || held.length < 2) return;
      const last = watch.chords[watch.chords.length - 1];
      if (!last || last.join() !== held.join()) watch.chords.push(held);
      bump();
    }),
  );
  offs.push(
    useMusicalTyping.subscribe((s, prev) => {
      if (!watch) return;
      if (s.base !== prev.base) watch.bases.push(s.base);
      if (s.velocity !== prev.velocity) watch.velocities.push(s.velocity);
      bump();
    }),
  );
  offs.push(
    useTransport.subscribe((s, prev) => {
      if (!watch) return;
      if (s.recording && !prev.recording) watch.recorded = true;
      if (s.playing && !s.recording && !prev.playing) watch.played = true;
      if (s.playing !== prev.playing || s.recording !== prev.recording) bump();
    }),
  );
  offs.push(
    useProject.subscribe((s, prev) => {
      if (!watch) return;
      if (s.revision > prev.revision && s.undoLabel) watch.edits.push(s.undoLabel);
      bump();
    }),
  );
  offs.push(
    useExport.subscribe((s, prev) => {
      if (!watch || !prev.running || s.running) return;
      watch.exported = true;
      bump();
    }),
  );
  offs.push(useUi.subscribe(() => check()));
  // Some state (a pane opening, a selection) is not in these stores: look again a few times a second.
  pollTimer = setInterval(check, 250);
  unsubscribe = () => {
    for (const off of offs) off();
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  };
}

function check(): void {
  const { tutorial, step, passed } = useCoach.getState();
  if (!tutorial || passed || !watch) return;
  const s = tutorial.steps[step];
  if (!s?.done) return;
  let ok: boolean;
  try {
    ok = s.done(watch);
  } catch {
    ok = false;
  }
  if (!ok) return;
  useCoach.setState({ passed: true });
  advanceTimer = setTimeout(() => goTo(step + 1), 1100);
}

function goTo(index: number): void {
  if (advanceTimer) clearTimeout(advanceTimer);
  advanceTimer = null;
  const { tutorial } = useCoach.getState();
  if (!tutorial) return;
  if (index >= tutorial.steps.length) {
    finishTutorial(true);
    return;
  }
  const clamped = Math.max(0, index);
  watch = freshWatch();
  useCoach.setState({ step: clamped, passed: false });
  try {
    tutorial.steps[clamped]?.enter?.();
  } catch {
    // A step's helper failing must not stop the tutorial: the user can still do it by hand.
  }
  // A step that is already true (the window is open) still shows its tick before moving on.
  setTimeout(check, 400);
}

export function nextStep(): void {
  goTo(useCoach.getState().step + 1);
}

export function previousStep(): void {
  goTo(useCoach.getState().step - 1);
}

/** Starts a tutorial after getting the project ready for it. */
export async function startTutorial(tutorial: Tutorial): Promise<void> {
  stopTutorial();
  useCoach.setState({ starting: true });
  try {
    if (tutorial.prepare && !(await tutorial.prepare())) return;
  } finally {
    useCoach.setState({ starting: false });
  }
  useCoach.setState({ tutorial, step: 0, passed: false });
  listen();
  goTo(0);
}

/** Closes the coach. `completed` records the tutorial as done. */
export function finishTutorial(completed: boolean): void {
  const { tutorial } = useCoach.getState();
  if (completed && tutorial) {
    const list = [...new Set([...useCoach.getState().completed, tutorial.id])];
    useCoach.setState({ completed: list });
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(list));
    } catch {
      // Without storage the tick simply is not remembered.
    }
  }
  stopTutorial();
}

function stopTutorial(): void {
  if (advanceTimer) clearTimeout(advanceTimer);
  advanceTimer = null;
  unsubscribe?.();
  unsubscribe = null;
  watch = null;
  useCoach.setState({ tutorial: null, step: 0, passed: false });
}
