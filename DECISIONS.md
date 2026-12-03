# Decisions

## Answers and assumed defaults (START HERE rule A)

The owner replied once: "for everything I give full permission and I want you to do what you think is best".
Every question therefore takes its default, applied with judgment as recorded here.

| # | Question | Outcome |
| --- | --- | --- |
| 1 | GitHub access | The session is attached to `elliotread250-source/GarageBand-replica` with push rights. Work happens on `claude/vigilant-gauss-7diuez`; `main` is seeded from it and `v*` tags are pushed for releases (covered by the owner's full permission). |
| 2 | Visibility | The specification wants a private repository. The repository was created public by the owner and this session cannot change repository settings (the GitHub proxy refuses settings writes). It stays public until the owner changes it under Settings, General, Danger Zone. Nothing in the repository is secret. Side effect: public repositories get free GitHub Actions minutes, private ones bill Windows runners at 2x. |
| 3 | Name | "GarageBand Replica", defined once as `APP_NAME` in `packages/shared/src/branding.ts`. |
| 4 | Licence | MIT. |
| 5 | Downloads | Yes: a permissively licensed SoundFont and CC0/MIT audio assets, and an LGPL ffmpeg build for the optional Movie pack. Each is recorded in `THIRD_PARTY_NOTICES.md` when added. |
| 6 | Processor targets | x64 and ARM64, shipped as one combined NSIS installer plus one portable zip per architecture. |
| 7 | Code signing | None. The build is unsigned; signing switches on automatically if `CSC_LINK` and `CSC_KEY_PASSWORD` secrets exist. |
| 8 | Phase 12 (VST3) | Skipped. |
| 9 | Installing on the owner's PC | A cloud session cannot reach the PC. The one-line PowerShell command is in the README under "Install". |
| 10 | Model switch | This session cannot change its own model or read usage. On a limit warning it pushes, writes the hand-off note in `PROGRESS.md`, and starts a successor cloud session on Opus 5.5 at max effort that resumes from the note. If that is not possible it posts the agreed line and stops. |

## Deviations from the specification

- TypeScript 6.0, not 7. `typescript-eslint` supports TypeScript below 6.1 at the time of writing, so the
  toolchain is pinned to TypeScript 6.0.x. Strict mode is on everywhere.
- React 19. The specification says "React 18+"; the current stable is 19.
- Everything is bundled. electron-vite bundles main, preload and renderer with all dependencies, so the
  installer ships no `node_modules`. This keeps pnpm workspaces and electron-builder out of each other's way.
- In-app menu bar. The menu bar is drawn in the renderer (not a native Win32 menu) so it can share the
  command registry, show "Not available yet" tooltips and match the dark theme. Windows draws the caption
  buttons through `titleBarOverlay`, which keeps native snap layouts.
- One-click per-user installer. NSIS `oneClick` mode is used because it installs per-user with no
  administrator prompt and supports `/S`. It always creates the desktop shortcut; the "optional" desktop
  shortcut of section 22 would need the assisted installer, which adds an install-mode page.
- Command queue. Real-time parameter changes and live notes go to the audio thread through a lock-free
  SharedArrayBuffer ring. Structural changes (loading a patch, changing the track graph) are posted as
  messages and applied between blocks, because building instruments needs allocation that must not happen
  inside `process()`.
- GitHub CLI. In this cloud session `gh` works through REST only, so Actions runs are polled with
  `gh api` instead of `gh run watch`.
- Railway. The owner's usual GitHub to Railway deployment pipeline does not apply to a Windows desktop
  installer. Releases ship through GitHub Actions and GitHub Releases as section 23 specifies.
- Default instrument patch. New software instrument tracks load "Classic Electric Piano" as the specification
  says. Until the electric piano engine (E6, Phase 6) exists it plays the General MIDI electric piano sample
  from the bundled SoundFont; Phase 6 moves the patch onto E6.
- Sampled patches until Phase 6. The first Library patches are built on the General MIDI SoundFont (with level,
  brightness, envelope and width settings per patch) and on the analog synth. Phase 6 replaces many of them with
  the dedicated engines (E3-E13) while keeping the names, so projects keep working.
- Selection is not part of the document or the undo history (as in GarageBand). Zoom, scroll, selected track,
  grid and track height are saved with the project but do not mark it as edited and are not undoable.
- Native application menu removed. Electron's default menu grabbed the Alt key and added accelerators such as
  Ctrl+R (reload) and Ctrl+Shift+I (developer tools) that do not belong in the product.
- Ruler cycle strip. With Cycle off, dragging in the strip always draws a new cycle area and turns Cycle on; a
  click on the dimmed old area turns it back on. With Cycle on, edges resize, the middle moves, a click toggles.
- Project Backups. Choosing a backup loads it in place of the open project (marked edited); saving then writes
  it over the project. The backup files themselves are never changed.
- Patch loudness. Section 13 asks for patches "balanced to about -12 dBFS RMS at velocity 100". Applied to a
  single note that leaves no headroom: a four-note chord would peak above 0 dBFS. Patches are calibrated so a
  single held note at velocity 100 measures about -16 dBFS RMS (gate: -19 to -13, peak below -4 dBFS), which
  puts a typical chord near -12 dBFS RMS. Struck and plucked sounds have high crest factors, so calibration uses
  -16 dBFS RMS or a -6 dBFS peak, whichever is quieter (gate: peak at most -3 dBFS, and either RMS within -19 to
  -13 or peak-limited). `packages/content/src/patches/levels.json` holds the measured offsets; regenerate with
  `CALIBRATE=1 pnpm exec vitest run packages/content/src/patches` after fetching the SoundFont.
- Export range. "Export cycle area only, or length of selected regions" decides the range: when ticked, the
  cycle area is used if Cycle is on, otherwise the span of the selected regions; when not ticked (or nothing
  qualifies), the song runs from bar 1 to the end of the last region. Either way the effect tail is added until
  the output stays below -90 dB for 0.5 s (at most 10 s). This follows GarageBand, where the checkbox gates the
  cycle area.
- Export runs in a dedicated Web Worker with its own copy of the engine, built from the same messages the live
  engine receives, so the file matches playback. The General MIDI library is shared with it through
  SharedArrayBuffer, not copied. Cancel is a shared-memory flag the render loop checks every block, because the
  loop never yields to messages. The whole song is held in memory while encoding (about 21 MB per stereo
  minute at 32-bit float), which is fine for songs of normal length.
- MP3 encoding uses `@breezystack/lamejs` (a JavaScript port of LAME, LGPL-3.0), which the specification allows
  ("an LGPL-compatible JS encoder"). It is bundled only into the export worker's own script, unmodified and not
  minified, so it can be replaced; the LGPL and GPL texts ship in the app's `licenses` folder and the notice is in
  THIRD_PARTY_NOTICES.md. Tags are ID3v2.3 with UTF-16 text frames (title, artist, composer, album) from
  Settings > My Info, with the export name as the title. WAV gets RIFF INFO tags and AIFF a NAME chunk with the title.
- Export choices (format, quality, bit depth, range checkbox) are remembered for the rest of the session; the
  first export of a session defaults to MP3 High Quality (192 kbit/s) as the specification says.
- Install command. The repository stayed public (the session could not change its visibility), so the README's
  one-line install uses the public GitHub API and needs no GitHub CLI. A second line with `gh` is kept for the
  case where the owner makes the repository private.
- Install folder. electron-builder names a one-click per-user install folder after the npm package
  (`@gbrdesktop`). The NSIS include points fresh installs at `%LOCALAPPDATA%\Programs\GarageBand Replica`
  instead, the path the README and the install command use. CI proves it on every build: it installs the
  new installer silently, checks the folder, content, licences and Start menu shortcut, starts the app for
  15 seconds, then uninstalls silently (`tools/smoke-install.ps1`).
- Releases are published by Actions, not by this session. The cloud session's git proxy refuses tag pushes
  and API writes, so `release.yml` publishes a release whenever the version in `apps/desktop/package.json`
  has none yet: it tests, builds, smoke-installs, then creates the `v<version>` tag on that commit together
  with the release. Bumping the version and pushing is therefore what cuts a release. Pushing a `v*` tag by
  hand still works for the owner.
- Audio region timing. Audio regions keep the same tick-based start, length and offset as MIDI regions; the
  engine maps every output sample to a file position from the region's origin (start minus offset) through
  the tempo map, so seeking, cycling and count-in need no state and all region tools work for audio. Regions
  without Follow Tempo play at the file's own speed; when the tempo changes their tick length is not refitted
  yet (the region may end early or late until the tempo track work of Phase 9).
- Project media. Recordings and imports live in the project's "Audio Files" folder; an untitled project gets a
  private folder under the user-data folder (kept for crash recovery) whose files are copied into the project
  folder on its first save. Imports are stored as WAV (WAV files bit for bit, others converted to 24-bit WAV),
  so playback never depends on a codec. Peaks are computed in memory when a file loads (the Peaks folder stays
  unused until long-project performance work in Phase 11).
- Which tracks record. When any track is armed, armed tracks record (audio and MIDI together); otherwise the
  selected track does. An audio track listens to its input while selected, armed or monitoring.
- Recording placement. A take's region starts where recording started; the round trip (a stored calibration
  for this input and output, else the latency Windows reports) is hidden at the head of the file, so the
  performance lines up with the click. If the input starts a few milliseconds late, the gap is recorded as
  silence so the take still starts on time.
- Feedback protection uses a cheap detector on the audio thread (zero-crossing regularity plus a rising or
  sustained level) rather than a spectral analysis: it fires on a building narrow-band tone within about half
  a second and ignored vibrato singing and plucked notes in tests. Turning monitoring back on from the dialog
  switches protection off for that track, as the person chose to accept the risk.
- Time-stretch and pitch run offline into cached clip variants (WSOLA with attacks copied intact, TD-PSOLA
  for Transpose and Pitch Correction so voices keep their formants), not in the real-time path. The variant
  renders in a worker in well under real time; until it is ready the region keeps playing its previous
  variant (or the file). Flex markers store a source moment and a content tick; audio Time Quantize adds
  implicit markers at detected transients. Pitch Correction and Flex are per track, as in GarageBand.
- Audio Join. Contiguous, unprocessed pieces of one file merge into one region; any other combination is
  rendered (gain, fades, reverse, stretch and pitch included, effects not) into a new file after the
  confirmation "A new audio file will be created."
- Voice, guitar and bass patches for audio tracks arrived with the effects of Phase 5 (see below).
- Pedalboard. Each pedal runs one of the built-in effects (with fixed settings for its character) inside a
  single Pedalboard effect that stores up to 20 slots as plain parameters, so presets, undo, automation and
  Compare need nothing special. A Splitter starts Bus B (copy, or split by frequency at the crossover) and a
  Mixer ends it; without a Mixer the buses are summed at the end. The spec's headline says 36 pedals but its
  list names 39 (Mixer and Splitter included); all 39 are built.
- Pedalboard macros. Eight macros map a MIDI controller number to one pedal control; Macro 1 listens to CC 11
  (expression pedal), the others to CC 21 to 27. A mapped control shows and sets the macro's value. Live MIDI
  reaches the selected audio track only when its patch has a Pedalboard, so playing a keyboard never sends
  notes to an audio track.
- Audio-track patches are chains of built-in effects. Their Smart Controls are generated from the chain (amp
  knobs, pedal stomp switches, EQ, compression, drive and so on, at most ten, then the Echo and Reverb sends), so
  every knob drives a parameter that really exists. Default knob positions are worked out from the designed
  settings, which keeps a freshly loaded patch exactly as designed (this also corrected the master patches,
  whose knobs used to reset their EQ to flat). Guitar and bass patches turn the track's input noise gate on at
  -60 dB. Imported files and old projects keep the dry "No Effects" patch.
- Amp patch levels. A DI guitar varies a lot in level, so amp patches are trimmed with the amp's Output to about
  -18 dB RMS (peaks under -6 dBFS) on a fixed DI-like test signal; the trims live in `audio-levels.json`,
  recalibrated by the content test with CALIBRATE=1, like the instrument patch levels.
- Input monitoring is heard only on the selected or record-enabled track. Several tracks may monitor the same
  input (the Amp Collection template has 14), and hearing all of them at once would make the template useless.
- Performance budget. The engine renders every track on one audio thread (AudioWorklet nodes of one context
  share a thread), so the 4-core budget of spec 1.2 really means one core. The benchmark renders the spec's
  32-track case; typical mixes must fit in one core and are gated in the test, while 16 guitar rigs and a
  convolution-heavy stress case are reported. On this sandbox's slow vCPU guitar rigs need about 1.1 cores, so
  Phase 11 will move the hottest loops (cabinet convolution, oversampling) to WebAssembly SIMD or block-wise
  processing; CI publishes the numbers from the Windows runner on every push.
- Amp cabinets use a zero-latency convolver: the first 64 taps run directly, the remaining 448 as partitioned
  FFT convolution once per 64 samples. It equals the direct FIR sample for sample at a third of the cost, so
  monitoring through an amp adds no latency.
- Multi-threaded rendering (planned for Phase 11). On the Windows CI runner a 32-track vocal mix already needs
  91 % of the single audio thread. All AudioWorklet nodes of one AudioContext share that thread, so the engine
  will split tracks across a pool of workers that render one block ahead into shared memory (one extra
  128-sample block of latency), with the worklet mixing their results; WebAssembly SIMD for the hottest loops
  comes on top.
- Instrument patch library (Phase 6). The 591 designed patches of spec 13 live in four category files under
  `packages/content/src/patches/` (keys, synths, acoustic, drums/world/cinematic), written with small builders,
  one per engine (`build.ts`), and a short-hand for synth settings (`synth-dsl.ts`). Each builder gives its
  engine's Smart Controls face: sampled pianos and acoustic sounds have Bass, Treble, Sustain, Compressor,
  Chorus, Delay, Reverb and Ambience over a fixed effect chain, synths the classic filter and envelope set,
  organs nine drawbars and switches, drum kits one level per piece group. A unit test checks that every patch
  names only processors and parameters the engines really have, within their ranges, so a typo can never
  load as silence. The old curated patches gave way to these; the General MIDI bank under Legacy is unchanged,
  and projects keep the patch they saved.
- Patch loudness. Every instrument patch is rendered through its own effects, arpeggiator and layer and
  trimmed to about -16 dBFS RMS, or a -6 dBFS peak for struck, plucked and short sounds (`levels.json`, rewritten
  by `CALIBRATE=1 npx vitest run packages/content/src/patches/patches.test.ts -t calibrates`; run it twice,
  since drive and amps make level non-linear). Swells are measured over four seconds, percussion with a groove.
  High-gain amp patches trim the amp's Output, because distortion keeps its level whatever goes in.
- Transpose on every engine. The engines from E3 on share a Transpose parameter (plus or minus 36
  semitones) so a layer can sit an octave apart (twelve-string, bouzouki courses, cinematic low octaves), and
  their Level range goes to +24 dB so quiet designs (two drawbars, sparse drips) can still reach the target.
- Short studio articulations (staccato strings, horn stabs) skip the sample's own swell: the attack is cut to
  8 ms and the note gains 6 dB (strings) or 9.5 dB (horns), otherwise a stab barely spoke before it ended.
- A knob that drives several parameters (a kit's toms, a drum machine's two hats) starts where the first
  parameter the patch sets sits, so loading a patch never changes its design.
- Drummer (Phase 7). The 31 drummers, their names, descriptions, presets and patterns are original. A drummer
  region stores only settings and a seed; the content package's generator turns them into notes whenever the
  engine, an export or the lane preview needs them, so the part follows the region's length, the time
  signature and the followed track without stored MIDI. Patterns come in per-genre banks of eight (the
  section sliders), the XY pad's complexity shifts which pattern plays and how much embellishment and ghosting
  is added, and loudness scales velocity (loud acoustic drummers move to the ride). Fills land every eight,
  four or two bars as the amount rises, plus at the end of each region, with a crash on the next downbeat.
  A hit belongs to a region by its place on the grid; feel and looseness only nudge it, so a downbeat played a
  little early is never lost at a region's edge.
- The drummer is a track property (`track.drummer`): choosing one in the Library changes the kit, the track
  name (while it still carries the old drummer's name) and every region's player. The kit can be changed
  separately in the same Library view. Live keys play the selected drummer track's kit.
- Convert to MIDI Region puts the notes on a new instrument track directly below the drummer track, with the
  same kit, volume, pan and sends, and removes the drummer region. The drummer track itself keeps holding only
  drummer regions, which keeps the Drummer Editor and Library simple.
- New Take (Drummer Editor) keeps every setting and draws a new seed, for a fresh variation of the same part.
- Loops (Phase 8). The 3,359 loops are original and generated: each is a recipe (role, progression, rhythm,
  key, scale, seed) played by a composer, or a drummer preset played by the drummer generator, so the installer
  carries no loop audio and every loop is exactly repeatable. Green loops become MIDI regions that follow the
  project key through the region's Transpose (the shortest way, at most six semitones), yellow loops become
  drummer regions, and blue loops are rendered to a WAV in the project when added: two passes are played and
  the second kept, so echoes and releases from the end are already sounding at the start and the loop repeats
  without a seam (tested against a continuous three-pass render). Chord loops play each voice softer, since
  patches are levelled for a single note; chord loops on velocity-insensitive instruments (organ, choir) start
  their new track at -8 to -10 dB.
- The loop preview is a strip of its own in the engine with its own clock: it loops while the song is stopped
  and follows the song position while it plays, so a previewed loop's bar lines meet the song's.
- Sound packs are the eleven genre packs plus My Loops. Removing a pack hides its loops (they are generated, so
  nothing is deleted from disk) and installing it brings them back; the choice is a setting. User loops (Add
  Region to Loop Library, MIDI and drummer regions) are saved as JSON in the user's Loops folder with their
  notes written out. Audio regions cannot be added to the library yet (the command stays off for them).
- Automation (Phase 9). A lane stores breakpoints with a per-segment curve; the engine evaluates every lane
  once per 128-sample block and sets the strip field or processor parameter directly (strip levels every
  block, so automation always wins over the fader's own level; parameters only when they change). Volume
  points are in dB and interpolate in dB; pan in header units. Smart Control lanes are stored in knob
  positions (0..1) and expanded for the engine into the real parameters the knob drives, sampled twelve times
  per segment so exponential maps (cutoff, release) stay smooth. Instrument lanes apply only while the engine
  runs the patch's own instrument, not its synth stand-in. Exports render automation exactly as it plays.
- Automation view (A) replaces each track header's fader and pan with the lane's parameter menu (track,
  Smart Controls, the instrument's and every effect's automatable parameters) and an on/off switch. Clicking a
  lane adds a point, dragging moves the selected points (snapped to the grid), Alt-drag bends a segment, Edit >
  Delete, Copy and Paste work on selected points, and the region title strips still move regions. Mix > Move
  Automation with Regions (on by default) carries the points under a region along when it moves or is copied.
  Mix > Record Automation turns on touch-write: while the song plays, moving a fader, pan or Smart Control
  writes points at the playhead.
- Global tracks (Track > Show ...) sit above the tracks and scroll and zoom with them. Arrangement sections
  move (drag to another section boundary), copy (Alt-drag) and delete with everything in them: regions that
  cross a section edge are split there, and automation moves along. The tempo track's line is drawn from the
  tempo map itself, so ramps look as they play. The master track shows the master volume automation, which
  Mix > Create Volume Fade-Out writes over the last ten seconds of the song.
- The movie track copies the movie into the project's Movie folder, shows thumbnails along the timeline and a
  movie window that follows the playhead (and plays with the song); the movie's soundtrack, when the system
  can decode it, becomes a "Movie Audio" track. Exporting a movie with the song's audio is part of sharing
  (Phase 10).
- Sharing (Phase 10). FLAC uses the app's own encoder (verified bit-exact by decoding with ffmpeg in tests).
  Ogg Opus and AAC come from Chromium's WebCodecs encoders, wrapped in the app's own Ogg and MP4 muxers;
  Opus is always available, AAC only where the operating system provides an encoder (Windows does, through
  Media Foundation; Linux CI does not, so there the dialog says AAC is unavailable instead of writing a
  broken file). Ringtones are AAC in an .m4r capped at 40 seconds. Stems are one WAV per track, rendered the
  same way as the song. A project archive (.gbrz) is an uncompressed ZIP of the project folder that File >
  Open and Explorer accept; it unpacks next to itself. The movie export plays the movie and records its
  picture with the rendered song as the soundtrack into WebM (VP9 and Opus), in real time. Share > Share (the Windows share sheet) stays off: Electron gives no
  access to it.
- Score (Phase 10). Notation is drawn by the app (SVG) from the region's notes: quantized to sixteenths,
  split at bar lines with ties, rests in the gaps, spelled in the project key with accidentals reset per bar,
  grand staff split at middle C. Clicking a staff enters a note of the chosen value, dragging moves it by
  lines and spaces in the key, arrow keys move semitones. PDF printing loads the score into a hidden,
  script-free window and uses Chromium's printer (A4, black on white).
- Learn to Play (Phase 10). There are no videos: each lesson is data (chapters and steps of original text,
  fingered arrangements, chord symbols, sections, a generated band) and the instructor panel shows the step
  text, reads it aloud with the system voices (Web Speech API, which uses the Windows SAPI voices) and draws
  chord grids or fingered keys and frets. The four classical pieces are public-domain compositions (Bach's
  Prelude in C, 1722; Beethoven's Ode to Joy theme, 1824, and Für Elise, 1810; Satie's Gymnopédie No. 1,
  1888, Satie died 1925) in arrangements written for the app; every other lesson's music is original.
- A lesson opens as an ordinary project (Teacher, Bass, Drums, Pad and a record-armed "Me" track), so the
  engine, mixer, recording and export all work unchanged, and Open in GarageBand Replica simply shows it in
  the studio. Speed (50 to 100 %) lowers the project tempo; because the lesson parts are MIDI, pitch is
  unaffected. The lesson mixer sets the track volumes, mutes and solos; voice narration has its own level.
- How Did I Play? matches each played note to the nearest unplayed lesson note of the same pitch: within
  110 ms it is correct, within 280 ms a timing error (half a point), otherwise it is a wrong note (counted
  against you once); lesson notes nobody played are missed. With audio input (guitar) single notes are read
  by the YIN pitch detector in any octave, and chords by comparing the input's chroma vector with the chord's
  notes (cosine 0.7 or better). Whole-song attempts are saved in History (the last 100 per lesson, with date
  and speed); "Review" loops the two lowest-scoring bars at a quarter less speed. Swung parts are written as
  straight eighths, as shuffle music usually is.
- My Songs are stored in settings (up to 30 songs, 20,000 notes per part): from a MIDI file the busiest
  non-drum part becomes yours and the other parts the band (with General MIDI sounds); from a project track
  the other instrument tracks are the band. Sections fall every four bars.
- Freeze (Phase 11). Track Lock and Track > Freeze render the track (instrument, effects and the automation of
  both, before volume, pan and sends) into the project's Freeze folder in the background, keyed by everything
  the sound depends on (regions, patch, tempo map, metre, key, transposition, the groove track and a drummer's
  follow track). While the key matches, the engine plays the file in place of the instrument and the strip's
  volume, pan, sends and their automation still act live; when anything changes the track plays live until
  the next Play refreezes it. Locked tracks cannot be edited. Freeze files travel with Save As; a missing one
  is simply rendered again.
- Groove Track (Phase 11). The groove track's note starts are the hits; a following track's note starts move
  to the nearest hit within a sixteenth, with each note's length kept. Only MIDI and drummer tracks lead or
  follow: moving audio transients to a groove (the spec's audio case) is not done, and audio tracks show no
  checkbox.
- Track colours are twelve named colours (palette indexes 0 to 11 of the 24 the format allows) that tint the
  header and every region of the track; Change Icon offers twelve of the app's icons.
- Updates (Phase 11). Help > Check for Updates and the optional check at launch ask GitHub for the newest
  published release and offer its download page. The app does not download and install updates itself: that
  needs published releases with update metadata, and publishing waits for the owner's release token.
- The User Guide is bundled in the app (searchable, one page per area) and its pictures are screenshots the
  Playwright suite takes of the real app (GUIDE_SHOTS=1 refreshes them). The first-run tour shows once, on the
  first project, and never in UI tests; Help > Getting Started Tour shows it again.
- Shortcut remapping is in Help > Keyboard Shortcuts: Change captures the next key chord, a chord is taken
  from any other command that had it (the sheet says which), Backspace removes a shortcut, and Reset or Reset
  All restores the defaults.
- Accessibility (Phase 11). axe-core runs in the UI tests on the chooser, studio, dialogs, Settings, Loop
  Browser and lessons, and must find no serious or critical problem. To pass contrast, filled accent
  backgrounds behind white text use #0063d1 (5.7:1) and accent text on dark panes #4aa3ff (5.4:1); the bright
  #0a84ff stays for lines and outlines. Quick Help explains any labelled control from its name, title and
  shortcut when no longer help text is written for it. A hidden live region announces playing, recording and
  stopped for Narrator.
- Downloads before a release exists: the CI's installer artifact is public through nightly.link (it needs no
  GitHub sign-in and follows the newest green build of the branch), which the README links. GitHub's own
  artifact links need a signed-in account.
- Compose a Song (after 1.0.0). The composer is rule-based music theory written into the app, not a machine
  learning model or an online service: a description is read with keyword rules (style, mood, instruments,
  key, tempo, length, melody notes), then a seeded generator writes the form, roman-numeral progressions per
  mood and style, comping, bass, a phrase-based melody on chord tones, pads, arpeggios and drummer energy.
  That keeps it free, offline, private, instant and repeatable (the same words make the same song; Try
  Another changes the seed), and every part lands as editable MIDI and drummer regions with real patches.
  It does not write lyrics or sing.
- Turn a Recording into Instruments (after 1.0.0). Transcription is signal processing written into the engine
  package, not a model or service: a semitone pitchgram from an STFT, spectral-flux onsets in three bands, a
  comb-filter tempo search with a prior around 112 BPM and a least-squares grid fit, Krumhansl key finding,
  Viterbi over 24 triads for chords, harmonic salience for bass, Viterbi for one tune line and a sixteenth
  grid for kick, snare and hats (with decay, flatness and presence checks so bass notes do not read as kicks).
  It runs in a Web Worker so the window stays responsive, a three-minute song takes a few seconds, and it is
  free, offline and private. The result is honest about its limits: one tune line, main triads, no source
  separation. The original file is kept on a muted track lined up to bar 1 so the user can compare.
- Interactive tutorials (after 1.0.0). Seven hands-on tutorials run inside the studio instead of as videos or a
  separate mode: a coach panel explains one step at a time, rings the control in question, and advances only
  when the app sees the step done (notes and chords from any live source, store changes, undo labels, an
  export finishing). That teaches the real controls, works with a MIDI keyboard as well as Musical Typing, and
  needs no extra assets. Show Me performs a step for anyone stuck; Skip Step never blocks. The coach sits
  above dialogs (so Show Me works while one is open) and picks the screen corner that covers least of the
  ringed control, toasts and the open dialog's controls. Completion ticks are kept in browser storage, not in
  settings, because losing them costs nothing. Tutorials that point at editors close Musical Typing first, and
  steps that ask for single-letter shortcuts (E, Y, O) hand the keyboard back from Musical Typing, which
  otherwise plays those letters as notes.
- Track volume sliders take arrow keys in decibels (1 dB, Shift 0.1 dB, Page keys 6 dB) and keep them from
  the app's arrow-key shortcuts. Found by the Mix tutorial's test: arrow keys used to select tracks and
  regions instead, and the slider's 0.001 step was too fine to change the level anyway.
- Windows installer built on Linux without Wine (after 1.0.0, while the owner's GitHub account blocks every
  Actions job). electron-builder runs the NSIS uninstaller generator under Wine, and Wine crashes on start in
  the cloud sandbox (Ubuntu's 9.0 and electron-builder's bundled 11.0 alike). electron-builder already ships a
  pure JavaScript reader that pulls the uninstaller out of the generator file, used on macOS Catalina;
  `tools/package-win-linux.mjs` switches that path on at run time instead of patching node_modules, so the
  result is the same installer CI makes (name, icon and version resources, per-user one-click NSIS, the
  SoundFont) apart from code signing, which CI does not do either without the owner's certificate. The
  Windows CI job stays the reference build because it also runs the tests and the install smoke test on
  Windows. The script depends on an electron-builder internal; it fails loudly if that moves.
