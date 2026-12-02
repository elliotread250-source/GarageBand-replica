import { defineLesson } from './define';
import { fingerMelody } from './guitar';
import { LESSON_PPQ, type Lesson, type LessonNote } from './types';

/** What a My Songs lesson is made from (stored in settings). */
export interface SongSource {
  id: string;
  title: string;
  instrument: 'piano' | 'guitar';
  tempo: number;
  numerator: number;
  denominator: number;
  keyRoot: number;
  keyMode: 'major' | 'minor';
  patchId: string;
  teacher: { tick: number; length: number; pitch: number; velocity: number }[];
  band: { name: string; patchId: string; drums: boolean; notes: { tick: number; length: number; pitch: number; velocity: number }[] }[];
}

/**
 * Turns a song into a play-along lesson: the chosen part is the teacher's, the other parts are the band,
 * sections fall every four bars, and the Learn chapter walks through them.
 */
export function lessonFromSong(song: SongSource): Lesson {
  const barTicks = (LESSON_PPQ * 4 * song.numerator) / song.denominator;
  const end = Math.max(barTicks, ...song.teacher.map((n) => n.tick + n.length), ...song.band.flatMap((p) => p.notes.map((n) => n.tick + n.length)));
  const bars = Math.max(1, Math.ceil(end / barTicks));
  let teacher: LessonNote[] = song.teacher.map((n) => ({ ...n }));
  if (song.instrument === 'piano') teacher = teacher.map((n) => ({ ...n, hand: n.pitch >= 60 ? 'R' : 'L' }));
  else teacher = fingerMelody(teacher.map((n) => ({ ...n, pitch: Math.max(40, n.pitch) })), 1);
  const sections = [];
  for (let b = 0, i = 1; b < bars; b += 4, i++) sections.push({ name: `Part ${i}`, start: b, bars: Math.min(4, bars - b) });
  const steps = sections.map((s) => ({
    title: s.name,
    text: `Listen to bars ${s.start + 1} to ${s.start + s.bars} once, then play along. Lower the speed until every note feels comfortable, and raise it again step by step.`,
    bars: [s.start, s.start + s.bars] as [number, number],
  }));
  return defineLesson({
    id: song.id,
    instrument: song.instrument,
    title: song.title,
    level: 'intermediate',
    summary: 'A play-along lesson made from your own music.',
    tempo: song.tempo,
    key: { root: song.keyRoot, mode: song.keyMode },
    timeSignature: { numerator: song.numerator, denominator: song.denominator },
    bars,
    sections,
    teacher: teacher.length > 0 ? teacher : [{ tick: 0, length: 1, pitch: 60, velocity: 1 }],
    chords: [],
    band: { style: 'none', bass: false, pad: false },
    patches: { teacher: song.patchId },
    defaultView: song.instrument === 'piano' ? 'bothHands' : 'tab',
    mine: true,
    extraParts: song.band.map((p) => ({ ...p, notes: p.notes.map((n) => ({ ...n })) })),
    chapters: [
      { title: 'Learn it in parts', steps: steps.length >= 2 ? steps : [...steps, { title: 'The whole song', text: 'Play the whole song with the band. Use Cycle to repeat any part that needs more practice, and the speed slider to slow it down.', bars: [0, bars] }] },
      { title: 'Play it through', steps: [{ title: 'The whole song', text: 'Play the whole song with the band. Use Cycle to repeat any part that needs more practice, and the speed slider to slow it down.', bars: [0, bars] }, { title: 'How did I play?', text: 'Switch to Play and press Record. Every note you play is checked against your part, and your score is kept in History.' }] },
    ],
  });
}
