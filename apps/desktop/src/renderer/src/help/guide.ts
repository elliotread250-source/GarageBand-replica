/**
 * The bundled User Guide (spec 20): every part of the app in plain language. Pictures are screenshots the
 * Playwright suite takes of the real app (e2e/guide-shots.spec.ts), stored in the renderer's public/guide.
 */
export interface GuideSection {
  id: string;
  title: string;
  image?: string;
  paragraphs: string[];
}

export const GUIDE: GuideSection[] = [
  {
    id: 'start',
    title: 'Getting started',
    image: 'guide/chooser.jpg',
    paragraphs: [
      'When the app opens you see the Project Chooser. New Project offers seven templates: Empty Project, Keyboard Collection, Amp Collection, Voice, Hip Hop, Electronic and Songwriter. Click one and press Choose, or double-click it. Details lets you set the tempo (type it or tap it), the key and the time signature before the project is made.',
      'Learn to Play opens the piano and guitar lessons. Recent lists the projects you opened lately; double-click one to open it, or right-click it to show it in Explorer or remove it from the list. Open an existing project opens any .gbrp project or .gbrz archive.',
      'Projects are saved as a folder holding a .gbrp file with its Audio Files, Freeze and Movie folders beside it. The app saves a recovery copy every minute; if it closes unexpectedly it offers to restore your work the next time it starts.',
    ],
  },
  {
    id: 'window',
    title: 'The main window',
    image: 'guide/main.jpg',
    paragraphs: [
      'Along the top is the control bar. On the left are the buttons for the Library, Quick Help, Smart Controls and the Editors. In the middle are the transport buttons (go to start or back a bar, forward a bar, stop, play, record and cycle) and the LCD, which shows the playhead in bars and beats or in time, the tempo, the time signature and the key. Click a value in the LCD to change it. On the right are the tuner, count-in and metronome, the master volume with its level meter, and the Note Pad, Loop Browser and Media Browser buttons.',
      'The Library on the left lists sounds for the selected track. Smart Controls and the Editors open along the bottom; the Loop Browser, Note Pad and Media Browser open on the right. Each can be shown or hidden with its button, from the View and Window menus, or with its shortcut.',
      'Turn on Quick Help (the question-mark button) and move the pointer over any control to see what it does and its shortcut.',
    ],
  },
  {
    id: 'tutorials',
    title: 'Tutorials',
    paragraphs: [
      'Help > Tutorials (also in the Project Chooser) teaches the studio hands-on. Pick one and a small coach appears in a corner: it explains one step, rings the button, window or key you need in yellow, and moves on by itself as soon as you have done it. Back goes to the previous step, Skip Step moves on without doing it, Show Me does the step for you, and the minus button makes the coach smaller.',
      'Play the Piano turns your computer keyboard into a piano: middle C, the scale, black keys, the C, F and G chords, octaves, loudness, Twinkle, Twinkle, Little Star and the on-screen piano. It listens to what you actually play (and shows the notes it heard), so it works the same with a USB or MIDI keyboard.',
      'Choose Your Sound covers the Library and Smart Controls. Record Your Playing covers the count-in, recording, listening back, Undo and Quantize. Edit Notes in the Piano Roll covers selecting, moving, lengthening, drawing and deleting notes, Time Quantize and the Score. Make a Song with the Composer, Drums and Loops, and Mix and Share (volume, pan, mute and solo, exporting an MP3) cover the rest.',
      'A tutorial uses the project you have open. If none is open it makes an unsaved one with a grand piano (or a short composed song for Mix and Share). Finished tutorials get a Done tick in the list. For full piano and guitar lessons with a teacher, see Learn to Play in the Project Chooser.',
    ],
  },
  {
    id: 'compose',
    title: 'Compose a Song',
    paragraphs: [
      'The composer writes a whole song from a description. Open it from the Project Chooser (Compose a Song) or with File > Compose a Song (Ctrl+Shift+N). Type what you want in your own words, for example "a sad piano ballad in A minor at 70 bpm with strings", "upbeat house track, 2 minutes" or "lofi beat with a melody C E G A G E", or click one of the examples.',
      'It understands styles (pop, rock, metal, punk, indie, hip hop, trap, lo-fi, house, EDM, techno, synthwave, jazz, blues, funk, disco, R&B, reggae, country, folk, ballad, cinematic, ambient, classical, Latin and gospel), moods (happy, sad, dark, chill, energetic, epic, romantic, mysterious, dreamy, angry), instruments (piano, electric piano, acoustic or electric guitar, bass, drums, strings, violin, cello, synth, pads, organ, brass, sax, flute, choir, voice, bells, marimba, harp, arpeggios), a key ("in E minor"), a tempo ("at 90 bpm"), a length ("2 minutes", "16 bars", "short"), "just" or "only" for a solo instrument, "no drums", "simple" or "busy", "waltz" for 3/4, and a melody written as note names ("melody E G A B A G", octaves optional, like E4). Under the box it shows what it understood and who will play.',
      'Compose makes a project with an Intro, verses, choruses (or drops for dance music), a bridge and an Outro on the arrangement track, a Drummer whose energy rises and falls with the sections, and a track for each part: chords played in the style (strummed, pulsing, stabs, a jazz comp and so on), a bass line on the chord roots, a melody that repeats and varies its phrases, pads and arpeggios. Every part is ordinary MIDI, so you can change a note in the Piano Roll, pick a new sound in the Library, mute a part or move a section.',
      'Try Another writes a different song from the same words; the same words otherwise always make the same song. With a project open you can add the song to it instead: it starts after what is there, in the project\'s tempo and key, and one Undo removes it. Select a MIDI region you played first and tick "Build it around the melody" to make your melody the chorus hook.',
      'The composer runs on this computer. It is free, needs no internet connection and sends nothing anywhere.',
    ],
  },
  {
    id: 'transcribe',
    title: 'Turn a Recording into Instruments',
    paragraphs: [
      'File > Turn a Recording into Instruments (also in the Project Chooser under Compose a Song) listens to a song file, such as an MP3, WAV, M4A, FLAC or OGG, and plays it back with the app\'s own instruments. Choose the file and wait a few seconds while it finds the beat, the key, the chords, the bass line, the tune and the drum pattern.',
      'When it has finished it shows what it heard: the tempo, the key, how many bars, how many tune notes, whether there are drums and the chords in order. Pick who plays it (a band, electronic, an orchestra or just piano) and click Make the Song. You get a project at the song\'s tempo and key with Drums, Bass, Chords and Tune tracks, every part as ordinary MIDI you can edit in the Piano Roll, and the song\'s sections marked on the arrangement track.',
      'Keep the original underneath (on by default) places the recording itself on a muted audio track called Original Recording, lined up with the bars, so you can unmute it and compare or play along.',
      'It works best on songs with a steady beat and a clear tune. It hears one tune line, the main chords and the bass; it does not separate vocals from a busy mix perfectly or pick out every instrument, so expect to tidy a few notes. Like the composer, it runs on this computer, is free and sends nothing anywhere.',
    ],
  },
  {
    id: 'tracks',
    title: 'Tracks',
    paragraphs: [
      'There are three kinds of track: software instrument tracks (green regions) for MIDI, audio tracks (blue for recordings, orange for imported files) and drummer tracks (yellow). Press the plus button above the track headers, or use the Track menu, to add tracks. A project can hold up to 255 tracks.',
      'Each track header has a mute and solo button, a volume slider with a level meter and a pan knob. Configure Track Header adds record enable, input monitoring, track lock and the Groove Track column. Double-click a name, or press Shift+Enter, to rename a track, and drag headers to reorder them.',
      'Right-click a header for more: Change Icon, Assign Track Colour (which also tints the track\'s regions), Duplicate, Delete and Freeze. Locking or freezing a track renders it once with its instrument and effects into the project\'s Freeze folder and plays it from there, which saves processing power. Unlock it to edit it again.',
      'The Groove Track: show the column, click the star on the track whose timing you like, then tick the box on other MIDI or drummer tracks. Their notes move to the groove track\'s hits within a sixteenth of a beat. Untick to play them as written again.',
    ],
  },
  {
    id: 'regions',
    title: 'Regions',
    paragraphs: [
      'Regions are the blocks of music on the tracks. Drag a region to move it (it snaps to the grid), hold Alt while dragging to copy it, drag its lower edges to trim it and its upper right corner to loop it. Edit > Split at Playhead cuts selected regions, Join combines them, and Delete removes them. Everything can be undone with Ctrl+Z.',
      'Double-click in an empty instrument track to make an empty MIDI region. Right-click a region for more commands, including Add to Loop Library and Convert to MIDI for drummer regions.',
      'Snap to Grid, the alignment guides and zoom (the slider above the tracks, or Ctrl and the mouse wheel) help you place regions exactly.',
    ],
  },
  {
    id: 'instruments',
    title: 'Playing instruments',
    paragraphs: [
      'Window > Show Musical Typing turns your computer keyboard into a piano keyboard: the middle row plays white keys, the row above black keys, Z and X move an octave and C and V change the velocity. Window > Show Keyboard shows an on-screen piano you can click. Any MIDI keyboard you plug in plays the selected track straight away; the dot in the LCD flashes when MIDI arrives.',
      'Choose a sound for the selected track in the Library. Sounds are sorted by category; type to search, and use ] and [ to step through them. Smart Controls show the knobs that matter most for the chosen sound, and the plug-ins it uses, which you can change, reorder or bypass.',
    ],
  },
  {
    id: 'recording',
    title: 'Recording',
    paragraphs: [
      'Select a track and press R (or the record button). The metronome counts you in for one bar; you can change that in the Record menu. On instrument tracks your playing becomes a green region. With the cycle area on, each pass becomes a take you can switch between, or the passes merge into one region if you choose Merge in Record > Cycle Recording. Record > Capture Last Performance turns what you just played, even without recording, into a region.',
      'To record a microphone or guitar, add an audio track and choose its input in Smart Controls > Recording Settings, where you also set the record level, Automatic Level Control and the noise gate. Turn on input monitoring to hear yourself. If feedback builds up, monitoring turns off and the app tells you. Record > Calibrate Latency measures your interface so recordings line up with the click.',
    ],
  },
  {
    id: 'editors',
    title: 'Editors',
    image: 'guide/editor.jpg',
    paragraphs: [
      'Piano Roll: double-click to add a note, drag notes to move them, drag their ends to change their length, and change velocity in the inspector or with the velocity slider. Quantize with strength and swing, transpose, and draw modulation, pitch bend and sustain in the controller lanes.',
      'Score: the same notes as notation. Choose the clef, pick a note value and click the staff to enter notes, drag a note up or down to change its pitch, and press Delete to remove it. Print to PDF (or File > Print Score) makes a printable copy.',
      'Audio Editor: trim, reverse and change the gain of an audio region, correct pitch (optionally limited to the key), enable Flex to stretch the time between transients, quantize timing, transpose and make the region follow the project tempo.',
      'Drummer Editor: choose a preset, move the puck between Simple and Complex and between Soft and Loud, choose which pieces of the kit play, and set fills, swing and the amount of detail. Follow makes the kick and snare play along with another track.',
    ],
  },
  {
    id: 'drummer',
    title: 'Drummer',
    paragraphs: [
      'Track > New Drummer Track adds a virtual drummer who plays along with your song. There are 31 drummers in seven styles, each with eight presets and their own kit. Drummer regions are yellow; every region can have its own settings, and the drummer plays fills where your song changes section. Convert to MIDI turns a performance into notes you can edit.',
    ],
  },
  {
    id: 'loops',
    title: 'Loops',
    image: 'guide/loops.jpg',
    paragraphs: [
      'The Loop Browser holds over 3,000 loops. Filter by instrument, genre and mood with the buttons or columns, choose a scale, search by name and mark favourites. Click a loop to hear it in your song\'s tempo and key, in time with the song if it is playing. Drag a loop into the tracks, or double-click it, to add it: green loops become MIDI regions, blue loops audio and yellow loops drummer regions.',
      'Sound Packs installs and removes packs of loops. Edit > Add to Loop Library saves your own MIDI and drummer regions as loops.',
    ],
  },
  {
    id: 'effects',
    title: 'Effects and amps',
    paragraphs: [
      'Every track has plug-in slots in Smart Controls. Click a slot to choose from over fifty effects (EQ, compressors, delays, reverbs, modulation, distortion, pitch, filters and more); each has its own editor and presets. The EQ button opens a large Channel EQ you can drag directly.',
      'Guitar and bass tracks can use Amp Designer and Bass Amp Designer (amps, cabinets, microphones and their placement) and the Pedalboard, which holds up to twenty stompboxes with a splitter and mixer for parallel chains, and macros a MIDI expression pedal can move.',
    ],
  },
  {
    id: 'mixing',
    title: 'Mixing and automation',
    paragraphs: [
      'Balance tracks with their volume sliders and pan knobs, and use the Echo and Reverb sends in Smart Controls to put them in a shared space. Track > Show Master Track gives the master its own plug-ins, volume and patch (for example a final limiter). Watch the master meter: if it turns red the song is clipping.',
      'Press A to show automation. Each track can automate volume, pan, sends, Smart Controls and every plug-in parameter: choose the parameter in the header, click the lane to add points, drag them, and Alt-drag a segment to bend it. Mix > Record Automation writes the moves you make while the song plays. Mix > Create Volume Fade-Out fades the end of the song.',
    ],
  },
  {
    id: 'arrangement',
    title: 'Arrangement, tempo and movies',
    paragraphs: [
      'Track > Show Arrangement Track adds markers such as Intro, Verse and Chorus (Edit > Add Arrangement Marker adds the next one). Drag a marker to move the whole section with everything in it; Alt-drag copies it; deleting a marker deletes its section. Edit > Cut Section removes the cycle area, or the section under the playhead, and closes the gap.',
      'The tempo track holds tempo changes and ramps, and the transposition track transposes the whole song from a point on. Double-click them to add points, or use Edit > Tempo and Edit > Transposition to add a point at the playhead.',
      'File > Movie > Open Movie adds a movie track with thumbnails and a movie window that follows the playhead. Share > Export Movie saves the movie with your song as its soundtrack.',
    ],
  },
  {
    id: 'sharing',
    title: 'Sharing your song',
    image: 'guide/export.jpg',
    paragraphs: [
      'Share > Export Song to Disk saves the song as WAV, AIFF, FLAC, MP3, AAC (where Windows provides the encoder) or Ogg Opus, at the quality you choose, for the whole song or only the cycle area. Auto Normalize raises quiet songs to full level without clipping.',
      'Share also exports a ringtone (up to 40 seconds), every track as its own file (stems), the song as a MIDI file, the project as a single archive file (.gbrz, which File > Open accepts), the score as a PDF, and a movie with your soundtrack.',
    ],
  },
  {
    id: 'learn',
    title: 'Learn to Play',
    image: 'guide/lesson.jpg',
    paragraphs: [
      'Project Chooser > Learn to Play has 15 piano lessons and 12 guitar lessons, from first notes to classical pieces, blues and barre chords. Open a lesson to fill the window: Learn on the left walks through the lesson step by step; Play plays the whole song with the band.',
      'Each step shows the teacher\'s explanation (Read Aloud speaks it), a picture of the fingering or chord, and the music in the notation you choose: chord symbols, chord grids, tablature, standard notation, tab and standard together, either hand of the piano, or note names. The keyboard or fretboard lights up with the notes and fingers to play. Click a coloured song section to loop it, and slow the Speed slider down while you learn.',
      'How did I play? In Play, press Record and play along. Every note is checked: green is right, yellow early or late, red wrong or missed. The bar along the top fills with your score bar by bar, History shows your past scores with your best streak, and Review loops your hardest bars slowly.',
      'My Songs makes a play-along lesson from a MIDI file or from a track of your project. Use Setup for the input (a MIDI keyboard or a real guitar through your audio interface), left-handed fretboards and the player\'s view, and the Mixer to balance the teacher, yourself, the band and the narration.',
    ],
  },
  {
    id: 'settings',
    title: 'Settings',
    paragraphs: [
      'File > Settings (Ctrl+,) has tabs for General (cycle recording mode, Quick Help on launch, density and update checks), Audio/MIDI (output and input devices, buffer size and latency, keyboard sensitivity, MIDI inputs), Metronome (sound, level, when it plays and count-in), Loops, My Info (the name written into exported songs) and Advanced (Auto Normalize, recording bit depth, autosave interval).',
    ],
  },
  {
    id: 'keys',
    title: 'Keyboard shortcuts and accessibility',
    paragraphs: [
      'Help > Keyboard Shortcuts lists every shortcut and lets you search them. Click Change next to a command and press the keys you want instead; Reset puts the original back. Single-letter shortcuts do nothing while you type in a text field or while Musical Typing is open.',
      'Everything can be reached from the keyboard: Tab moves between panes and controls, the arrow keys move within them, and focus is always visible. Controls have names that Narrator reads, and Narrator announces when the song plays, records and stops. Colour-coded states also differ by shape or text, and the app follows Windows\' Reduce motion setting.',
    ],
  },
  {
    id: 'trouble',
    title: 'Troubleshooting',
    paragraphs: [
      'No sound: check the output device in Settings > Audio/MIDI and the master volume. If the app says the system is overloaded, lock (freeze) some tracks or choose a larger buffer size.',
      'No microphone: Windows may be blocking it; the app offers to open the microphone privacy settings. Missing audio files: when a project cannot find a file it asks you to locate it, and remembers the new place.',
      'If something goes wrong, the app explains what happened and how to recover. Its logs are in the GarageBand Replica folder in your AppData, and contain no audio or personal data. Help > Report an Issue opens the project\'s issue page.',
    ],
  },
];

/** Sections whose title or text contains every word of the query. */
export function searchGuide(query: string): GuideSection[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return GUIDE;
  return GUIDE.filter((s) => {
    const text = `${s.title} ${s.paragraphs.join(' ')}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
