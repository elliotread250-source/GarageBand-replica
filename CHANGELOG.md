# Changelog

All notable changes to GarageBand Replica are recorded here. Versions follow semantic versioning.

## Unreleased

### Added

- Compose a Song: describe a song in your own words (style, mood, instruments, key, tempo, length or a melody
  as note names) and the composer writes it as a full arrangement with a drummer, chords, bass, melody, pads
  and sections. Try Another, add to the open project, or build it around a melody you played. Runs on the
  computer, free and offline.
- Tutorials (Help > Tutorials, and in the Project Chooser): seven hands-on lessons for the studio (Play the
  Piano, Choose Your Sound, Record Your Playing, Edit Notes in the Piano Roll, Make a Song with the Composer,
  Drums and Loops, Mix and Share). A coach rings the control to use and moves on when you have done each step;
  Show Me does a step for you.
- Turn a Recording into Instruments: choose an MP3 (or WAV, M4A, FLAC, OGG) and the app finds its tempo, key,
  chords, bass, tune and drum pattern, then rebuilds the song with its own instruments as a band, electronic
  set, orchestra or solo piano, with the original kept on a muted track for comparison.
- Movies: import or drop an MP4 (or MOV, M4V, WebM) and its frames run along the movie track at the top,
  with a movie window you can drag and resize.

### Changed

- The Piano Roll's keyboard looks and plays like a real piano: click or drag across it to play, and the keys
  light up while you play from anywhere (Musical Typing, the on-screen piano or a MIDI keyboard).
- Dragging the playhead along the ruler moves it smoothly to exactly where you point instead of jumping to
  the grid.
- The recording colour is a softer, see-through red.

### Fixed

- Keys and Space keep working after clicking a button.
- Track volume sliders now move with the arrow keys (1 dB a press, 6 dB with Page Up and Page Down) instead of
  the arrows selecting tracks and regions.

## 1.0.0 (2026-12-02)

The complete studio: every phase of the specification from audio tracks to Learn to Play.

### Added

- Instruments (Phase 6): thirteen more engines (FM, wavetable, organ, electric piano, clav, tape keys, acoustic
  kit, drum machine, plucked string, studio strings and horns, vocal synth, arpeggiator, layers) and the
  591-patch library, every patch loudness-checked through its own effects, with Smart Controls faces.
- Drummer (Phase 7): 31 drummers in seven styles with eight presets each, drummer tracks and yellow regions,
  the Drummer Editor (XY pad, kit pieces, fills, swing, follow, details) and Convert to MIDI.
- Loops (Phase 8): 3,359 loops in eleven packs, the Loop Browser with in-key, in-time preview, green, blue and
  yellow loops, sound packs and Add Region to Loop Library. Voice, Hip Hop, Electronic and Songwriter templates.
- Automation and global tracks (Phase 9): lanes for every parameter, curves, touch-write, fade-out, arrangement
  sections that move, copy and delete, tempo ramps, transposition, movie and master tracks.
- Sharing (Phase 10): FLAC, Ogg Opus and AAC export, ringtones, stems, MIDI files, project archives (.gbrz) and
  movie export.
- Score (Phase 10): notation for any MIDI region with note entry and editing, Print and Export Score as PDF.
- Learn to Play (Phase 10): 15 piano and 12 guitar lessons, the full-window lesson view with every notation
  view, animated keyboard and fretboard, speed, cycle sections and mixer, How Did I Play? scoring for MIDI and
  audio input with history and review, and My Songs.
- Polish (Phase 11): Track Colour, Change Icon, Freeze (and Track Lock freezing), the Groove Track, Cut
  Section, tempo and transposition point commands, locators and cycle moves, Play from Selection, Preview,
  Print Score, the bundled User Guide (F1), the Getting Started tour, Check for Updates, shortcut remapping,
  Quick Help for every labelled control and transport announcements for screen readers.

- Audio tracks: audio regions with waveforms, per-project Audio Files folders (untitled projects keep theirs
  until the first save), missing-file hatching and Locate to relink.
- Import of WAV, AIFF, FLAC, MP3, M4A and Ogg (copied into the project) and of Standard MIDI Files (tracks per
  channel with General MIDI patches, tempo and time signature) from File > Import, Ctrl+Shift+I or Explorer.
- Live input: Input 1..N or pairs, Record Level, Automatic Level Control, Noise Gate, Monitoring, Feedback
  Protection with Monitoring Off / Monitoring On; a sheet when Windows blocks the microphone.
- Audio recording streamed to disk at 24 or 16 bit, latency-compensated, with take folders on cycle passes
  (Take N, Delete, Unpack Takes to New Tracks), multitrack and punch-in by cycle; disk-space guard.
- Record > Calibrate Latency.
- Audio Editor: waveform with marquee delete, split and preview, trimming; Gain, Reverse, Transpose, Time
  Quantize, Follow Tempo & Pitch; Pitch Correction, Limit to Key and Flex (markers on transients).
- Tuner window (±1 cent, A4 415-466 Hz, optional output mute).
- Join for audio regions (contiguous pieces merge; anything else is bounced to a new file).
- Effects: 51 plug-ins in twelve categories (EQ, dynamics, modulation, delay, distortion, filter, pitch,
  reverb, imaging, specialized, utility, amps and pedals), each with an editor window, factory presets, user
  presets, Compare and typed values; plug-in delay compensation for every track and the click.
- Smart Controls Track and Master tabs, EQ view with a live analyzer, master inserts, 16 master patches, Master
  Echo and Master Reverb editors.
- Amp Designer (25 amps, 25 cabinets, 7 microphones with a placement grid, 5 EQ types, 10 reverbs, tremolo and
  vibrato, 43 rig presets) and Bass Amp Designer (4 models, 8 cabinets, compressor, graphic or parametric EQ,
  amp/DI/blend, 21 presets).
- Pedalboard: 39 pedals with a browser, a Bus A/B router with Splitter and Mixer, treadles with mouse-wheel
  control, footswitches, 8 macros for MIDI controllers (expression pedal on Macro 1), 42 presets.
- Library for audio tracks: 113 patches (Voice, Acoustic Guitar, electric guitar and bass categories, Drums and
  Percussion, Studio Instruments) with Smart Controls built from each chain. New microphone tracks start with
  Natural Vocal; guitar or bass tracks with Clean Combo and the input gate on.
- Window > Show Amp Designer and Show Pedalboard.
- Amp Collection template.

### Changed

- Input monitoring sounds only on the selected or record-enabled track, so several tracks can share an input.
- Faster amp cabinets (zero-latency partitioned convolution) and bass amp.
- Accessibility: higher-contrast accent colours, named controls and roles; axe-core checks run in the UI tests.

## 0.1.0 (2026-12-02)

First installable build: play, record and edit software instruments, then export the song.

### Added

- Phase 0 skeleton: pnpm monorepo, Electron shell with a sandboxed renderer, strict CSP and cross-origin
  isolation, typed and validated IPC, persistent settings, rotating logs.
- Main window layout: custom title bar, complete menu bar, control bar with LCD, Library, tracks area,
  Smart Controls / Editor bottom pane, Loop Browser / Note Pad / Media Browser right pane, resizable dividers.
- Project Chooser with seven template tiles and the Details area (tempo, tap tempo, key, time signature,
  input and output device).
- Command system with the full Windows shortcut map, Quick Help, searchable keyboard shortcut sheet,
  Settings window (six tabs), About box with the Apple disclaimer.
- Per-user NSIS installer and portable zips for x64 and ARM64, built by GitHub Actions.
- Audio engine (`@gbr/engine`): allocation-free block renderer running in an AudioWorklet, lock-free command
  queue, shared-memory meters, tempo map with ramps, sample-accurate scheduling, mixer with click-free gain, pan,
  mute and solo, post-fader echo and reverb sends, device-stage safety limiter, offline renderer and WAV codec.
- Analog synthesiser (three oscillators, sub, noise, sync, ring, FM, unison, two filters, three envelopes,
  three LFOs, ten-slot modulation matrix, glide, drift, chorus, drive).
- Metronome with four click sounds and count-in; transport play, stop, bar moves, cycle.
- Musical Typing with the full key map, on-screen piano, Web MIDI input from every connected keyboard.
- Master volume with output meter and clip light, LCD with live position, MIDI activity dot and CPU meter.
- Audio device hot-plug handling, measured latency and MIDI status in Settings.
- Project document model with unlimited named undo/redo, versioned `.gbrp` format and migrations.
- Project folders with atomic saves, rolling backups (File > Project Backups), crash recovery, Open Recent,
  Revert to Saved, unsaved-changes prompts, and opening projects from Explorer.
- Tracks area: track headers (mute, solo, record enable, monitoring, lock, volume with meter, pan, rename,
  reorder), MIDI regions (create, move, copy, trim, loop, split, join, delete and move, rename, mute), ruler with
  cycle strip, snap and grid values, alignment guides, zoom, track heights, catch playhead.
- New Track dialog; editable LCD (tempo, key, time signature, position, tap tempo).
- MIDI recording: Record button and R, one-bar count-in, punch-in while playing, cycle recording into takes
  (with a takes menu) or merged into one region, Capture Last Performance.
- Piano Roll editor: draw, select, move, resize, copy, transpose, delete and velocity-edit notes, velocity
  colours, rubber-band selection; region inspector with quantize, strength, swing and transpose; controller lanes
  for modulation, sustain, pitch bend and more.
- SoundFont 2 sampler (E1) and the MIT-licensed FluidR3 General MIDI SoundFont, downloaded at build time and
  pinned by SHA-256.
- Library pane with 109 curated patches and the full General MIDI bank, search, keyboard stepping, user patches
  (save, delete, reveal) and Compare; Smart Controls with per-patch knob layouts, Revert and plug-in slots.
- Keyboard Collection template.
- Share > Export Song to Disk: WAVE and AIFF (16-bit with TPDF dither, or 24-bit) and MP3 (64, 128, 192 or 256
  kbit/s) with title, artist, composer and album tags; cycle area or selected regions only; effect tail; Auto
  Normalize; progress sheet with Cancel and taskbar progress; "Show in Explorer".

### Known limits

- Patches play General MIDI samples or the analog synth until the dedicated instrument engines arrive.
- Audio tracks can be created but not yet recorded into; import, loops, Drummer, automation and the other
  Share items are disabled with "Not available yet".
- The installer is not code-signed, so SmartScreen asks for confirmation.
