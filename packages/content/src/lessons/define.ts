import { type Phrase } from './dsl';
import { LESSON_PPQ, type Lesson, type LessonChord, type LessonNote } from './types';

export const PIANO_PATCH = 'piano/studio-grand';
export const GUITAR_PATCH = 'guitar/steel-string-acoustic';
export const BASS_PATCH = 'bass/fingerstyle-electric-bass';
export const DRUM_PATCH = 'drum-kit/studio-standard-kit';
export const PAD_PATCH = 'synthesizer/pad/warm-analog-pad';

type Draft = Omit<Lesson, 'tempo' | 'key' | 'timeSignature' | 'bars' | 'sections' | 'band' | 'patches' | 'defaultView' | 'chords' | 'teacher'> &
  Partial<Pick<Lesson, 'tempo' | 'key' | 'timeSignature' | 'bars' | 'sections' | 'defaultView' | 'chords'>> & {
    teacher: (LessonNote | Phrase | LessonNote[])[];
    band?: Partial<Lesson['band']>;
    patches?: Partial<Lesson['patches']>;
  };

/** Fills in a lesson's defaults: C major, 4/4, 90 BPM, a pop band with bass, bars from the music. */
export function defineLesson(d: Draft): Lesson {
  const timeSignature = d.timeSignature ?? { numerator: 4, denominator: 4 };
  const barTicks = (LESSON_PPQ * 4 * timeSignature.numerator) / timeSignature.denominator;
  const teacher: LessonNote[] = d.teacher.flatMap((x) => (Array.isArray(x) ? x : 'notes' in x ? x.notes : [x])).sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
  const chords: LessonChord[] = d.chords ?? [];
  const end = Math.max(...teacher.map((n) => n.tick + n.length), ...chords.map((c) => c.tick + c.length), barTicks);
  const bars = d.bars ?? Math.ceil((end - 1) / barTicks);
  return {
    ...d,
    tempo: d.tempo ?? 90,
    key: d.key ?? { root: 0, mode: 'major' },
    timeSignature,
    bars,
    sections: d.sections ?? [{ name: 'Song', start: 0, bars }],
    teacher,
    chords,
    band: { style: 'pop', bass: true, pad: false, ...d.band },
    patches: { teacher: d.instrument === 'piano' ? PIANO_PATCH : GUITAR_PATCH, bass: BASS_PATCH, drums: DRUM_PATCH, pad: PAD_PATCH, ...d.patches },
    defaultView: d.defaultView ?? (d.instrument === 'piano' ? 'bothHands' : 'chords'),
  };
}

/** Bar start in ticks for 4/4 (or the given beats per bar). */
export const bar = (n: number, beats = 4): number => n * beats * LESSON_PPQ;

/** Sections from a list of [name, bars] in order. */
export function sectionsOf(list: [string, number][]): Lesson['sections'] {
  let start = 0;
  return list.map(([name, bars]) => {
    const s = { name, start, bars };
    start += bars;
    return s;
  });
}
