import { type Lesson, LESSON_PPQ, bandParts, findPatch, applySmart, lessonFromSong, findLesson } from '@gbr/content';
import { type MidiRegion, type Project, addRegion, addTrack, createMidiRegion, createProject, deleteTracks, newId, setTempo, setTrack } from '@gbr/model';
import { ticksPerBar } from '@gbr/shared';
import { liveAllNotesOff } from '../audio/live-notes';
import { t } from '../i18n';
import { adoptGenerated, confirmDiscard } from '../state/file-actions';
import { edit, useProject } from '../state/project';
import { transportActions, useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { audio } from '../audio/engine-client';
import { useChooser } from '../components/ProjectChooser';
import { type MixerChannel, type TeacherNote, initialMixer, useLesson } from './store';
import { stopScoring } from './scoring';

const gainDb = (volume: number) => (volume <= 0.001 ? -96 : Math.max(-96, Math.min(6, 40 * Math.log10(volume / 0.8))));

function patchOf(id: string) {
  const def = findPatch(id);
  return def ? applySmart(def).patch : undefined;
}

function region(start: number, length: number, name: string, notes: { tick: number; length: number; pitch: number; velocity: number; id?: string }[]): MidiRegion {
  const r = createMidiRegion(start, length, name);
  r.notes = notes.map((n) => ({ id: n.id ?? newId('n'), tick: n.tick, length: Math.max(1, Math.round(n.length)), pitch: n.pitch, velocity: Math.max(1, Math.min(127, Math.round(n.velocity))) }));
  return r;
}

/** A lesson as an ordinary project: Teacher, the band, and a Me track for your playing. */
export function lessonProject(lesson: Lesson, input: 'midi' | 'audio'): { doc: Project; notes: TeacherNote[]; tracks: { teacher: string; me: string; band: string[] } } {
  const doc = createProject({ name: lesson.title, tempo: lesson.tempo, key: lesson.key, timeSignature: lesson.timeSignature });
  const length = lesson.bars * ticksPerBar(lesson.timeSignature);
  const notes: TeacherNote[] = lesson.teacher.map((n) => ({ ...n, id: newId('n') }));
  const teacher = addTrack(doc, 'instrument', { name: t('lesson.track.teacher'), patch: patchOf(lesson.patches.teacher) });
  addRegion(doc, teacher.id, region(0, length, lesson.title, notes));
  const band: string[] = [];
  const parts = bandParts(lesson);
  const addPart = (name: string, patchId: string, list: { tick: number; length: number; pitch: number; velocity: number }[]) => {
    if (list.length === 0) return;
    const track = addTrack(doc, 'instrument', { name, patch: patchOf(patchId) });
    addRegion(doc, track.id, region(0, length, name, list));
    band.push(track.id);
  };
  addPart(t('lesson.track.bass'), lesson.patches.bass, parts.bass);
  addPart(t('lesson.track.drums'), lesson.patches.drums, parts.drums);
  addPart(t('lesson.track.pad'), lesson.patches.pad, parts.pad);
  for (const p of lesson.extraParts ?? []) addPart(p.name, p.patchId, p.notes);
  const me =
    input === 'audio'
      ? addTrack(doc, 'audio', { name: t('lesson.track.me') })
      : addTrack(doc, 'instrument', { name: t('lesson.track.me'), patch: patchOf(lesson.patches.teacher) });
  me.armed = true;
  if (me.type === 'audio') me.monitor = true;
  doc.ui.selectedTrackId = me.id;
  doc.cycle = { on: false, start: 0, end: Math.min(length, ticksPerBar(lesson.timeSignature) * 4) };
  return { doc, notes, tracks: { teacher: teacher.id, me: me.id, band } };
}

/** Opens a lesson in the full-window lesson view. */
export async function openLesson(lessonOrId: Lesson | string): Promise<boolean> {
  const lesson = typeof lessonOrId === 'string' ? lessonById(lessonOrId) : lessonOrId;
  if (!lesson) return false;
  if (!(await confirmDiscard())) return false;
  const settings = useUi.getState().settings?.lessons;
  const input = lesson.instrument === 'guitar' ? (settings?.input ?? 'midi') : 'midi';
  const built = lessonProject(lesson, input);
  adoptGenerated(built.doc);
  useUi.setState({ view: 'lesson', hasProject: false });
  useLesson.setState({
    lesson,
    notes: built.notes,
    tracks: built.tracks,
    mode: 'learn',
    chapter: 0,
    step: 0,
    view: lesson.defaultView,
    speed: 1,
    section: null,
    mixer: initialMixer(),
    panel: null,
    scoring: null,
    played: {},
  });
  applyMixer();
  selectStep(0, 0);
  return true;
}

export function lessonById(id: string): Lesson | undefined {
  const builtIn = findLesson(id);
  if (builtIn) return builtIn;
  const song = useUi.getState().settings?.lessons.mySongs.find((s) => s.id === id);
  return song ? lessonFromSong(song) : undefined;
}

/** Leaves the lesson for the Project Chooser. */
export function closeLesson(): void {
  stopScoring(false);
  if (useTransport.getState().playing) audio.stopTransport();
  liveAllNotesOff();
  window.speechSynthesis?.cancel();
  const instrument = useLesson.getState().lesson?.instrument;
  useLesson.setState({ lesson: null, notes: [], tracks: null, scoring: null });
  useChooser.setState((s) => ({ section: 'learn', lessonTab: s.lessonTab === 'mine' ? 'mine' : (instrument ?? s.lessonTab) }));
  useUi.setState({ view: 'chooser', hasProject: false });
}

/** "Open in GarageBand Replica": the lesson song becomes a normal project, with your takes. */
export function openLessonAsProject(): void {
  stopScoring(false);
  if (useTransport.getState().playing) audio.stopTransport();
  window.speechSynthesis?.cancel();
  // Back to the song's own tempo and an even mix.
  const lesson = useLesson.getState().lesson;
  if (lesson) edit(t('lesson.title'), (d) => setTempo(d, lesson.tempo));
  useLesson.setState({ lesson: null, notes: [], tracks: null, scoring: null });
  useUi.getState().enterStudio();
}

/** Lesson time runs at a fraction of the song's tempo; the pitch stays where it is. */
export function setSpeed(speed: number): void {
  const lesson = useLesson.getState().lesson;
  if (!lesson) return;
  const s = Math.max(0.5, Math.min(1, Math.round(speed * 20) / 20));
  useLesson.setState({ speed: s });
  edit(t('lesson.speed'), (d) => setTempo(d, lesson.tempo * s), { coalesce: 'lesson-speed' });
}

/** Applies the lesson mixer to the tracks (voice narration is applied when speaking). */
export function applyMixer(): void {
  const { tracks, mixer } = useLesson.getState();
  if (!tracks) return;
  const groups: [MixerChannel, string[]][] = [['teacher', [tracks.teacher]], ['me', [tracks.me]], ['band', tracks.band]];
  edit(t('lesson.mixer'), (d) => {
    for (const [ch, ids] of groups) {
      const c = mixer[ch];
      for (const id of ids) setTrack(d, id, { volumeDb: gainDb(c.volume), mute: c.mute, solo: c.solo });
    }
  }, { coalesce: 'lesson-mixer' });
}

export function setChannel(ch: MixerChannel, patch: Partial<{ volume: number; mute: boolean; solo: boolean }>): void {
  useLesson.setState((s) => ({ mixer: { ...s.mixer, [ch]: { ...s.mixer[ch], ...patch } } }));
  applyMixer();
}

/** Loops bars [from, to) with Cycle on. */
export function cycleBars(from: number, to: number): void {
  const lesson = useLesson.getState().lesson;
  if (!lesson) return;
  const bt = ticksPerBar(lesson.timeSignature);
  const tr = useTransport.getState();
  tr.setCycleRange(from * bt, to * bt);
  if (!tr.cycle) tr.toggleCycle();
  transportActions.locate(from * bt);
}

export function cycleOff(): void {
  const tr = useTransport.getState();
  if (tr.cycle) tr.toggleCycle();
  useLesson.setState({ section: null });
}

/** Clicking a section bar loops it; clicking it again stops looping. */
export function toggleSection(index: number): void {
  const { lesson, section } = useLesson.getState();
  if (!lesson) return;
  if (section === index) {
    cycleOff();
    return;
  }
  const s = lesson.sections[index];
  if (!s) return;
  useLesson.setState({ section: index });
  cycleBars(s.start, s.start + s.bars);
}

/** Goes to a Learn step: its bars loop and its view shows. */
export function selectStep(chapter: number, step: number): void {
  const { lesson } = useLesson.getState();
  const st = lesson?.chapters[chapter]?.steps[step];
  if (!lesson || !st) return;
  window.speechSynthesis?.cancel();
  useLesson.setState({ chapter, step, mode: 'learn', ...(st.view ? { view: st.view } : {}) });
  if (st.bars) {
    useLesson.setState({ section: null });
    cycleBars(st.bars[0], st.bars[1]);
  }
  if (useUi.getState().settings?.lessons.narration) speak(`${st.title}. ${st.text}`);
}

/** Play mode: the whole arrangement from the top. */
export function enterPlay(): void {
  window.speechSynthesis?.cancel();
  useLesson.setState({ mode: 'play' });
  cycleOff();
  transportActions.locate(0);
}

/** Reads the step aloud through the system's speech voices (Windows SAPI voices through the Web Speech API). */
export function speak(text: string): void {
  const synth = window.speechSynthesis;
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return;
  synth.cancel();
  const voice = useLesson.getState().mixer.voice;
  if (voice.mute) return;
  const u = new SpeechSynthesisUtterance(text);
  u.volume = Math.max(0, Math.min(1, voice.volume / 0.8));
  u.rate = 1;
  synth.speak(u);
}

export const lessonBarTicks = (): number => {
  const l = useLesson.getState().lesson;
  return l ? ticksPerBar(l.timeSignature) : ticksPerBar(useProject.getState().doc.timeSignature);
};

export const ppq = LESSON_PPQ;

/** Setup > Input: your track becomes a MIDI instrument or an audio track for a real guitar. */
export function changeInput(input: 'midi' | 'audio'): void {
  const { lesson, tracks } = useLesson.getState();
  if (!lesson || !tracks) return;
  if (useTransport.getState().playing) audio.stopTransport();
  let me = tracks.me;
  edit(t('lesson.input'), (d) => {
    deleteTracks(d, [tracks.me]);
    const track = input === 'audio' ? addTrack(d, 'audio', { name: t('lesson.track.me') }) : addTrack(d, 'instrument', { name: t('lesson.track.me'), patch: patchOf(lesson.patches.teacher) });
    track.armed = true;
    if (track.type === 'audio') track.monitor = true;
    d.ui.selectedTrackId = track.id;
    me = track.id;
  });
  useLesson.setState({ tracks: { ...tracks, me } });
  applyMixer();
}
