import { chordsOf, phrase } from './dsl';
import { bar, defineLesson, sectionsOf } from './define';
import { fingerMelody, openPitch, pick, strum } from './guitar';
import type { Lesson, LessonNote } from './types';

const ELECTRIC = 'guitar/clean-electric-guitar';
const CRUNCH = 'guitar/crunch-electric';
const NYLON = 'guitar/nylon-classical-guitar';

/** A single-note line with string, fret and finger chosen in a hand position. */
const line = (text: string, at = 0, position = 1): LessonNote[] => fingerMelody(phrase(text, at, undefined, 0.92).notes, position);
const fret = (string: number, f: number, finger: number) => ({ pitch: openPitch(string) + f, string, fret: f, finger });

// 1. Intro to Guitar ---------------------------------------------------------------------------------------------
const intro = defineLesson({
  id: 'guitar-intro',
  instrument: 'guitar',
  title: 'Intro to Guitar',
  level: 'beginner',
  summary: 'The parts of the guitar, how to hold it, tuning, the open strings and your first strum.',
  tempo: 70,
  defaultView: 'tab',
  teacher: [
    line('E2:h A2:h | D3:h G3:h | B3:h E4:h | E4:h B3:h | G3:h D3:h | A2:h E2:h'),
    strum('Em Em Em Em', 'D-D-D-D-', 4, bar(6)),
  ],
  chords: chordsOf('- - - - - - Em Em Em Em', 4),
  sections: sectionsOf([['Open strings', 6], ['First strum', 4]]),
  band: { style: 'ballad', bass: true },
  chapters: [
    {
      title: 'Meet the guitar',
      steps: [
        { title: 'The parts', text: 'The body is the big hollow part; the neck runs up to the headstock, where the tuning pegs are. Metal frets cross the neck: pressing a string just behind a fret shortens it and raises the note. The strings pass over the sound hole, where you strum.' },
        { title: 'Holding it', text: 'Sit up with the waist of the guitar on your right leg (left leg if you play left-handed, which you can switch on in Setup). Tilt the neck up a little. Your strumming arm rests on the top edge of the body; the other hand supports the neck without gripping.' },
        { title: 'Tuning', text: 'Press the Tuner button and play one open string at a time. Turn its peg slowly until the needle sits in the middle and the name matches: from the thickest string, E A D G B E.', show: { notes: [1, 2, 3, 4, 5, 6].map((s) => ({ pitch: openPitch(s), string: s, fret: 0, finger: 0 })) } },
      ],
    },
    {
      title: 'Open strings',
      steps: [
        { title: 'Numbering strings', text: 'Strings are numbered from the thinnest: string 1 is the high E, string 6 the low E. A phrase like "Eddie Ate Dynamite, Good Bye Eddie" helps you remember E A D G B E from the bottom up.' },
        { title: 'Play them in turn', text: 'Pick each string with your thumb or a pick, letting it ring for two beats. Go up from the low E and back down again.', bars: [0, 6] },
        { title: 'Your first chord', text: 'E minor needs only two fingers: fingers 2 and 3 on the second fret of strings 5 and 4. Strum all six strings downward on every beat.', bars: [6, 10], show: { chord: 'Em' }, view: 'grids' },
      ],
    },
  ],
});

// 2. Open Chords G, C and D ----------------------------------------------------------------------------------------
const gcd = defineLesson({
  id: 'guitar-open-chords',
  instrument: 'guitar',
  title: 'Open Chords G-C-D',
  level: 'beginner',
  summary: 'The three chords behind thousands of songs, and how to change between them.',
  tempo: 76,
  teacher: [strum('G G C C D D G G G C G D G C D G', 'D-D-D-D-', 4)],
  chords: chordsOf('G G C C D D G G G C G D G C D G', 4),
  sections: sectionsOf([['G and C', 4], ['D and G', 4], ['Song', 8]]),
  band: { style: 'folk' },
  chapters: [
    {
      title: 'The shapes',
      steps: [
        { title: 'G major', text: 'G uses three fingers: finger 2 on the third fret of string 6, finger 1 on the second fret of string 5, and finger 3 on the third fret of string 1. Strum all six strings.', show: { chord: 'G' }, view: 'grids' },
        { title: 'C major', text: 'For C, finger 3 goes on the third fret of string 5, finger 2 on the second fret of string 4 and finger 1 on the first fret of string 2. Do not strum string 6.', show: { chord: 'C' }, view: 'grids' },
        { title: 'D major', text: 'D is a small triangle on the top three strings: finger 1 on string 3 fret 2, finger 3 on string 2 fret 3, finger 2 on string 1 fret 2. Strum only the four thinnest strings.', show: { chord: 'D' }, view: 'grids' },
      ],
    },
    {
      title: 'Changing chords',
      steps: [
        { title: 'G to C', text: 'Move all your fingers at once, as one shape. Practise lifting off G and landing on C without strumming until it takes less than a second.', bars: [0, 4] },
        { title: 'D and back to G', text: 'Finger 3 can stay near the third fret between D and G. Look for fingers that can slide instead of lift.', bars: [4, 8] },
        { title: 'The song', text: 'Now play the eight-bar song with the band, one strum per beat. If a change catches you out, keep strumming the open strings rather than stopping.', bars: [8, 16] },
      ],
    },
  ],
});

// 3. Strumming Patterns ---------------------------------------------------------------------------------------------
const strumming = defineLesson({
  id: 'guitar-strumming',
  instrument: 'guitar',
  title: 'Strumming Patterns',
  level: 'beginner',
  summary: 'From steady downstrokes to the most useful folk-pop pattern.',
  tempo: 84,
  teacher: [
    strum('G C D G', 'D-D-D-D-', 4, 0),
    strum('G C D G', 'DUDUDUDU', 4, bar(4)),
    strum('G C D G G C D G', 'D-DU-UDU', 4, bar(8)),
  ],
  chords: chordsOf('G C D G G C D G G C D G G C D G', 4),
  sections: sectionsOf([['Quarters', 4], ['Eighths', 4], ['Folk pattern', 8]]),
  band: { style: 'pop' },
  chapters: [
    {
      title: 'The pendulum',
      steps: [
        { title: 'Keep the arm moving', text: 'Your strumming hand swings down on every beat and up on every "and", like a pendulum, whether or not it touches the strings. That constant motion is what keeps you in time.' },
        { title: 'Downstrokes', text: 'Strum down once per beat over G, C, D and G. Let the strum come from the wrist rather than the elbow.', bars: [0, 4] },
        { title: 'Down and up', text: 'Now hit the strings on the way up too: down on the beat, up on "and". Upstrokes are lighter and catch mostly the thin strings.', bars: [4, 8] },
      ],
    },
    {
      title: 'Down, down-up, up-down-up',
      steps: [
        { title: 'Missing the strings on purpose', text: 'The folk pattern is "down, down-up, up-down-up". It is just the eighth-note pendulum with two strokes missed: on beat 2 and on beat 3 the hand swings down past the strings without touching them.', bars: [8, 10] },
        { title: 'Play the progression', text: 'Use the pattern over the whole progression. Count "one, two-and, and-four-and" out loud until it feels natural.', bars: [8, 16] },
      ],
    },
  ],
});

// 4. E, A and D minor ---------------------------------------------------------------------------------------------------
const minors = defineLesson({
  id: 'guitar-minor-chords',
  instrument: 'guitar',
  title: 'E-A-D Minor Chords',
  level: 'beginner',
  summary: 'E minor, A minor and D minor, and a moody progression that uses them.',
  tempo: 80,
  key: { root: 9, mode: 'minor' },
  teacher: [strum('Em Em Am Am Dm Dm Am Am Em Am Dm Am Em Am Em Em', 'D-D-DUDU', 4)],
  chords: chordsOf('Em Em Am Am Dm Dm Am Am Em Am Dm Am Em Am Em Em', 4),
  sections: sectionsOf([['Em and Am', 4], ['Dm', 4], ['Progression', 8]]),
  band: { style: 'ballad' },
  chapters: [
    {
      title: 'Three minor shapes',
      steps: [
        { title: 'E minor', text: 'Fingers 2 and 3 on the second fret of strings 5 and 4. Every string rings.', show: { chord: 'Em' }, view: 'grids' },
        { title: 'A minor', text: 'Shift that same two-finger shape across one string (strings 4 and 3, second fret) and add finger 1 on string 2, first fret. Skip string 6.', show: { chord: 'Am' }, view: 'grids' },
        { title: 'D minor', text: 'D minor is a compact shape on the top three strings: finger 2 on string 3 fret 2, finger 3 on string 2 fret 3, finger 1 on string 1 fret 1. Strum four strings.', show: { chord: 'Dm' }, view: 'grids' },
      ],
    },
    {
      title: 'Putting them to work',
      steps: [
        { title: 'Em to Am', text: 'Fingers 2 and 3 keep their shape and move together across one string; finger 1 joins them. Practise the move in slow motion.', bars: [0, 4] },
        { title: 'Am to Dm', text: 'From A minor to D minor every finger moves, so move them as one block and aim for the D minor shape before the bar line.', bars: [4, 8] },
        { title: 'The progression', text: 'Strum the full progression with the pattern "down, down, down-up-down-up". Minor chords sound best played gently.', bars: [8, 16] },
      ],
    },
  ],
});

// 5. Single-Note Melodies ------------------------------------------------------------------------------------------------
const melodies = defineLesson({
  id: 'guitar-melodies',
  instrument: 'guitar',
  title: 'Single-Note Melodies',
  level: 'beginner',
  summary: 'Play a tune on the top three strings in first position.',
  tempo: 84,
  defaultView: 'tab',
  teacher: [
    line('C4:q D4:q E4:q F4:q | G4:w | G4:q F4:q E4:q D4:q | C4:w'),
    line('E4:q G4:q G4:h | F4:q E4:q D4:h | C4:q D4:q E4:q G4:q | D4:w | E4:q G4:q G4:h | A4:q G4:q E4:h | D4:q E4:q D4:q B3:q | C4:w', bar(4)),
  ],
  chords: chordsOf('C G C C | C G C G | C F G C', 4),
  sections: sectionsOf([['Warm-up', 4], ['Tune', 8]]),
  band: { style: 'folk' },
  chapters: [
    {
      title: 'First position',
      steps: [
        { title: 'One finger per fret', text: 'In first position finger 1 covers fret 1, finger 2 fret 2, finger 3 fret 3 and finger 4 fret 4. Press just behind the fret with the fingertip, so the note rings clearly.', show: { notes: [fret(2, 1, 1), fret(2, 3, 3), fret(1, 0, 0), fret(1, 1, 1), fret(1, 3, 3)] } },
        { title: 'C to G and back', text: 'C and D are on string 2 (frets 1 and 3), E is the open string 1, F and G are frets 1 and 3 on string 1. Play the warm-up slowly with alternate picking: down, up, down, up.', bars: [0, 4], view: 'tab' },
      ],
    },
    {
      title: 'The tune',
      steps: [
        { title: 'Learn it in two halves', text: 'The tune has two four-bar phrases that start the same way. Learn the first, then notice how the second climbs to A (string 1, fret 5, stretched with finger 4) before settling on C.', bars: [4, 8] },
        { title: 'Play along', text: 'Play the whole tune with the band. Switch to Standard notation to see how the same notes look on the staff.', bars: [4, 12], view: 'tabStandard' },
      ],
    },
  ],
});

// 6. Reading Tab ----------------------------------------------------------------------------------------------------------
const tabRiff = 'E2:e E2:e G2:e E2:e A2:e E2:e B2:e A2:e | E2:e E2:e G2:e E2:e D3:q B2:q';
const readingTab = defineLesson({
  id: 'guitar-reading-tab',
  instrument: 'guitar',
  title: 'Reading Tab',
  level: 'beginner',
  summary: 'How tablature shows strings and frets, read through an original low-string riff.',
  tempo: 92,
  defaultView: 'tab',
  key: { root: 4, mode: 'minor' },
  teacher: [line(`${tabRiff} | ${tabRiff} | ${tabRiff} | E2:e E2:e G2:e E2:e A2:e B2:e D3:e B2:e | E2:w`)],
  chords: chordsOf('Em Em Em Em Em Em Em Em', 4),
  sections: sectionsOf([['Riff', 4], ['Riff again', 4]]),
  band: { style: 'rock' },
  chapters: [
    {
      title: 'How tab works',
      steps: [
        { title: 'Six lines, six strings', text: 'Tablature has six lines, one per string, with the thinnest string at the top, as if you were looking down at the guitar on your lap. A number on a line tells you which fret to press on that string; 0 means play it open.' },
        { title: 'Reading left to right', text: 'Read tab left to right like text. Numbers stacked on top of each other are played together. Tab shows where to play; the rhythm comes from listening or from the notation above it.', bars: [0, 2], view: 'tabStandard' },
      ],
    },
    {
      title: 'The riff',
      steps: [
        { title: 'Low strings only', text: 'The riff stays on strings 6, 5 and 4. Use your first finger for fret 2 and your third finger for fret 3. Rest the side of your picking hand lightly on the strings to keep the open E from ringing too long.', bars: [0, 2] },
        { title: 'Play it with the band', text: 'Play the riff three times and the ending. If the eighth notes feel fast, lower the speed and use alternate picking.', bars: [0, 8] },
      ],
    },
  ],
  patches: { teacher: CRUNCH },
});

// 7. Power Chords ----------------------------------------------------------------------------------------------------------
const powerChords = defineLesson({
  id: 'guitar-power-chords',
  instrument: 'guitar',
  title: 'Power Chords',
  level: 'intermediate',
  summary: 'Two-finger rock chords that move anywhere on the neck, with palm-muted eighths.',
  tempo: 110,
  key: { root: 4, mode: 'minor' },
  teacher: [strum('E5 E5 G5 A5 E5 E5 C5 D5 E5 E5 G5 A5 C5 D5 E5 E5', 'DDDDDDDD', 4, 0, 6)],
  chords: chordsOf('E5 E5 G5 A5 E5 E5 C5 D5 E5 E5 G5 A5 C5 D5 E5 E5', 4),
  sections: sectionsOf([['Verse', 8], ['Chorus', 8]]),
  band: { style: 'rock' },
  patches: { teacher: CRUNCH },
  chapters: [
    {
      title: 'The shape',
      steps: [
        { title: 'Root and fifth', text: 'A power chord is just two notes, a root and the fifth above it, often with the root doubled an octave up. With no third it is neither major nor minor, which is why it sounds so solid through distortion.', show: { chord: 'G5' }, view: 'grids' },
        { title: 'Move it anywhere', text: 'Put finger 1 on the root on string 6 and fingers 3 and 4 two frets higher on strings 5 and 4. The same shape on fret 3 is G5, on fret 5 is A5. On string 5 the shape gives C5 and D5.', show: { chord: 'A5' } },
      ],
    },
    {
      title: 'Rock rhythm',
      steps: [
        { title: 'Palm muting', text: 'Rest the edge of your picking hand on the strings right by the bridge and play steady downstrokes. The notes become a tight chug. Lift the palm for the last chord of a phrase to let it ring.', bars: [0, 4] },
        { title: 'Verse and chorus', text: 'Play the verse and chorus with all downstrokes. Slide between shapes with finger 1 staying in contact with string 6.', bars: [0, 16] },
      ],
    },
  ],
});

// 8. Barre Chords -----------------------------------------------------------------------------------------------------------
const barre = defineLesson({
  id: 'guitar-barre-chords',
  instrument: 'guitar',
  title: 'Barre Chords',
  level: 'intermediate',
  summary: 'F and B minor: the index finger as a capo, and two movable shapes.',
  tempo: 76,
  teacher: [strum('C Am F G C Am F G Bm G D A Bm G D A', 'D-DU-UDU', 4)],
  chords: chordsOf('C Am F G C Am F G Bm G D A Bm G D A', 4),
  sections: sectionsOf([['F major', 8], ['B minor', 8]]),
  band: { style: 'pop' },
  chapters: [
    {
      title: 'The F chord',
      steps: [
        { title: 'Finger 1 as a capo', text: 'Lay your first finger flat across all six strings at fret 1. Roll it slightly onto its bony side, and keep it close to the fret. Pluck each string to check it rings.', show: { chord: 'F' }, view: 'grids' },
        { title: 'Add the E shape', text: 'Now add an E major shape with fingers 2, 3 and 4 above the barre. The thumb sits behind the neck, opposite finger 2; squeeze gently, pulling back with the arm rather than pressing with the thumb.', bars: [0, 8] },
      ],
    },
    {
      title: 'B minor',
      steps: [
        { title: 'The A minor shape, moved up', text: 'B minor barres string 5 to string 1 at fret 2 and puts an A minor shape two frets higher with fingers 2, 3 and 4. Mute string 6 with the tip of finger 1.', show: { chord: 'Bm' }, view: 'grids' },
        { title: 'Bm, G, D, A', text: 'This progression mixes the barre chord with open chords. Keep your hand relaxed between chords: squeeze only while the chord sounds.', bars: [8, 16] },
      ],
    },
  ],
});

// 9. Blues Lead --------------------------------------------------------------------------------------------------------------
const bluesLead = defineLesson({
  id: 'guitar-blues-lead',
  instrument: 'guitar',
  title: 'Blues Lead',
  level: 'intermediate',
  summary: 'The A minor pentatonic box at the fifth fret and a 12-bar solo built from it.',
  tempo: 96,
  key: { root: 9, mode: 'minor' },
  defaultView: 'tab',
  patches: { teacher: ELECTRIC },
  teacher: [
    line(
      'A4:qt C5:et A4:qt G4:et E4:h | G4:qt E4:et D4:qt C4:et A3:h | C4:qt D4:et E4:qt G4:et A4:q r:q | C5:qt A4:et G4:q A4:h | ' +
        'C5:qt A4:et G4:q E4:q D4:q | D4:h r:h | E4:qt G4:et A4:q r:h | A4:qt C5:et A4:qt G4:et A4:h | ' +
        'G4:q E4:q D4:q E4:q | D4:qt C4:et A3:q C4:q D4:q | A3:h. r:q | E4:qt D4:et C4:qt A3:et G3:h',
      0,
      5,
    ),
  ],
  chords: chordsOf('A7 A7 A7 A7 D7 D7 A7 A7 E7 D7 A7 E7', 4),
  sections: sectionsOf([['First four', 4], ['Second four', 4], ['Turnaround', 4]]),
  band: { style: 'shuffle' },
  chapters: [
    {
      title: 'The pentatonic box',
      steps: [
        { title: 'Five notes', text: 'The minor pentatonic scale has five notes: in A they are A, C, D, E and G. At the fifth fret they form a box: frets 5 and 8 on strings 6, 1 and 2, frets 5 and 7 on strings 5, 4 and 3.', show: { notes: [fret(6, 5, 1), fret(6, 8, 4), fret(5, 5, 1), fret(5, 7, 3), fret(4, 5, 1), fret(4, 7, 3), fret(3, 5, 1), fret(3, 7, 3), fret(2, 5, 1), fret(2, 8, 4), fret(1, 5, 1), fret(1, 8, 4)] } },
        { title: 'Finger 1 at fret 5', text: 'Keep finger 1 at the fifth fret and let the other fingers reach: finger 3 for fret 7, finger 4 for fret 8. Every note in the box is under a finger.' },
      ],
    },
    {
      title: 'The solo',
      steps: [
        { title: 'Swing the eighths', text: 'Like all shuffles, the eighths are long-short. The first phrase falls from A down to E; listen to the teacher, then copy.', bars: [0, 4] },
        { title: 'Over the IV chord', text: 'When the band moves to D7 the same notes still work. Leave space after phrases so the band can answer.', bars: [4, 8] },
        { title: 'Turnaround', text: 'The last phrase walks down to G on string 4 to lead back to the top. Play all 12 bars round with Cycle on and make the licks your own.', bars: [8, 12] },
      ],
    },
  ],
});

// 10. Fingerpicking ---------------------------------------------------------------------------------------------------------
const fingerpicking = defineLesson({
  id: 'guitar-fingerpicking',
  instrument: 'guitar',
  title: 'Fingerpicking',
  level: 'intermediate',
  summary: 'Thumb on the bass, fingers on the treble: a rolling pattern over open chords.',
  tempo: 76,
  patches: { teacher: NYLON },
  teacher: [
    pick('C Am', 'B - B - B - B -', 4, 0),
    pick('C Am Em G C Am Dm G7', 'B 3 2 3 1 3 2 3', 4, bar(2)),
  ],
  chords: chordsOf('C Am C Am Em G C Am Dm G7', 4),
  sections: sectionsOf([['Thumb', 2], ['Pattern', 8]]),
  band: { style: 'none', bass: false, pad: true },
  chapters: [
    {
      title: 'The picking hand',
      steps: [
        { title: 'Names for fingers', text: 'Fingerpickers call the thumb p, the index i, the middle m and the ring finger a. The thumb looks after the three bass strings; i, m and a take strings 3, 2 and 1.' },
        { title: 'Thumb alone', text: 'Hold C and play the root with your thumb on each beat: string 5 for C, string 5 for A minor. Let the notes ring into each other.', bars: [0, 2] },
      ],
    },
    {
      title: 'The pattern',
      steps: [
        { title: 'Bass, 3, 2, 3, 1, 3, 2, 3', text: 'After the bass note the fingers roll: i on string 3, m on string 2, i, a on string 1, i, m, i. Eight even eighth notes per bar.', bars: [2, 4] },
        { title: 'Through the chords', text: 'The thumb always finds the chord\'s root: string 5 for C and A minor, string 6 for E minor and G, string 4 for D minor. Play the whole progression slowly and evenly.', bars: [2, 10] },
      ],
    },
  ],
});

// 11. Rock Riffs ------------------------------------------------------------------------------------------------------------
const riffA = 'E2:e E2:e G2:e E2:e A2:e E2:e G2:e A2:e | E2:e E2:e G2:e E2:e B2:e A2:e G2:e E2:e';
const rockRiffs = defineLesson({
  id: 'guitar-rock-riffs',
  instrument: 'guitar',
  title: 'Rock Riffs',
  level: 'intermediate',
  summary: 'An original single-note riff and a power-chord chorus, rock band style.',
  tempo: 118,
  key: { root: 4, mode: 'minor' },
  defaultView: 'tab',
  patches: { teacher: CRUNCH },
  teacher: [
    line(`${riffA} | ${riffA}`),
    strum('G5:2 A5:2 E5 G5:2 A5:2 B5', 'D-D-DDD-', 4, bar(4), 6),
    line(`${riffA} | E2:e E2:e G2:e E2:e A2:e B2:e D3:e B2:e | E2:w`, bar(8)),
  ],
  chords: chordsOf('E5 E5 E5 E5 G5:2 A5:2 E5 G5:2 A5:2 B5 E5 E5 E5 E5', 4),
  sections: sectionsOf([['Riff', 4], ['Chorus', 4], ['Riff and ending', 4]]),
  band: { style: 'rock' },
  chapters: [
    {
      title: 'The riff',
      steps: [
        { title: 'Open E pedal', text: 'This riff keeps coming back to the open low E, with fretted notes in between. The E acts as a pedal note: hit it hard and keep it tight.', bars: [0, 2] },
        { title: 'Two endings', text: 'The first bar ends climbing G to A, the second turns around on B, A, G, E. Learn both and the riff is done.', bars: [0, 4] },
      ],
    },
    {
      title: 'The chorus',
      steps: [
        { title: 'Power chords', text: 'The chorus switches to power chords: G5, A5 and E5, then G5, A5 and B5. Use downstrokes and let the long chords ring.', bars: [4, 8], view: 'chords' },
        { title: 'Play the song', text: 'Riff, chorus, riff and the ending. Keep the eighth notes locked to the hi-hat.', bars: [0, 12] },
      ],
    },
  ],
});

// 12. Chord Changes Workout -----------------------------------------------------------------------------------------------------
const workout = defineLesson({
  id: 'guitar-chord-workout',
  instrument: 'guitar',
  title: 'Chord Changes Workout',
  level: 'intermediate',
  summary: 'Pairs of chords changed every bar, then every two beats, to build speed.',
  tempo: 80,
  teacher: [strum('G C G C D G D G Em C Em C Am D Am D G:2 C:2 D:2 G:2 Em:2 Am:2 D:2 G:2', 'D-D-D-D-', 4)],
  chords: chordsOf('G C G C D G D G Em C Em C Am D Am D G:2 C:2 D:2 G:2 Em:2 Am:2 D:2 G:2', 4),
  sections: sectionsOf([['G and C', 4], ['D and G', 4], ['Em and C', 4], ['Am and D', 4], ['Two beats each', 4]]),
  band: { style: 'pop' },
  chapters: [
    {
      title: 'Practising changes',
      steps: [
        { title: 'One change at a time', text: 'Most trouble with songs is really trouble with one change. Work on pairs: play each chord for a bar and switch on the bar line, without stopping the strum.', bars: [0, 4] },
        { title: 'Anchor fingers', text: 'Look for a finger that stays put. Between G and D, finger 3 stays on fret 3 of string 2 if you play G with fingers 2, 3 and 4. Between Em and C, finger 2 stays on fret 2.', bars: [4, 12] },
      ],
    },
    {
      title: 'Faster',
      steps: [
        { title: 'Am and D', text: 'Am to D is a hard change: finger 1 stays on string 2 near fret 1 and slides a little; the rest jump. Use Cycle and the speed slider.', bars: [12, 16] },
        { title: 'Two beats each', text: 'Now the chords change every two beats. Strum on beats 1 and 3 only if you need more time. When this feels easy, raise the speed to 100 %.', bars: [16, 20] },
      ],
    },
  ],
});

export const GUITAR_LESSONS: Lesson[] = [intro, gcd, strumming, minors, melodies, readingTab, powerChords, barre, bluesLead, fingerpicking, rockRiffs, workout];
