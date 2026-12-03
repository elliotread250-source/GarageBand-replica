import { describe, expect, it } from 'vitest';
import { findDrummer, DRUMMER_BY_ID } from '../drummer/drummers';
import { findPatch } from '../patches/library';
import { ALL_COMPOSER_DRUMMERS, ALL_COMPOSER_PATCHES, PPQ, composeSong, romanChord } from './generate';
import { describeSong } from './describe';

const EXAMPLES = [
  'a sad piano ballad in A minor at 70 bpm with strings',
  'upbeat house track, 2 minutes',
  'lofi beat with a melody C E G A G E',
  'dark trap with 808s',
  'happy acoustic guitar folk song',
  'epic cinematic trailer music with brass and choir',
  'just piano, slow and gentle',
  'funky bass groove with horns',
  'a jazzy waltz',
  '80s synthwave with arpeggios',
  'heavy metal riff',
  'chill reggae',
  'blues shuffle in E',
  'ambient space music, no drums',
  'a short jingle',
  'rock anthem with electric guitar and organ',
  'country song with violin',
  'gospel choir song',
  'r&b slow jam with electric piano',
  'classical nocturne for piano and cello',
];

describe('describeSong', () => {
  it('reads tempo, key, instruments and length', () => {
    const s = describeSong('a sad piano ballad in A minor at 70 bpm with strings');
    expect(s.genre).toBe('ballad');
    expect(s.mood).toBe('sad');
    expect(s.tempo).toBe(70);
    expect(s.key).toEqual({ root: 9, mode: 'minor' });
    expect(s.instruments).toEqual(expect.arrayContaining(['piano', 'strings']));
    expect(describeSong('upbeat house track, 2 minutes').seconds).toBe(120);
    expect(describeSong('upbeat house track, 2 minutes').genre).toBe('house');
  });
  it('reads a melody given as notes', () => {
    const s = describeSong('lofi beat with a melody C E G A G E');
    expect(s.melody.map((n) => n.pitch % 12)).toEqual([0, 4, 7, 9, 7, 4]);
    expect(describeSong('melody: E4 D4 C4 D4 E4').melody.map((n) => n.pitch)).toEqual([64, 62, 60, 62, 64]);
  });
  it('understands only and no drums', () => {
    const solo = describeSong('just piano, slow and gentle');
    expect(solo.only).toBe(true);
    expect(solo.instruments).toEqual(['piano']);
    expect(solo.drums).toBe(false);
    expect(describeSong('ambient space music, no drums').drums).toBe(false);
    expect(describeSong('a jazzy waltz').timeSignature).toEqual({ numerator: 3, denominator: 4 });
  });
  it('is the same every time for the same words, and different with Try Another', () => {
    expect(describeSong('happy pop song')).toEqual(describeSong('happy pop song'));
    const a = composeSong(describeSong('happy pop song'));
    const b = composeSong(describeSong('happy pop song'));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const c = composeSong(describeSong('happy pop song', 1), 1);
    expect(JSON.stringify(c.tracks)).not.toBe(JSON.stringify(a.tracks));
  });
});

describe('composeSong', () => {
  it('only uses sounds and drummers that exist', () => {
    for (const id of ALL_COMPOSER_PATCHES()) expect(findPatch(id), id).toBeDefined();
    for (const id of ALL_COMPOSER_DRUMMERS()) expect(DRUMMER_BY_ID.has(id), id).toBe(true);
  });
  it('spells chords from roman numerals', () => {
    const c = { root: 0, mode: 'major' as const };
    expect(romanChord('I', c)).toMatchObject({ root: 0, tones: [0, 4, 7], symbol: 'C' });
    expect(romanChord('vi', c)).toMatchObject({ root: 9, tones: [9, 0, 4], symbol: 'Am' });
    expect(romanChord('V7', c)).toMatchObject({ root: 7, tones: [7, 11, 2, 5], symbol: 'G7' });
    expect(romanChord('bVII', c)).toMatchObject({ root: 10, symbol: 'Bb' });
    expect(romanChord('i', { root: 9, mode: 'minor' })).toMatchObject({ root: 9, symbol: 'Am' });
    expect(romanChord('ii°', { root: 9, mode: 'minor' })).toMatchObject({ root: 11, tones: [11, 2, 5] });
  });
  it.each(EXAMPLES)('makes a playable song: %s', (text) => {
    for (const variation of [0, 1, 2]) {
      const spec = describeSong(text, variation);
      const song = composeSong(spec, variation);
      const beat = (PPQ * 4) / song.timeSignature.denominator;
      const bar = beat * song.timeSignature.numerator;
      const totalBars = song.sections.reduce((n, s) => n + s.bars, 0);
      const end = totalBars * bar;
      expect(song.sections.length).toBeGreaterThanOrEqual(2);
      expect(song.sections[0]!.start).toBe(0);
      // Sections follow one another.
      song.sections.forEach((s, i) => i > 0 && expect(s.start).toBe(song.sections[i - 1]!.start + song.sections[i - 1]!.bars));
      // Roughly the length asked for (whole progressions, so within a few bars).
      const seconds = (totalBars * bar * 60) / (PPQ * song.tempo);
      expect(seconds).toBeGreaterThan(Math.min(spec.seconds * 0.5, 30));
      expect(seconds).toBeLessThan(spec.seconds * 1.6 + 20);
      // Chords cover the song without gaps, and the song ends at home.
      let t = 0;
      for (const c of song.chords) {
        expect(c.tick).toBe(t);
        t += c.length;
      }
      expect(t).toBe(end);
      expect(song.chords[song.chords.length - 1]!.root).toBe(spec.key.root);
      expect(song.tracks.length).toBeGreaterThanOrEqual(1);
      expect(song.tracks.some((tr) => tr.role === 'melody' || tr.notes.length > 0)).toBe(true);
      for (const tr of song.tracks) {
        expect(findPatch(tr.patchId), `${text}: ${tr.patchId}`).toBeDefined();
        expect(tr.notes.length, `${text}: ${tr.name}`).toBeGreaterThan(0);
        for (const n of tr.notes) {
          expect(Number.isInteger(n.tick) && Number.isInteger(n.length)).toBe(true);
          expect(n.tick).toBeGreaterThanOrEqual(0);
          expect(n.tick).toBeLessThan(end + beat);
          expect(n.length).toBeGreaterThan(0);
          expect(n.pitch).toBeGreaterThanOrEqual(21);
          expect(n.pitch).toBeLessThanOrEqual(108);
          expect(n.velocity).toBeGreaterThanOrEqual(1);
          expect(n.velocity).toBeLessThanOrEqual(127);
        }
      }
      if (song.drums) {
        expect(findDrummer(song.drums.drummerId).id).toBe(song.drums.drummerId);
        expect(song.drums.sections).toHaveLength(song.sections.length);
        expect(song.drums.presetIndex).toBeLessThan(findDrummer(song.drums.drummerId).presets.length);
      }
    }
  });
  it('puts the bass and power chords on the chord roots', () => {
    for (const text of ['happy pop song in C major', 'rock anthem in E minor', 'dark trap', 'funky groove', 'jazz', 'reggae']) {
      const song = composeSong(describeSong(text));
      const bass = song.tracks.find((t) => t.role === 'bass');
      if (!bass) continue;
      for (const c of song.chords) {
        const first = bass.notes.filter((n) => Math.abs(n.tick - c.tick) < 200).sort((a, b) => a.tick - b.tick)[0];
        if (first) expect(first.pitch % 12, `${text} ${c.symbol}`).toBe(c.root);
      }
    }
    const rock = composeSong(describeSong('rock anthem in E minor'));
    const chords = rock.tracks.find((t) => t.role === 'chords')!;
    for (const c of rock.chords.slice(4, 12)) {
      const low = Math.min(...chords.notes.filter((n) => n.tick === c.tick).map((n) => n.pitch));
      expect(low % 12).toBe(c.root);
    }
  });
  it('keeps melody notes in the key', () => {
    const spec = describeSong('happy pop song in C major');
    const song = composeSong(spec);
    const melody = song.tracks.find((t) => t.role === 'melody')!;
    const scale = [0, 2, 4, 5, 7, 9, 11];
    const inKey = melody.notes.filter((n) => scale.includes(n.pitch % 12)).length;
    expect(inKey / melody.notes.length).toBeGreaterThan(0.95);
  });
  it('plays the melody you gave in the chorus', () => {
    const spec = describeSong('pop song with melody C E G A G E');
    const song = composeSong(spec);
    const chorus = song.sections.find((s) => s.name === 'Chorus')!;
    const bar = PPQ * 4;
    const melody = song.tracks.find((t) => t.role === 'melody')!;
    const first = melody.notes.filter((n) => n.tick >= chorus.start * bar && n.tick < (chorus.start + 2) * bar).slice(0, 6);
    expect(first.map((n) => n.pitch % 12)).toEqual([0, 4, 7, 9, 7, 4]);
  });
  it('gives the solo instrument both hands when asked for just one', () => {
    const song = composeSong(describeSong('just piano, slow and gentle'));
    expect(song.tracks).toHaveLength(1);
    expect(song.drums).toBeNull();
    expect(song.tracks[0]!.name).toBe('Piano');
    const pitches = song.tracks[0]!.notes.map((n) => n.pitch);
    expect(Math.max(...pitches) - Math.min(...pitches)).toBeGreaterThan(12);
  });
  it('adds the instruments you name', () => {
    const song = composeSong(describeSong('rock anthem with electric guitar and organ'));
    expect(song.tracks.map((t) => t.patchId)).toEqual(expect.arrayContaining(['guitar/crunch-electric']));
    expect(song.tracks.some((t) => t.patchId.startsWith('organ/'))).toBe(true);
    const strings = composeSong(describeSong('a sad piano ballad with strings'));
    expect(strings.tracks.some((t) => t.patchId === 'orchestral/string-ensemble')).toBe(true);
    expect(strings.tracks.some((t) => t.patchId.startsWith('piano/'))).toBe(true);
  });
});
