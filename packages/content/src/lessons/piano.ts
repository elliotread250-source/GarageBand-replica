import { LESSON_PPQ, type Lesson, type LessonNote } from './types';
import { chordsOf, phrase, pitchOf, repeat } from './dsl';
import { bar, defineLesson, sectionsOf } from './define';

const R = (text: string, at = 0) => phrase(text, at, 'R');
const L = (text: string, at = 0) => phrase(text, at, 'L');
const keys = (names: string, fingers: string, hand: 'L' | 'R' = 'R') =>
  names.split(' ').map((n, i) => ({ pitch: pitchOf(n), finger: Number(fingers[i]), hand }));

// 1. Intro to Piano --------------------------------------------------------------------------------------------
const introPiano = defineLesson({
  id: 'piano-intro',
  instrument: 'piano',
  title: 'Intro to Piano',
  level: 'beginner',
  summary: 'Sit well, find middle C and play your first five notes in C position.',
  tempo: 76,
  teacher: [
    R('C4:q:1 D4:q:2 E4:q:3 F4:q:4 | G4:w:5 | G4:q:5 F4:q:4 E4:q:3 D4:q:2 | C4:w:1'),
    R('C4:q:1 E4:q:3 G4:h:5 | G4:q:5 E4:q:3 C4:h:1 | D4:q:2 E4:q:3 F4:q:4 D4:q:2 | C4:w:1', bar(4)),
  ],
  chords: chordsOf('C G C C | C C G C', 4),
  sections: sectionsOf([['Up and down', 4], ['Skips', 4]]),
  band: { style: 'ballad' },
  chapters: [
    {
      title: 'Getting comfortable',
      steps: [
        { title: 'Sit at the right height', text: 'Sit on the front half of the bench, feet flat on the floor, with your elbows level with the keys or a little above. Sit far enough back that your arms can move freely in front of you. Let your shoulders drop.' },
        { title: 'Shape your hands', text: 'Rest your hands on your knees and look at the natural curve of your fingers. Keep that curve on the keys, as if you were holding a small ball. Play with the tips of your fingers and the side of your thumb.' },
        { title: 'Number your fingers', text: 'Pianists number fingers the same on both hands: the thumb is 1, the index finger 2, the middle finger 3, the ring finger 4 and the little finger 5. The numbers you see on the keys and in the music tell you which finger to use.', show: { notes: keys('C4 D4 E4 F4 G4', '12345') } },
      ],
    },
    {
      title: 'Finding your way',
      steps: [
        { title: 'Black keys come in twos and threes', text: 'Look along the keyboard: the black keys form groups of two and groups of three. Every white key just to the left of a group of two is a C. The C nearest the middle of the keyboard is middle C.', show: { notes: keys('C3 C4 C5', '111') } },
        { title: 'C position', text: 'Put your right thumb on middle C, then let fingers 2, 3, 4 and 5 rest on D, E, F and G. This is C position. Each finger looks after one key, so you never need to look down to find the next note.', show: { notes: keys('C4 D4 E4 F4 G4', '12345') } },
        { title: 'Up and down', text: 'Play C, D, E, F, G one finger at a time, then hold G for four counts. Come back down the same way. Press each key to the bottom and let it rise before the next one, so the notes join without overlapping.', bars: [0, 4] },
        { title: 'Skips', text: 'Now skip a key: C, E, G uses fingers 1, 3 and 5. Skipping makes the tune jump, but your hand stays exactly where it is. Play along with the band and keep counting four beats in every bar.', bars: [4, 8] },
      ],
    },
  ],
});

// 2. Right Hand -------------------------------------------------------------------------------------------------
const rightHand = defineLesson({
  id: 'piano-right-hand',
  instrument: 'piano',
  title: 'Right Hand',
  level: 'beginner',
  summary: 'A first right-hand tune in C position, with steps, skips and long notes.',
  tempo: 84,
  teacher: [
    R('E4:q:3 G4:q:5 F4:q:4 E4:q:3 | D4:q:2 E4:q:3 F4:h:4 | E4:q:3 D4:q:2 C4:q:1 D4:q:2 | E4:w:3'),
    R('E4:q:3 G4:q:5 F4:q:4 E4:q:3 | D4:q:2 F4:q:4 E4:h:3 | D4:q:2 E4:q:3 D4:q:2 G4:q:5 | C4:w:1', bar(4)),
  ],
  chords: chordsOf('C G7:2 F:2 C:2 G:2 C | C G C:2 G:2 C', 4),
  sections: sectionsOf([['Question', 4], ['Answer', 4]]),
  chapters: [
    {
      title: 'The tune',
      steps: [
        { title: 'Hand in place', text: 'Put your right hand in C position with the thumb on middle C. This tune never leaves those five keys, so let your fingers stay close to the keys at all times.', show: { notes: keys('C4 D4 E4 F4 G4', '12345') } },
        { title: 'The question', text: 'The first four bars sound unfinished, like a question. Start on E with finger 3, jump up to G with finger 5, then walk down. Listen to the teacher once, then play along slowly.', bars: [0, 4] },
        { title: 'The answer', text: 'The second half begins the same way but ends on C, which sounds like home. When a phrase ends on the first note of the key it feels finished. Hold the last C for all four counts.', bars: [4, 8] },
      ],
    },
    {
      title: 'Making it sing',
      steps: [
        { title: 'Even fingers', text: 'Your fourth and fifth fingers are weaker than the others. Listen for every note being the same volume. If F or G sounds faint, press from the knuckle rather than from the fingertip alone.' },
        { title: 'Play it through', text: 'Play the whole tune with the band. Keep going even if you miss a note: staying in time matters more than every note being perfect.', bars: [0, 8] },
      ],
    },
  ],
});

// 3. Left Hand --------------------------------------------------------------------------------------------------
const leftHand = defineLesson({
  id: 'piano-left-hand',
  instrument: 'piano',
  title: 'Left Hand',
  level: 'beginner',
  summary: 'Left-hand C position, bass notes and a simple accompaniment.',
  tempo: 80,
  defaultView: 'leftHand',
  teacher: [
    L('C3:q:5 D3:q:4 E3:q:3 F3:q:2 | G3:w:1 | G3:q:1 F3:q:2 E3:q:3 D3:q:4 | C3:w:5'),
    L('C3:h:5 G3:h:1 | C3:h:5 G3:h:1 | F3:h:2 C3:h:5 | G3:h:1 C3:h:5', bar(4)),
    L('C3+G3:w:51 | F3+C3:w:25 | G3+D3:h:14 G3+B2:h:1- | C3+G3:w:51', bar(8)),
  ],
  chords: chordsOf('C G C C | C C F:2 C:2 G:2 C:2 | C F G C', 4),
  sections: sectionsOf([['Five notes', 4], ['Bass line', 4], ['Fifths', 4]]),
  band: { style: 'ballad', bass: false },
  chapters: [
    {
      title: 'Left-hand C position',
      steps: [
        { title: 'Mirror image', text: 'Your left hand is a mirror of your right. Put the little finger (5) on the C below middle C, and fingers 4, 3, 2 and 1 on D, E, F and G. The thumb ends up on G, close to middle C.', show: { notes: keys('C3 D3 E3 F3 G3', '54321', 'L') } },
        { title: 'Walk up and back', text: 'Play C to G and back again, slowly and evenly. The left hand usually plays lower and softer than the melody, so let the notes sound round rather than loud.', bars: [0, 4] },
      ],
    },
    {
      title: 'Accompaniment',
      steps: [
        { title: 'Root and fifth', text: 'Most songs need only a few bass notes. Here you swap between C (finger 5) and G (finger 1). Count "one, two" on C and "three, four" on G.', bars: [4, 8] },
        { title: 'Playing fifths together', text: 'Press C and G at the same moment for a full, open sound called a fifth. For the F chord, stretch finger 2 to F and keep your hand relaxed; for the G chord, the thumb plays G and finger 4 plays D.', bars: [8, 12], show: { notes: keys('C3 G3', '51', 'L') } },
      ],
    },
  ],
});

// 4. Scales -----------------------------------------------------------------------------------------------------
const scales = defineLesson({
  id: 'piano-scales',
  instrument: 'piano',
  title: 'Scales',
  level: 'beginner',
  summary: 'C major and A minor scales with the thumb passing under, hands separately then together.',
  tempo: 72,
  defaultView: 'rightHand',
  teacher: [
    R('C4:q:1 D4:q:2 E4:q:3 F4:q:1 | G4:q:2 A4:q:3 B4:q:4 C5:q:5 | C5:q:5 B4:q:4 A4:q:3 G4:q:2 | F4:q:1 E4:q:3 D4:q:2 C4:q:1'),
    L('C3:q:5 D3:q:4 E3:q:3 F3:q:2 | G3:q:1 A3:q:3 B3:q:2 C4:q:1 | C4:q:1 B3:q:2 A3:q:3 G3:q:1 | F3:q:2 E3:q:3 D3:q:4 C3:q:5', bar(4)),
    R('C4:e:1 D4:e:2 E4:e:3 F4:e:1 G4:e:2 A4:e:3 B4:e:4 C5:e:5 | C5:e:5 B4:e:4 A4:e:3 G4:e:2 F4:e:1 E4:e:3 D4:e:2 C4:e:1', bar(8)),
    L('C3:e:5 D3:e:4 E3:e:3 F3:e:2 G3:e:1 A3:e:3 B3:e:2 C4:e:1 | C4:e:1 B3:e:2 A3:e:3 G3:e:1 F3:e:2 E3:e:3 D3:e:4 C3:e:5', bar(8)),
    R('A4:q:1 B4:q:2 C5:q:3 D5:q:1 | E5:q:2 F5:q:3 G5:q:4 A5:q:5 | A5:q:5 G5:q:4 F5:q:3 E5:q:2 | D5:q:1 C5:q:3 B4:q:2 A4:q:1', bar(10)),
  ],
  chords: chordsOf('C G C:2 G:2 C | C G C:2 G:2 C | C C | Am Em Am:2 E:2 Am', 4),
  sections: sectionsOf([['Right hand', 4], ['Left hand', 4], ['Together', 2], ['A minor', 4]]),
  key: { root: 0, mode: 'major' },
  band: { style: 'none', bass: false, pad: true },
  chapters: [
    {
      title: 'Thumb under',
      steps: [
        { title: 'Eight notes, five fingers', text: 'A scale has eight notes but you only have five fingers, so the thumb passes under. In the right hand play C D E with 1 2 3, then tuck the thumb under to play F, and carry on G A B C with 2 3 4 5.', show: { notes: keys('C4 D4 E4 F4 G4 A4 B4 C5', '12312345') } },
        { title: 'Right hand', text: 'Keep the wrist level as the thumb moves under; the hand glides sideways rather than twisting. Coming down, finger 3 crosses over the thumb from F to E.', bars: [0, 4] },
        { title: 'Left hand', text: 'The left hand starts with finger 5 on C and crosses finger 3 over the thumb from G to A on the way up. On the way down the thumb tucks under from A to G.', bars: [4, 8], view: 'leftHand', show: { notes: keys('C3 D3 E3 F3 G3 A3 B3 C4', '54321321', 'L') } },
      ],
    },
    {
      title: 'Together and in minor',
      steps: [
        { title: 'Hands together', text: 'Both hands now play eighth notes. The thumbs move at different moments, so go slowly: lower the speed slider to 60 % until both hands feel easy.', bars: [8, 10], view: 'bothHands' },
        { title: 'A minor', text: 'A minor uses the same white keys as C major but starts on A. It sounds darker because the pattern of steps is different. The fingering is the same as C major: 1 2 3, thumb under, 1 2 3 4 5.', bars: [10, 14], view: 'rightHand' },
      ],
    },
  ],
});

// 5. Rhythm -----------------------------------------------------------------------------------------------------
const rhythm = defineLesson({
  id: 'piano-rhythm',
  instrument: 'piano',
  title: 'Rhythm',
  level: 'beginner',
  summary: 'Whole, half, quarter and eighth notes, rests and dotted notes, counted out loud.',
  tempo: 88,
  defaultView: 'rightHand',
  teacher: [
    R('C4:w:1 | C4:h:1 G4:h:5 | C4:q:1 E4:q:3 G4:q:5 E4:q:3 | C4:e:1 D4:e:2 E4:e:3 F4:e:4 G4:q:5 r:q'),
    R('G4:q.:5 F4:e:4 E4:q:3 C4:q:1 | D4:q.:2 E4:e:3 D4:h:2 | E4:q:3 r:q G4:q:5 r:q | C4:h.:1 r:q', bar(4)),
    L('C3:w:5 | C3:w:5 | C3:w:5 | G3:w:1 | C3:w:5 | G3:w:1 | C3:w:5 | C3:h.:5 r:q', 0),
  ],
  chords: chordsOf('C C C G | C G C C', 4),
  sections: sectionsOf([['Note values', 4], ['Dots and rests', 4]]),
  band: { style: 'pop' },
  chapters: [
    {
      title: 'Counting',
      steps: [
        { title: 'Beats and bars', text: 'Music is counted in beats grouped into bars. Here every bar has four beats: count "one, two, three, four" out loud, steadily, and press Metronome to hear the click.' },
        { title: 'Long and short', text: 'A whole note lasts four beats, a half note two, a quarter note one, and an eighth note half a beat. Count eighths as "one and two and". Play bar by bar with the teacher.', bars: [0, 4] },
      ],
    },
    {
      title: 'Dots and silence',
      steps: [
        { title: 'Dotted notes', text: 'A dot adds half the note\'s value again: a dotted quarter lasts one and a half beats, so the eighth after it lands on "and". Say "one, two-and" as you play G then F.', bars: [4, 6] },
        { title: 'Rests', text: 'Rests are counted silences. Lift your finger right on the beat where the rest begins, and keep counting so the next note comes in on time.', bars: [6, 8] },
        { title: 'Both hands', text: 'The left hand holds long notes while the right hand moves. Count out loud, and let the band keep you steady.', bars: [0, 8], view: 'bothHands' },
      ],
    },
  ],
});

// 6. Major and Minor Chords -------------------------------------------------------------------------------------
const chords = defineLesson({
  id: 'piano-chords',
  instrument: 'piano',
  title: 'Major & Minor Chords',
  level: 'beginner',
  summary: 'Build major and minor triads and play C, Am, F and G with a bass note.',
  tempo: 84,
  teacher: [
    R('C4+E4+G4:w:135 | C4+Eb4+G4:w:135 | F4+A4+C5:w:135 | F4+Ab4+C5:w:135'),
    repeat('C4+E4+G4:h:135 C4+E4+G4:h:135 | A3+C4+E4:h:135 A3+C4+E4:h:135 | F3+A3+C4:h:135 F3+A3+C4:h:135 | G3+B3+D4:h:135 G3+B3+D4:h:135', 2, bar(4), 'R'),
    L('C3:w:5 | C3:w:5 | F2:w:5 | F2:w:5'),
    repeat('C3:w:5 | A2:w:5 | F2:w:5 | G2:w:5', 2, bar(4), 'L'),
  ],
  chords: chordsOf('C Cm F Fm | C Am F G C Am F G', 4),
  sections: sectionsOf([['Major and minor', 4], ['Progression', 8]]),
  chapters: [
    {
      title: 'Building triads',
      steps: [
        { title: 'Three notes, skip one', text: 'A triad is three notes, each a skip apart. Put fingers 1, 3 and 5 of the right hand on C, E and G. That is a C major chord.', show: { notes: keys('C4 E4 G4', '135') } },
        { title: 'Major to minor', text: 'Lower the middle note by one key, to the black key E flat, and the chord becomes C minor. The bottom note names the chord; the middle note decides whether it sounds bright (major) or sad (minor).', bars: [0, 2], show: { notes: keys('C4 Eb4 G4', '135') } },
        { title: 'Try it on F', text: 'The same shape on F gives F major (F A C); lower A to A flat for F minor. Any white or black key can be the root of a triad.', bars: [2, 4] },
      ],
    },
    {
      title: 'A real progression',
      steps: [
        { title: 'C, A minor, F, G', text: 'These four chords appear in countless songs. A minor (A C E) uses only white keys. Each chord lasts one bar, played twice as half notes.', bars: [4, 8] },
        { title: 'Add the bass', text: 'The left hand plays the root of each chord with finger 5. Move both hands together at the bar line and keep the right hand light.', bars: [4, 12] },
      ],
    },
  ],
});

// 7. Sharps and Flats -------------------------------------------------------------------------------------------
const sharps = defineLesson({
  id: 'piano-sharps-flats',
  instrument: 'piano',
  title: 'Sharps & Flats',
  level: 'beginner',
  summary: 'What the black keys are called and how key signatures work, with tunes in G and F.',
  tempo: 86,
  defaultView: 'rightHand',
  teacher: [
    R('C4:q:1 C#4:q:2 D4:q:3 D#4:q:4 | E4:q:1 F4:q:2 F#4:q:3 G4:q:4 | G4:q:4 Gb4:q:3 F4:q:2 E4:q:1 | Eb4:q:4 D4:q:3 Db4:q:2 C4:q:1'),
    R('G4:q:1 A4:q:2 B4:q:3 D5:q:5 | C5:q:4 B4:q:3 A4:h:2 | B4:q:3 A4:q:2 G4:q:1 F#4:q:2 | G4:w:1', bar(4)),
    R('F4:q:1 G4:q:2 A4:q:3 C5:q:5 | Bb4:q:4 A4:q:3 G4:h:2 | A4:q:3 Bb4:q:4 G4:q:2 E4:q:1 | F4:w:1', bar(8)),
    L('G2:w:5 | C3:h:2 D3:h:1 | G2:h:5 D3:h:1 | G2:w:5', bar(4)),
    L('F2:w:5 | Bb2:h:2 C3:h:1 | F2:h:5 C3:h:1 | F2:w:5', bar(8)),
  ],
  chords: chordsOf('C C C C | G C:2 D:2 G:2 D:2 G | F Bb:2 C:2 F:2 C:2 F', 4),
  sections: sectionsOf([['Half steps', 4], ['In G', 4], ['In F', 4]]),
  chapters: [
    {
      title: 'Black keys',
      steps: [
        { title: 'Half steps', text: 'Moving to the very next key, black or white, is a half step. A sharp (♯) raises a note a half step; a flat (♭) lowers it. So the black key between C and D is both C sharp and D flat.', bars: [0, 4], show: { notes: keys('C4 C#4 D4', '123') } },
        { title: 'Two names, one key', text: 'Which name you use depends on the key of the music. Climbing, we usually write sharps; falling, flats. E to F and B to C have no black key between them, so they are already a half step apart.' },
      ],
    },
    {
      title: 'Key signatures',
      steps: [
        { title: 'G major has F sharp', text: 'A tune in G major uses F sharp instead of F. Rather than writing a sharp every time, the music puts one sharp at the start of each line, the key signature. Play the black key F sharp with finger 2.', bars: [4, 8], show: { notes: keys('G4 A4 B4 C5 D5 F#4', '123452') } },
        { title: 'F major has B flat', text: 'F major has one flat, B flat. Finger 4 reaches up to the black key. Notice how the black key changes the colour of the tune without you moving your hand.', bars: [8, 12], view: 'bothHands' },
      ],
    },
  ],
});

// 8. Playing with Both Hands ------------------------------------------------------------------------------------
const bothHands = defineLesson({
  id: 'piano-both-hands',
  instrument: 'piano',
  title: 'Playing with Both Hands',
  level: 'beginner',
  summary: 'Melody in the right hand over a steady left hand, building up in three stages.',
  tempo: 88,
  teacher: [
    R('E4:q:3 E4:q:3 G4:q:5 E4:q:3 | D4:q:2 C4:q:1 D4:h:2 | E4:q:3 G4:q:5 F4:q:4 E4:q:3 | D4:w:2'),
    R('E4:q:3 E4:q:3 G4:q:5 E4:q:3 | D4:q:2 C4:q:1 D4:h:2 | E4:q:3 D4:q:2 D4:q:2 E4:q:3 | C4:w:1', bar(4)),
    L('C3:w:5 | G2:w:5 | C3:w:5 | G2:w:5 | C3:h:5 G2:h:5 | F2:h:5 G2:h:5 | C3:h:5 G2:h:5 | C3:w:5'),
  ],
  chords: chordsOf('C G C G | C:2 G:2 F:2 G:2 C:2 G:2 C', 4),
  sections: sectionsOf([['Verse 1', 4], ['Verse 2', 4]]),
  chapters: [
    {
      title: 'Hands separately',
      steps: [
        { title: 'Melody first', text: 'Learn the right hand on its own until you can play it without stopping. The melody stays in C position.', bars: [0, 8], view: 'rightHand' },
        { title: 'Bass alone', text: 'Now the left hand alone. In the first verse each note lasts the whole bar; in the second verse the bass changes every two beats. Notice where your hand has to move.', bars: [0, 8], view: 'leftHand' },
      ],
    },
    {
      title: 'Putting it together',
      steps: [
        { title: 'Line up the downbeats', text: 'Play both hands, slowly. The left hand only moves on beat one (and beat three in verse 2), so check that both hands land together there. Set the speed to 70 % at first.', bars: [0, 4], view: 'bothHands' },
        { title: 'The whole song', text: 'When the first verse feels easy, play straight through both verses. Your ears will follow the melody; let the left hand look after itself.', bars: [0, 8] },
      ],
    },
  ],
});

// 9. Reading Notation -------------------------------------------------------------------------------------------
const reading = defineLesson({
  id: 'piano-reading',
  instrument: 'piano',
  title: 'Reading Notation',
  level: 'intermediate',
  summary: 'The grand staff, landmark notes, steps and skips, and reading a short piece.',
  tempo: 80,
  defaultView: 'bothHands',
  teacher: [
    R('C4:h:1 G4:h:5 | C5:w:5 | C4:q:1 D4:q:2 E4:q:3 F4:q:4 | G4:q:5 E4:q:3 C4:h:1'),
    R('G4:q:1 A4:q:2 B4:q:3 C5:q:4 | D5:q:5 B4:q:3 G4:h:1 | A4:q:2 C5:q:4 B4:q:3 G4:q:1 | C5:w:4', bar(4)),
    L('C3:h:5 G2:h:5 | F2:w:5 | C3:h:5 A2:h:5 | G2:h:5 C3:h:5', bar(4)),
  ],
  chords: chordsOf('C C C C | C G F:2 G:2 C', 4),
  sections: sectionsOf([['Landmarks', 4], ['Reading piece', 4]]),
  chapters: [
    {
      title: 'The grand staff',
      steps: [
        { title: 'Two staves', text: 'Piano music has two staves joined by a brace. The top one has a treble clef and usually shows the right hand; the bottom one has a bass clef for the left hand. Each line and space is one white key.' },
        { title: 'Landmark notes', text: 'Learn three landmarks and read from them: middle C sits on a short line between the staves; the treble clef curls around the G line; the two dots of the bass clef surround the F line.', bars: [0, 2], show: { notes: keys('F3 C4 G4', '511') } },
        { title: 'Steps and skips', text: 'A note on the next line or space is a step (the next key); line to line or space to space is a skip. Read the shape of the melody, not every letter name.', bars: [2, 4] },
      ],
    },
    {
      title: 'Read a piece',
      steps: [
        { title: 'Read ahead', text: 'Keep your eyes a little ahead of what you play. Before you start, find the highest and lowest notes and decide where your hands will sit.', bars: [4, 8] },
        { title: 'Play it through', text: 'Play the reading piece without stopping. Switch to Easy view if you need the letter names, then switch back and try again.', bars: [4, 8] },
      ],
    },
  ],
});

// 10. Pop Piano Chords and Inversions --------------------------------------------------------------------------
const popChords = defineLesson({
  id: 'piano-pop-chords',
  instrument: 'piano',
  title: 'Pop Piano Chords & Inversions',
  level: 'intermediate',
  summary: 'Smooth voice leading with inversions over the most common pop progression.',
  tempo: 96,
  teacher: [
    R('C4+E4+G4:w:125 | B3+D4+G4:w:125 | C4+E4+A4:w:124 | C4+F4+A4:w:124'),
    repeat('C4+E4+G4:q.:125 C4+E4+G4:q.:125 C4+E4+G4:q:125 | B3+D4+G4:q.:125 B3+D4+G4:q.:125 B3+D4+G4:q:125 | C4+E4+A4:q.:124 C4+E4+A4:q.:124 C4+E4+A4:q:124 | C4+F4+A4:q.:124 C4+F4+A4:q.:124 C4+F4+A4:q:124', 2, bar(4), 'R'),
    repeat('C3+C2:w:15 | G2+G1:w:15 | A2+A1:w:15 | F2+F1:w:15', 3, 0, 'L'),
  ],
  chords: chordsOf('C G/B Am F | C G/B Am F C G/B Am F', 4),
  sections: sectionsOf([['Shapes', 4], ['Verse', 4], ['Chorus', 4]]),
  band: { style: 'pop', pad: true },
  chapters: [
    {
      title: 'Inversions',
      steps: [
        { title: 'The same notes, reordered', text: 'An inversion is a chord with a different note at the bottom. G major is G B D; put the G on top and you get B D G, the first inversion. It sounds like G but sits right next to C major.', show: { notes: keys('B3 D4 G4', '125') } },
        { title: 'Move as little as possible', text: 'From C (C E G) to G (B D G), only two fingers move one key each. Pianists choose inversions so the hand hardly moves; this is called voice leading and it makes chords sound joined up.', bars: [0, 4] },
      ],
    },
    {
      title: 'Groove',
      steps: [
        { title: 'Three-three-two', text: 'Pop players often push chords in a 3 + 3 + 2 rhythm: count "one, two, three, one, two, three, one, two" in eighths and play on each "one". It gives the progression forward motion.', bars: [4, 8] },
        { title: 'Octaves in the left hand', text: 'The left hand plays the root in octaves with fingers 5 and 1. Hold them for the whole bar while the right hand plays the rhythm.', bars: [4, 12] },
      ],
    },
  ],
});

// 11. Blues Piano -----------------------------------------------------------------------------------------------
const bluesLeft = (root: string, five: string, six: string, at: number) =>
  repeat(`${root}+${five}:qt ${root}+${five}:et ${root}+${six}:qt ${root}+${six}:et`, 2, at, 'L').notes.map((n) => ({ ...n, finger: n.pitch === pitchOf(root) ? 5 : n.pitch === pitchOf(five) ? 2 : 1 }));
const bluesBars = ['C', 'C', 'C', 'C', 'F', 'F', 'C', 'C', 'G', 'F', 'C', 'G'];
const bluesLh: LessonNote[] = bluesBars.flatMap((c, i) => {
  const [r, f, s] = c === 'C' ? ['C3', 'G3', 'A3'] : c === 'F' ? ['F2', 'C3', 'D3'] : ['G2', 'D3', 'E3'];
  return bluesLeft(r!, f!, s!, bar(i));
});
const blues = defineLesson({
  id: 'piano-blues',
  instrument: 'piano',
  title: 'Blues Piano',
  level: 'intermediate',
  summary: 'The 12-bar blues in C with a shuffle left hand and a blue-note riff.',
  tempo: 100,
  teacher: [
    { notes: bluesLh, length: bar(12) },
    R('r:h Eb4:et:2 E4:qt:3 G4:q:5 | C5:q:5 r:q r:h | r:h Eb4:et:2 E4:qt:3 G4:q:5 | Bb4:q:4 G4:q:3 r:h'),
    R('r:h Eb4:et:2 E4:qt:3 A4:q:5 | C5:q:5 A4:q:4 r:h | r:h Eb4:et:2 E4:qt:3 G4:q:5 | C5:q:5 r:q r:h', bar(4)),
    R('D5:qt:5 C5:et:4 B4:q:3 G4:h:1 | C5:qt:5 A4:et:3 F4:q:1 r:h | E4:q:2 G4:q:3 C5:q:5 r:q | B4:q:3 D5:q:5 r:h', bar(8)),
  ],
  chords: chordsOf('C7 C7 C7 C7 | F7 F7 C7 C7 | G7 F7 C7 G7', 4),
  sections: sectionsOf([['Bars 1-4', 4], ['Bars 5-8', 4], ['Bars 9-12', 4]]),
  band: { style: 'shuffle' },
  chapters: [
    {
      title: 'The form',
      steps: [
        { title: 'Twelve bars, three chords', text: 'The 12-bar blues uses three chords: four bars of C, two of F, two of C, then G, F, C and G to turn around to the start. Count the bars out loud as the band plays.', bars: [0, 12], view: 'chords' },
        { title: 'Shuffle feel', text: 'Blues swings: each beat is split long-short, like the words "hump-ty". The left-hand pattern rocks between the fifth and the sixth above the root: C and G, then C and A.', bars: [0, 4], view: 'leftHand', show: { notes: keys('C3 G3 A3', '521', 'L') } },
      ],
    },
    {
      title: 'Blue notes',
      steps: [
        { title: 'The slide', text: 'The right-hand riff slides from E flat into E. That crushed half step is the sound of the blues. Play E flat with finger 2 and roll onto E with finger 3.', bars: [0, 2], view: 'rightHand' },
        { title: 'Call and response', text: 'Play the riff, then rest while the band answers. Silence is part of the blues: leave space.', bars: [0, 8], view: 'bothHands' },
        { title: 'The turnaround', text: 'The last four bars bring you back to the top. Practise them alone at 70 % speed, then play the whole 12 bars round and round with Cycle on.', bars: [8, 12] },
      ],
    },
  ],
});

// 12. Classical Piece 1: Prelude in C (J. S. Bach) --------------------------------------------------------------
const preludeBars: [string, string, string, string, string][] = [
  ['C3', 'E3', 'G3', 'C4', 'E4'], ['C3', 'D3', 'A3', 'D4', 'F4'], ['B2', 'D3', 'G3', 'D4', 'F4'], ['C3', 'E3', 'G3', 'C4', 'E4'],
  ['C3', 'E3', 'A3', 'E4', 'A4'], ['C3', 'D3', 'F#3', 'A3', 'D4'], ['B2', 'D3', 'G3', 'D4', 'G4'], ['B2', 'C3', 'E3', 'G3', 'C4'],
  ['A2', 'C3', 'E3', 'G3', 'C4'], ['D2', 'A2', 'D3', 'F#3', 'C4'], ['G2', 'B2', 'D3', 'G3', 'B3'], ['G2', 'Bb2', 'E3', 'G3', 'C#4'],
  ['F2', 'A2', 'D3', 'A3', 'D4'], ['F2', 'Ab2', 'D3', 'F3', 'B3'], ['E2', 'G2', 'C3', 'G3', 'C4'],
];
const sixteenth = LESSON_PPQ / 4;
const prelude: LessonNote[] = [];
preludeBars.forEach((notes, b) => {
  const [n1, n2, n3, n4, n5] = notes.map(pitchOf) as [number, number, number, number, number];
  const t0 = bar(b);
  for (const half of [0, 8]) {
    const t = t0 + half * sixteenth;
    prelude.push({ tick: t, length: 8 * sixteenth - 20, pitch: n1, velocity: 80, hand: 'L', finger: 5 });
    prelude.push({ tick: t + sixteenth, length: 7 * sixteenth - 20, pitch: n2, velocity: 72, hand: 'L', finger: 2 });
    [n3, n4, n5, n3, n4, n5].forEach((p, i) => prelude.push({ tick: t + (2 + i) * sixteenth, length: sixteenth - 10, pitch: p, velocity: 76, hand: 'R', finger: [1, 2, 4][i % 3] }));
  }
});
prelude.push(...R('C4+E4+G4:w:125', bar(15)).notes, ...L('C2+C3:w:51', bar(15)).notes);
const bach = defineLesson({
  id: 'piano-classical-1',
  instrument: 'piano',
  title: 'Classical Piece 1: Prelude in C',
  level: 'advanced',
  summary: 'J. S. Bach\'s flowing broken-chord prelude, shortened and arranged for practice.',
  credit: 'Johann Sebastian Bach (1685-1750), Prelude in C major BWV 846 (1722). The composition is in the public domain; this shortened arrangement was written for this app.',
  tempo: 66,
  teacher: prelude,
  chords: chordsOf('C Dm/C G/B C Am/C D/C G/B Cmaj7/B Am7 D7 G C#dim/G Dm/F Bdim/F C/E C', 4),
  sections: sectionsOf([['Opening', 4], ['Middle', 4], ['Journey', 4], ['Return', 4]]),
  band: { style: 'none', bass: false },
  chapters: [
    {
      title: 'The pattern',
      steps: [
        { title: 'One shape per bar', text: 'Every bar of this prelude is one chord spread out in the same pattern: two notes in the left hand, then three in the right hand played twice. Learn each bar as a chord shape first.', bars: [0, 1], show: { notes: [...keys('C3 E3', '52', 'L'), ...keys('G3 C4 E4', '124')] } },
        { title: 'Hold the bass', text: 'The left hand holds its two notes for the half bar while the right hand ripples. Keep the right hand very even, like water running.', bars: [0, 4] },
      ],
    },
    {
      title: 'The journey',
      steps: [
        { title: 'Small changes', text: 'From bar to bar only one or two notes change. Before playing a bar, look at which fingers move and which stay.', bars: [4, 8] },
        { title: 'Tension and release', text: 'The middle bars wander away from C with sharps and flats, then come home. Let the music swell a little through the tense chords and relax at the end.', bars: [8, 16] },
      ],
    },
  ],
});

// 13. Classical Piece 2: Ode to Joy (Beethoven) -----------------------------------------------------------------
const odeA = 'E4:q:3 E4:q:3 F4:q:4 G4:q:5 | G4:q:5 F4:q:4 E4:q:3 D4:q:2 | C4:q:1 C4:q:1 D4:q:2 E4:q:3';
const ode = defineLesson({
  id: 'piano-classical-2',
  instrument: 'piano',
  title: 'Classical Piece 2: Ode to Joy',
  level: 'beginner',
  summary: 'Beethoven\'s famous theme in C position, with a simple left-hand part.',
  credit: 'Ludwig van Beethoven (1770-1827), theme from the finale of Symphony No. 9 (1824). The composition is in the public domain; this arrangement was written for this app.',
  tempo: 100,
  teacher: [
    R(`${odeA} | E4:q.:3 D4:e:2 D4:h:2`),
    R(`${odeA} | D4:q.:2 C4:e:1 C4:h:1`, bar(4)),
    R('D4:q:2 D4:q:2 E4:q:3 C4:q:1 | D4:q:2 E4:e:3 F4:e:4 E4:q:3 C4:q:1 | D4:q:2 E4:e:3 F4:e:4 E4:q:3 D4:q:2 | C4:q:1 D4:q:2 G3:h:1', bar(8)),
    R(`${odeA} | D4:q.:2 C4:e:1 C4:h:1`, bar(12)),
    L('C3:w:5 | G2:w:5 | C3:w:5 | G2:h:5 G2:h:5 | C3:w:5 | G2:w:5 | C3:w:5 | G2:h:5 C3:h:5'),
    L('G2:w:5 | C3:h:5 G2:h:5 | C3:h:5 G2:h:5 | C3:h:5 G2:h:5 | C3:w:5 | G2:w:5 | C3:w:5 | G2:h:5 C3:h:5', bar(8)),
  ],
  chords: chordsOf('C G C G | C G C G:2 C:2 | G C:2 G:2 C:2 G:2 C:2 G:2 | C G C G:2 C:2', 4),
  sections: sectionsOf([['A', 4], ['A\'', 4], ['B', 4], ['A\'\'', 4]]),
  band: { style: 'folk' },
  chapters: [
    {
      title: 'The theme',
      steps: [
        { title: 'Five fingers are enough', text: 'Almost the whole tune fits in C position. It moves mostly by step, so watch for the repeated notes at the start of each line.', bars: [0, 4], view: 'rightHand' },
        { title: 'The dotted rhythm', text: 'At the end of the first line, E is dotted and D is short: "long-short, long". The second time it lands on C instead, which closes the phrase.', bars: [3, 8], view: 'rightHand' },
      ],
    },
    {
      title: 'The middle',
      steps: [
        { title: 'Reach down to G', text: 'The B section ends on the G below middle C. Stretch your thumb down to it without moving your whole hand, then come back to C position for the last line.', bars: [8, 12] },
        { title: 'With the left hand', text: 'The left hand plays C and G, changing where the harmony changes. Play the whole piece with the band.', bars: [0, 16], view: 'bothHands' },
      ],
    },
  ],
});

// 14. Classical Piece 3: Für Elise theme (Beethoven) -------------------------------------------------------------
const elisePick = 'E5:s:5 D#5:s:4';
const eliseTurn = `E5:s:5 D#5:s:4 E5:s:5 B4:s:2 D5:s:4 C5:s:3`;
const elise = defineLesson({
  id: 'piano-classical-3',
  instrument: 'piano',
  title: 'Classical Piece 3: Für Elise',
  level: 'intermediate',
  summary: 'The opening theme of Beethoven\'s bagatelle, shared between the hands.',
  credit: 'Ludwig van Beethoven (1770-1827), Bagatelle in A minor WoO 59 (1810). The composition is in the public domain; this arrangement of the theme was written for this app.',
  tempo: 66,
  timeSignature: { numerator: 3, denominator: 8 },
  key: { root: 9, mode: 'minor' },
  teacher: [
    R(`r:e r:s r:s ${elisePick} | ${eliseTurn} | A4:e:1 r:s C4:s:1 E4:s:2 A4:s:4 | B4:e:5 r:s E4:s:1 G#4:s:3 B4:s:4 | C5:e:5 r:s E4:s:1 ${elisePick}`),
    R(`${eliseTurn} | A4:e:1 r:s C4:s:1 E4:s:2 A4:s:4 | B4:e:5 r:s E4:s:1 C5:s:4 B4:s:3 | A4:q.:2`, 1440 * 5),
    L('r:q. | r:q. | A2:s:5 E3:s:2 A3:s:1 r:e. | E2:s:5 E3:s:2 G#3:s:1 r:e. | A2:s:5 E3:s:2 A3:s:1 r:e.'),
    L('r:q. | A2:s:5 E3:s:2 A3:s:1 r:e. | E2:s:5 E3:s:2 G#3:s:1 r:e. | A2:s:5 E3:s:2 A3:s:1 r:e.', 1440 * 5),
  ],
  chords: chordsOf('- E Am E Am | E Am E Am', 1.5),
  sections: sectionsOf([['Theme', 5], ['Answer', 4]]),
  band: { style: 'none', bass: false },
  chapters: [
    {
      title: 'The famous turn',
      steps: [
        { title: 'Rocking between E and D sharp', text: 'The theme starts by rocking between E and the black key D sharp with fingers 5 and 4. Keep it light and smooth, then drop down through B, D and C to A.', bars: [0, 2], view: 'rightHand', show: { notes: keys('E5 D#5 B4 D5 C5', '54243') } },
        { title: 'Counting in three-eight', text: 'Each bar has three eighth notes, and the notes here are sixteenths: count "one-and, two-and, three-and". The tune begins on the last "and" of an empty bar, like taking a breath.' },
      ],
    },
    {
      title: 'Sharing between hands',
      steps: [
        { title: 'Left hand answers', text: 'After the right hand lands on A, the left hand plays A, E, A in sixteenths, then the right hand continues upward. The two hands take turns, so the line never stops.', bars: [2, 5], view: 'bothHands' },
        { title: 'The whole theme', text: 'Play the theme and its answer. The second ending turns from B back down to A. Practise at 70 % speed until the hand changes feel seamless.', bars: [0, 9] },
      ],
    },
  ],
});

// 15. Classical Piece 4: Gymnopédie No. 1 (Satie) ---------------------------------------------------------------
const gymnoLh: LessonNote[] = [];
for (let b = 0; b < 20; b++) {
  const t = b * 3 * LESSON_PPQ;
  const even = b % 2 === 0;
  gymnoLh.push(...L(even ? 'G2:q:5 B3+D4+F#4:h:421' : 'D2:q:5 A3+C#4+F#4:h:421', t).notes);
}
const gymno = defineLesson({
  id: 'piano-classical-4',
  instrument: 'piano',
  title: 'Classical Piece 4: Gymnopédie No. 1',
  level: 'intermediate',
  summary: 'Erik Satie\'s slow, floating waltz: a calm left hand and a long melody.',
  credit: 'Erik Satie (1866-1925), Gymnopédie No. 1 (1888). The composition is in the public domain; this shortened arrangement was written for this app.',
  tempo: 72,
  timeSignature: { numerator: 3, denominator: 4 },
  key: { root: 2, mode: 'major' },
  teacher: [
    { notes: gymnoLh, length: 20 * 3 * LESSON_PPQ },
    R('r:h. | r:h. | r:h. | r:h. | r:q F#5:q:3 A5:q:5 | G5:q:4 F#5:q:3 C#5:q:1 | B4:q:1 C#5:q:2 D5:q:3 | A4:h.:1 | F#4:h.:1 | F#4:h.:1 | F#4:h.:1 | F#4:h.:1'),
    R('r:q F#5:q:3 A5:q:5 | G5:q:4 F#5:q:3 C#5:q:1 | B4:q:1 C#5:q:2 D5:q:3 | A4:h.:1 | C#5:h.:2 | F#5:h.:5 | E5:h.:4 | E5:h.:4', 12 * 3 * LESSON_PPQ),
  ],
  chords: chordsOf('Gmaj7 Dmaj7 Gmaj7 Dmaj7 Gmaj7 Dmaj7 Gmaj7 Dmaj7 Gmaj7 Dmaj7 Gmaj7 Dmaj7 Gmaj7 Dmaj7 Gmaj7 Dmaj7 Gmaj7 Dmaj7 Gmaj7 Dmaj7', 3),
  sections: sectionsOf([['Introduction', 4], ['Melody', 8], ['Second phrase', 8]]),
  band: { style: 'none', bass: false },
  chapters: [
    {
      title: 'The left hand',
      steps: [
        { title: 'Bass, then chord', text: 'The left hand alternates two bars over and over: a low bass note on beat one, then a soft chord on beats two and three. Jump down for the bass and back up for the chord without hurrying.', bars: [0, 4], view: 'leftHand', show: { notes: keys('G2 B3 D4 F#4', '5421', 'L') } },
        { title: 'Use the sustain', text: 'Lift your hand gently on each jump. The rocking between the two chords should sound calm and unhurried, like breathing.' },
      ],
    },
    {
      title: 'The melody',
      steps: [
        { title: 'A long line', text: 'The melody enters on beat two of bar five and floats down to a long F sharp. Play it softly and let each long note ring for its full length.', bars: [4, 12], view: 'rightHand' },
        { title: 'Together', text: 'Put the hands together very slowly. The tempo marking means "slow and sorrowful", so there is never any need to rush.', bars: [0, 20], view: 'bothHands' },
      ],
    },
  ],
});

export const PIANO_LESSONS: Lesson[] = [introPiano, rightHand, leftHand, scales, rhythm, chords, sharps, bothHands, reading, popChords, blues, bach, ode, elise, gymno];
