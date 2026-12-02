import { parseChord } from './dsl';
import { LESSON_PPQ, type BandStyle, type Lesson, type LessonChord, type LessonNote } from './types';

/** General MIDI drum notes used by the band. */
const KICK = 36;
const SNARE = 38;
const RIM = 37;
const HAT = 42;
const RIDE = 51;
const CRASH = 49;

const n = (tick: number, length: number, pitch: number, velocity: number): LessonNote => ({ tick, length, pitch, velocity });

/** The bass root of a chord in the low register (E1 to D#2 ... up to G2). */
function bassPitch(chord: LessonChord): number {
  const { bass } = parseChord(chord.symbol);
  let p = 36 + bass;
  if (p > 43) p -= 12;
  return p;
}

/** A bass line that follows the chords in the band's style. */
export function bassLine(chords: readonly LessonChord[], style: BandStyle, beatsPerBar: number): LessonNote[] {
  const out: LessonNote[] = [];
  const q = LESSON_PPQ;
  for (const c of chords) {
    const root = bassPitch(c);
    const fifth = root + 7;
    const beats = Math.round(c.length / q);
    const put = (beat: number, len: number, pitch: number, vel = 92) => {
      if (beat * q < c.length) out.push(n(c.tick + Math.round(beat * q), Math.min(Math.round(len * q) - 30, c.length - Math.round(beat * q) - 10), pitch, vel));
    };
    switch (style) {
      case 'rock':
        for (let e = 0; e < beats * 2; e++) put(e / 2, 0.5, root, e % 2 ? 84 : 96);
        break;
      case 'ballad':
        put(0, Math.min(beats, 2), root);
        if (beats > 2) put(2, beats - 2, beatsPerBar === 3 ? root : fifth, 80);
        break;
      case 'shuffle': {
        const walk = [root, root + 4, root + 7, root + 9, root + 10, root + 9, root + 7, root + 4];
        for (let b = 0; b < beats; b++) {
          put(b, 2 / 3, walk[(b * 2) % 8]!, 94);
          put(b + 2 / 3, 1 / 3, walk[(b * 2 + 1) % 8]!, 78);
        }
        break;
      }
      case 'waltz':
        put(0, 1, root);
        break;
      case 'folk':
        for (let b = 0; b < beats; b += 2) put(b, 1, b % 4 === 0 ? root : fifth);
        break;
      case 'funk':
        put(0, 0.5, root, 104);
        put(0.75, 0.25, root + 12, 84);
        put(1.5, 0.25, root, 88);
        put(2.5, 0.5, root, 96);
        put(3.25, 0.25, root + 10, 80);
        put(3.5, 0.25, root + 12, 84);
        break;
      default:
        put(0, 1.5, root);
        put(1.5, 0.5, root, 80);
        put(2, 2, beatsPerBar === 3 ? root : root, 88);
    }
  }
  return out;
}

/** Drums for `bars` bars in a style, with a crash on the first bar and at each section start. */
export function drumPart(style: BandStyle, bars: number, beatsPerBar: number, sectionStarts: readonly number[] = [0]): LessonNote[] {
  const out: LessonNote[] = [];
  const q = LESSON_PPQ;
  const len = 120;
  for (let bar = 0; bar < bars; bar++) {
    const t0 = bar * beatsPerBar * q;
    const hit = (beat: number, pitch: number, vel: number) => out.push(n(t0 + Math.round(beat * q), len, pitch, vel));
    if (sectionStarts.includes(bar)) hit(0, CRASH, 96);
    if (beatsPerBar === 3 || style === 'waltz') {
      hit(0, KICK, 100);
      for (let b = 0; b < beatsPerBar; b++) hit(b, HAT, b === 0 ? 70 : 58);
      for (let b = 1; b < beatsPerBar; b++) hit(b, RIM, 60);
      continue;
    }
    switch (style) {
      case 'rock':
        hit(0, KICK, 110);
        hit(2, KICK, 104);
        hit(2.5, KICK, 92);
        hit(1, SNARE, 108);
        hit(3, SNARE, 108);
        for (let e = 0; e < beatsPerBar * 2; e++) hit(e / 2, HAT, e % 2 ? 72 : 92);
        break;
      case 'ballad':
        hit(0, KICK, 96);
        hit(2, KICK, 84);
        hit(1, RIM, 70);
        hit(3, RIM, 74);
        for (let b = 0; b < beatsPerBar; b++) hit(b, HAT, 60);
        break;
      case 'shuffle':
        hit(0, KICK, 100);
        hit(2, KICK, 92);
        hit(1, SNARE, 100);
        hit(3, SNARE, 100);
        for (let b = 0; b < beatsPerBar; b++) {
          hit(b, RIDE, 80);
          hit(b + 2 / 3, RIDE, 62);
        }
        break;
      case 'folk':
        hit(0, KICK, 90);
        hit(2, KICK, 86);
        hit(1, RIM, 72);
        hit(3, RIM, 72);
        for (let e = 0; e < beatsPerBar * 2; e++) hit(e / 2, HAT, e % 2 ? 50 : 64);
        break;
      case 'funk':
        hit(0, KICK, 108);
        hit(0.75, KICK, 86);
        hit(2.5, KICK, 100);
        hit(1, SNARE, 108);
        hit(3, SNARE, 108);
        hit(3.75, SNARE, 50);
        for (let s = 0; s < beatsPerBar * 4; s++) hit(s / 4, HAT, s % 2 ? 54 : 78);
        break;
      case 'none':
        break;
      default:
        hit(0, KICK, 102);
        hit(2, KICK, 96);
        hit(2.5, KICK, 80);
        hit(1, SNARE, 100);
        hit(3, SNARE, 100);
        for (let e = 0; e < beatsPerBar * 2; e++) hit(e / 2, HAT, e % 2 ? 62 : 82);
    }
  }
  return out;
}

/** Soft held chords in the middle register. */
export function padPart(chords: readonly LessonChord[]): LessonNote[] {
  const out: LessonNote[] = [];
  for (const c of chords) {
    const { tones } = parseChord(c.symbol);
    for (const pc of tones) out.push(n(c.tick, c.length - 20, 55 + ((pc - 7 + 12) % 12), 56));
  }
  return out;
}

/** Everything the band plays for a lesson. */
export function bandParts(lesson: Lesson): { bass: LessonNote[]; drums: LessonNote[]; pad: LessonNote[] } {
  const beats = lesson.timeSignature.numerator;
  if (lesson.band.style === 'none') return { bass: lesson.band.bass ? bassLine(lesson.chords, 'ballad', beats) : [], drums: [], pad: lesson.band.pad ? padPart(lesson.chords) : [] };
  return {
    bass: lesson.band.bass ? bassLine(lesson.chords, lesson.band.style, beats) : [],
    drums: drumPart(lesson.band.style, lesson.bars, beats, lesson.sections.map((s) => s.start)),
    pad: lesson.band.pad ? padPart(lesson.chords) : [],
  };
}
