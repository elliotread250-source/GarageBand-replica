import { describe, expect, it } from 'vitest';
import { findPatch } from '../patches/library';
import { CHORD_SHAPES, GUITAR_LESSONS, LESSONS, LESSON_PPQ, LessonScorer, PIANO_LESSONS, bandParts, bestStreak, chordMatch, chroma, hardestSection, openPitch, parseChord, phrase, pitchOf, strum } from './index';

const barTicks = (l: (typeof LESSONS)[number]) => (LESSON_PPQ * 4 * l.timeSignature.numerator) / l.timeSignature.denominator;

describe('lesson content', () => {
  it('ships every lesson of spec 19', () => {
    expect(PIANO_LESSONS.map((l) => l.title)).toEqual([
      'Intro to Piano', 'Right Hand', 'Left Hand', 'Scales', 'Rhythm', 'Major & Minor Chords', 'Sharps & Flats', 'Playing with Both Hands', 'Reading Notation',
      'Pop Piano Chords & Inversions', 'Blues Piano', 'Classical Piece 1: Prelude in C', 'Classical Piece 2: Ode to Joy', 'Classical Piece 3: Für Elise', 'Classical Piece 4: Gymnopédie No. 1',
    ]);
    expect(GUITAR_LESSONS.map((l) => l.title)).toEqual([
      'Intro to Guitar', 'Open Chords G-C-D', 'Strumming Patterns', 'E-A-D Minor Chords', 'Single-Note Melodies', 'Reading Tab', 'Power Chords', 'Barre Chords',
      'Blues Lead', 'Fingerpicking', 'Rock Riffs', 'Chord Changes Workout',
    ]);
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
  });

  for (const l of LESSONS) {
    describe(l.title, () => {
      const bt = barTicks(l);
      it('has chapters with real steps that point inside the song', () => {
        expect(l.chapters.length).toBeGreaterThanOrEqual(2);
        for (const c of l.chapters) {
          expect(c.steps.length).toBeGreaterThanOrEqual(2);
          for (const s of c.steps) {
            expect(s.text.length, s.title).toBeGreaterThan(60);
            if (s.bars) {
              expect(s.bars[0]).toBeGreaterThanOrEqual(0);
              expect(s.bars[1]).toBeGreaterThan(s.bars[0]);
              expect(s.bars[1]).toBeLessThanOrEqual(l.bars);
            }
            if (s.show?.chord) expect(CHORD_SHAPES[s.show.chord], s.show.chord).toBeTruthy();
          }
        }
      });
      it('has sections that cover the song in order', () => {
        let at = 0;
        for (const s of l.sections) {
          expect(s.start).toBe(at);
          at += s.bars;
        }
        expect(at).toBe(l.bars);
      });
      it('has playable, fingered notes that fit the bars', () => {
        expect(l.teacher.length).toBeGreaterThan(8);
        for (const n of l.teacher) {
          expect(n.tick).toBeGreaterThanOrEqual(0);
          expect(n.tick + n.length).toBeLessThanOrEqual(l.bars * bt + 1);
          if (l.instrument === 'piano') {
            expect(n.pitch).toBeGreaterThanOrEqual(21);
            expect(n.pitch).toBeLessThanOrEqual(108);
            expect(n.hand).toMatch(/^[LR]$/);
            if (n.finger !== undefined) expect(n.finger >= 1 && n.finger <= 5).toBe(true);
          } else {
            expect(n.string).toBeGreaterThanOrEqual(1);
            expect(n.string).toBeLessThanOrEqual(6);
            expect(n.pitch).toBe(openPitch(n.string!) + n.fret!);
            expect(n.finger).toBeGreaterThanOrEqual(0);
            expect(n.finger).toBeLessThanOrEqual(4);
          }
        }
        // Piano lessons give fingers for nearly every note.
        if (l.instrument === 'piano') expect(l.teacher.filter((n) => n.finger !== undefined).length / l.teacher.length).toBeGreaterThan(0.9);
      });
      it('has chords that parse, fit the bars and (for guitar) have shapes', () => {
        for (const c of l.chords) {
          expect(() => parseChord(c.symbol)).not.toThrow();
          expect(c.tick + c.length).toBeLessThanOrEqual(l.bars * bt);
          if (l.instrument === 'guitar') expect(CHORD_SHAPES[c.symbol], c.symbol).toBeTruthy();
        }
      });
      it('uses real patches and a band that stays in range', () => {
        for (const id of Object.values(l.patches)) expect(findPatch(id), id).toBeTruthy();
        const band = bandParts(l);
        for (const n of [...band.bass, ...band.drums, ...band.pad]) {
          expect(n.tick + n.length).toBeLessThanOrEqual(l.bars * bt + 1);
          expect(n.length).toBeGreaterThan(0);
        }
        if (l.band.bass && l.chords.length > 0) for (const n of band.bass) expect(n.pitch >= 28 && n.pitch <= 55).toBe(true);
      });
    });
  }

  it('credits the public-domain pieces', () => {
    for (const id of ['piano-classical-1', 'piano-classical-2', 'piano-classical-3', 'piano-classical-4']) {
      expect(LESSONS.find((l) => l.id === id)?.credit).toMatch(/public domain/);
    }
  });
});

describe('note shorthand', () => {
  it('reads pitches, durations, chords and fingers', () => {
    expect(pitchOf('C4')).toBe(60);
    expect(pitchOf('F#3')).toBe(54);
    expect(pitchOf('Bb2')).toBe(46);
    const p = phrase('C4:q:1 r:e E4+G4:q.:35 C5:et', 0, 'R');
    expect(p.length).toBe(960 + 480 + 1440 + 320);
    expect(p.notes.map((n) => [n.tick, n.pitch, n.finger])).toEqual([[0, 60, 1], [1440, 64, 3], [1440, 67, 5], [2880, 72, undefined]]);
  });
  it('strums chord shapes down and up', () => {
    const notes = strum('G', 'D-DU----', 4);
    const down = notes.filter((n) => n.tick < 100);
    expect(down.map((n) => n.string)).toEqual([6, 5, 4, 3, 2, 1]);
    const up = notes.filter((n) => n.tick >= 1440);
    expect(up.map((n) => n.string)).toEqual([1, 2, 3]);
  });
});

describe('How Did I Play scoring', () => {
  const expected = [
    { id: 'a', tick: 0, pitch: 60 },
    { id: 'b', tick: 960, pitch: 62 },
    { id: 'c', tick: 1920, pitch: 64 },
    { id: 'd', tick: 2880, pitch: 65 },
    { id: 'e', tick: 3840, pitch: 67 },
  ];
  const opts = { barTicks: 3840, onTime: 100, late: 300 };
  it('judges correct, timing, wrong and missed notes', () => {
    const s = new LessonScorer(expected, opts);
    expect(s.play(20, 60).result).toBe('correct');
    expect(s.play(960 + 200, 62).result).toBe('timing');
    expect(s.play(1920, 63).result).toBe('wrong');
    s.advance(1920 + 400);
    expect(s.results.get('c')).toBe('missed');
    expect(s.play(2880 - 50, 65).result).toBe('correct');
    // Each expected note counts once: a second hit on the same note is wrong.
    expect(s.play(2880, 65).result).toBe('wrong');
    s.advance(10_000);
    expect(s.counts()).toEqual({ correct: 2, timing: 1, wrong: 2, missed: 2 });
    expect(s.percent()).toBe(Math.round((100 * 2.5) / 7));
    expect(s.finished()).toBe(true);
    const bars = s.barScores(2);
    expect(bars[0]).toBeCloseTo(2.5 / 6);
    expect(bars[1]).toBe(0);
    expect(hardestSection(bars, 1)).toEqual([1, 2]);
  });
  it('accepts any octave for audio input', () => {
    const s = new LessonScorer(expected, { ...opts, anyOctave: true });
    expect(s.play(0, 72).result).toBe('correct');
  });
  it('only scores the bars being practised', () => {
    const s = new LessonScorer(expected, opts, 1920, 3840);
    s.play(1920, 64);
    s.advance(10_000);
    expect(s.counts()).toEqual({ correct: 1, timing: 0, wrong: 0, missed: 1 });
  });
  it('finds the best streak', () => {
    expect(bestStreak([90, 85, 40, 95, 96, 97, 20].map((percent) => ({ date: '', percent, speed: 1 })))).toBe(3);
  });
  it('recognises a chord from its spectrum', () => {
    const sr = 44100;
    const size = 8192;
    const mags = new Float32Array(size / 2);
    for (const midi of [48, 52, 55, 60, 64, 67]) {
      const f = 440 * 2 ** ((midi - 69) / 12);
      for (let h = 1; h <= 3; h++) {
        const i = Math.round((f * h) / (sr / size));
        mags[i] = (mags[i] ?? 0) + 1 / h;
      }
    }
    const c = chroma(mags, sr, size);
    expect(chordMatch(c, [0, 4, 7])).toBeGreaterThan(0.8);
    expect(chordMatch(c, [2, 5, 9])).toBeLessThan(0.5);
  });
});
