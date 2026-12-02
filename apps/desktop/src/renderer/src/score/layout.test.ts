import { describe, expect, it } from 'vitest';
import { PPQ, keyFifths, layoutScore, pitchAtStep, spell, splitDuration } from './layout';

const n = (id: string, beat: number, beats: number, pitch: number) => ({ id, tick: beat * PPQ, length: beats * PPQ, pitch, velocity: 100 });
const brief = (l: ReturnType<typeof layoutScore>, staff = 0) =>
  l.bars.map((b) => b.staves[staff]!.map((e) => (e.kind === 'rest' ? `r${e.duration.base}${e.duration.dotted ? '.' : ''}` : `${e.notes.map((x) => x.pitch).join('+')}:${e.duration.base}${e.duration.dotted ? '.' : ''}${e.tie ? '~' : ''}`)).join(' '));

describe('score layout', () => {
  it('knows key signatures', () => {
    expect([keyFifths(0, 'major'), keyFifths(7, 'major'), keyFifths(5, 'major'), keyFifths(9, 'minor'), keyFifths(4, 'minor'), keyFifths(2, 'minor')]).toEqual([0, 1, -1, 0, 1, -1]);
  });

  it('spells accidentals against the key and earlier notes in the bar', () => {
    const bar = new Map<number, number>();
    expect(spell(61, 0, bar)).toEqual({ step: 28, accidental: '#' });
    expect(spell(61, 0, bar)).toEqual({ step: 28, accidental: null });
    expect(spell(60, 0, bar)).toEqual({ step: 28, accidental: 'n' });
    expect(spell(66, 1, new Map())).toEqual({ step: 31, accidental: null });
    expect(spell(65, 1, new Map())).toEqual({ step: 31, accidental: 'n' });
    expect(spell(70, -1, new Map())).toEqual({ step: 34, accidental: null });
    expect(spell(70, 0, new Map()).accidental).toBe('#');
    expect(spell(70, -2, new Map()).accidental).toBe(null);
  });

  it('splits durations into note values that sit on the beat', () => {
    expect(splitDuration(0, 16)).toEqual([{ base: 16, dotted: false }]);
    expect(splitDuration(0, 6)).toEqual([{ base: 4, dotted: true }]);
    expect(splitDuration(2, 4)).toEqual([{ base: 2, dotted: true }, { base: 1, dotted: false }]);
  });

  it('lays out notes, chords and rests, and ties notes across bar lines', () => {
    const l = layoutScore([n('a', 0, 1, 60), n('b', 2, 1, 64), n('c', 2, 1, 67), n('d', 3, 2, 62)], { numerator: 4, denominator: 4, fifths: 0, clef: 'treble' });
    expect(brief(l)).toEqual(['60:4 r4 64+67:4 62:4~', '62:4 r4 r8']);
  });

  it('splits a grand staff at middle C and fills empty staves with whole rests', () => {
    const l = layoutScore([n('a', 0, 4, 72), n('b', 0, 4, 48)], { numerator: 4, denominator: 4, fifths: 0, clef: 'grand', bars: 2 });
    expect(l.clefs).toEqual(['treble', 'bass']);
    expect(brief(l, 0)).toEqual(['72:16', 'r16']);
    expect(brief(l, 1)).toEqual(['48:16', 'r16']);
  });

  it('works in 3/4 and 6/8', () => {
    expect(brief(layoutScore([n('a', 0, 3, 60)], { numerator: 3, denominator: 4, fifths: 0, clef: 'treble' }))).toEqual(['60:8.']);
    expect(layoutScore([], { numerator: 6, denominator: 8, fifths: 0, clef: 'treble' }).sixteenthsPerBar).toBe(12);
  });

  it('turns staff positions back into pitches in the key', () => {
    expect(pitchAtStep(28, 0)).toBe(60);
    expect(pitchAtStep(31, 1)).toBe(66);
    expect(pitchAtStep(34, -1)).toBe(70);
  });
});
