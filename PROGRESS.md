# Progress

## Hand-off note (read this first when resuming)

- After 1.0.0 (unreleased, on the working branch): Compose a Song (a rule-based composer in
  `packages/content/src/compose`, UI in `apps/desktop/src/renderer/src/compose`), Turn a Recording into
  Instruments (transcription in `packages/engine/src/transcribe.ts`, run in a worker from
  `renderer/src/transcribe`), seven hands-on Tutorials with a coach that advances when each step is done
  (`renderer/src/tutorials`: `content.ts` holds the steps and their checks, `engine.ts` watches notes, stores
  and edits), MP4 movies with a filmstrip and movie window, a Piano Roll keyboard that plays like a piano, a
  softer recording red and free playhead dragging. All of it runs offline and is covered by unit and UI tests.
- CI is blocked by the owner's GitHub account, not the code: since 2026-12-02 every Actions job ends at once
  with "The job was not started because your account is locked due to a billing issue". This repository is
  public, so its minutes cost nothing; the lock comes from other usage on the account and is cleared at
  github.com/settings/billing. Until then CI builds nothing, and the README's nightly.link download serves the
  last green build (892e419, before Compose a Song). Test locally instead: `pnpm test`, then `pnpm -s build`
  and `xvfb-run -a npx playwright test --trace off` in `apps/desktop`. Build the installer locally too, on
  Linux with no Wine: `pnpm -s build && node tools/fetch-soundfont.mjs && pnpm package:win:linux` writes
  `apps/desktop/release/GarageBand-Replica-Setup-<version>.exe` (x64; add `-- --arm64` for both). Wine does not
  run in the cloud sandbox, so the script uses electron-builder's own uninstaller reader instead. The owner
  ran an installer built this way (aed9589) on their own Windows PC on 2026-12-03: the silent install worked
  without an administrator prompt and the app started.
- Finished: Phases 0 to 11 and version 1.0.0. Phases 4 to 10 brought audio tracks, effects and amps, every
  instrument engine and the 591-patch library, the Drummer, 3,359 loops, automation and global tracks,
  sharing in every format, the Score editor and Learn to Play (27 lessons with scoring). Phase 11 added Track
  Colour, Change Icon, Freeze, the Groove Track, the last menu commands (Cut Section, tempo and transposition
  points, locators, cycle moves, Play from Selection, Preview, Print Score), the bundled User Guide, the
  Getting Started tour, Check for Updates, shortcut remapping, Quick Help for every labelled control and an
  accessibility pass checked by axe-core in the UI tests.
- Half-done: nothing in the build is a stub. Share > Share (the Windows share sheet) stays off because Electron
  cannot reach it; see "Not done" for the two smaller gaps. Everything that needs real hardware is listed
  under "Needs checking on a real Windows 11 PC".
- Next three steps: (1) the owner adds the RELEASE_TOKEN secret so v1.0.0 is published on the Releases page
  (until then the README links the CI installer through nightly.link, no sign-in needed). (2) Run the items
  under "Needs checking" on a real Windows 11 PC. (3) Performance: heavy guitar-rig sessions still need Freeze
  on slower machines; a second engine thread would remove that need.
- Publishing v1.0.0 is blocked on one owner action. GitHub refuses every release this repository's Actions
  token tries to create (HTTP 403 "Resource not accessible by integration"), drafts included, although the
  token has `contents: write`. The Release workflow therefore publishes with the owner's fine-grained token:
  create one at https://github.com/settings/personal-access-tokens/new for this repository only with Contents
  and Workflows set to Read and write, save it as the Actions secret `RELEASE_TOKEN`, then push anything; the
  workflow sees version 1.0.0 without a release and builds and publishes it. (The old request to publish
  v0.1.0 was withdrawn: 1.0.0 supersedes it, and the 0.1.0 installer stays available as the artifact of Release
  run 46843723036 until 2027-03-02.) Meanwhile the README links the newest green CI installer through
  nightly.link, which needs no GitHub sign-in.
- Phase 6 notes: patch definitions are in `packages/content/src/patches/cat-*.ts`; instrument patch levels
  come from `levels.json` (regenerate twice with `CALIBRATE=1 npx vitest run packages/content/src/patches/patches.test.ts -t calibrates`).
  The sample library now loads for any engine that uses it (sampler, acoustic kit, tape keys, studio
  strings and horns, layers), and drum tracks no longer follow the transposition track.
- Phase 5 notes: pedals reuse the effects' own DSP inside one Pedalboard effect; live MIDI reaches the
  selected audio track when it has a Pedalboard, so an expression pedal (CC 11) drives Macro 1. Monitoring
  sounds only on the selected or record-enabled track. Amp patch levels come from `audio-levels.json`
  (regenerate with `CALIBRATE=1 npx vitest run packages/content/src/patches/audio.test.ts -t calibrates`).
- Phase 4 done: audio regions, project media folders, audio and MIDI import, live input (record level, ALC,
  gate, monitoring, feedback protection), audio recording with takes and latency compensation, latency
  calibration, Audio Editor, Tuner, time-stretch and pitch (Follow Tempo, flex, audio quantize, Transpose,
  Pitch Correction), audio join with bounce, missing-media relink. The branch version is 0.2.0-dev, which the
  release workflow skips.
- Model: Opus 5.5 since the Fable usage warning; stay on Opus 5.5.
- The General MIDI SoundFont is not in git. Fetch it once with `node tools/fetch-soundfont.mjs` (pinned by
  SHA-256; CI caches it). Without it sampler patches fall back to their synth stand-ins.
- How to verify the current state: `pnpm install && node tools/fetch-soundfont.mjs && pnpm lint && pnpm typecheck && pnpm test && pnpm build && xvfb-run -a pnpm test:e2e`.

## Phase status

| Phase | Scope | Status |
| --- | --- | --- |
| 0 | Skeleton: monorepo, Electron shell, theme, typed IPC, CI, window layout, menus, settings, About | Done |
| 1 | Engine core, analog synth, metronome, Musical Typing, MIDI input | Done |
| 2 | Document model and tracks area | Done (global tracks deferred to Phase 9 as the spec's phase list places them) |
| 3 | MIDI recording, Piano Roll, Library, Smart Controls, sampler, first 80 patches, export (v0.1.0) | Done (v0.1.0) |
| 4 | Audio tracks, recording, Audio Editor, tuner, time-stretch and pitch | Done |
| 5 | Effects, Amp Designer, Bass Amp Designer, Pedalboard | Done |
| 6 | All instrument engines and the full patch library | Done |
| 7 | Drummer | Done |
| 8 | Loops and the Loop Factory | Done |
| 9 | Automation and global tracks | Done (movie export is part of Phase 10 sharing) |
| 10 | Score, Learn to Play, sharing | Done (Share > Share stays off: no Windows share sheet in Electron) |
| 11 | Polish, acceptance checklist, v1.0.0 | Done (v1.0.0; publishing waits for the release token) |
| 12 | VST3 hosting (optional) | Skipped by decision |

## What Phase 11 verified

What works: every menu command except Share > Share; Track Colour, Change Icon, Freeze and the Groove Track;
the User Guide, tour, update check, shortcut remapping and Quick Help everywhere; version 1.0.0.
What was verified: UI tests for locators, cycle moves, Play from Selection, tempo and transposition points,
arrangement markers and Cut Section (with undo), Metronome Settings and Sound Library; colour and icon; a
frozen track plays its render and unfreezes; the groove track pulls a follower's notes and lets go; F1 guide
search and pictures; the six-step tour; remapping, conflicts and Reset All; Check for Updates; Quick Help on
an unlabelled-in-help control; axe-core finds no serious or critical problem in the main views and the lesson
window. Unit tests for Cut Section, groove matching and version comparison. The whole UI suite also passes at
a 1024x768 screen like the Windows CI runner's. What is next: publishing (owner token) and the real-PC checks.

## What Phase 10 verified

What works: every export format and Share item except the Windows share sheet; the Score editor with note
entry and PDF printing; Learn to Play with 27 lessons, all notation views, scoring, history and My Songs.
What was verified: unit tests for the FLAC encoder (decoded bit-exact), Ogg and MP4 muxers, ZIP, score
layout, every lesson's structure, fingering, chords, patches and band, and the scorer; UI tests export FLAC
and Ogg (checked with ffprobe), MIDI, stems and an archive that reopens, enter and edit notes in the Score and
print a PDF, open piano and guitar lessons, loop steps, light keys and frets, change speed, views, mixer and
setup, and score a played take into History with Review. What is next: Phase 11.

## What Phase 5 verified

- Every effect (engine tests, 51 of them from Channel EQ to Pedalboard): silence in gives silence out; four
  random settings with loud noise stay finite and bounded; reset clears all state; every factory preset names
  real parameters; latency is a whole number of samples. Behaviour: a Channel EQ bell lifts its band by the set
  amount and its drawn curve matches the measured response; the compressor's gain reduction matches threshold
  and ratio; the limiter never passes its ceiling and reports its look-ahead; the gate mutes below threshold;
  tremolo depth and rate; stereo delay times; distortion adds odd harmonics; a 1-bit crusher leaves two levels;
  the pitch shifter raises a voice an octave after its reported latency; Direction Mixer and Gain; plate and
  convolution reverbs ring out (partitioned convolution equals direct convolution); a zero-latency cabinet
  convolver equals a direct FIR sample for sample and switches responses while running.
- Plug-in delay compensation (engine test): tracks without latency are delayed to line up with a track that
  has it, the click too, and exports drop the delay.
- Amp Designer: more gain means more harmonics, the cabinet rolls off the top, idle is silent.
  Pedalboard: pedals run in order, the footswitch bypasses, a Splitter/Mixer pair mixes a parallel bus, and a
  MIDI controller moves a pedal control through a macro.
- Audio-track patches (content tests): every category of section 16.4 is present (Voice 24 with No Effects, Acoustic Guitar 8,
  Clean 12, Crunch 12, Distorted 14, Experimental 8 guitar, Clean 6, Crunch 5, Experimental 4 bass, Drums and
  Percussion 10, Studio Instruments 10); each chain uses only real effects and parameters; every Smart Control
  drives a real parameter; default knob positions reproduce the designed settings exactly; one second of a
  DI-like test signal through every chain stays finite and audible, and amp patches sit at about -18 dB RMS.
  Pedal and impulse-response names in the content match the engine's.
- UI tests: the Master tab loads master patches and edits master plug-ins, volume and the shared Echo; the EQ
  view adds a Channel EQ, drags a band, toggles bands and loads presets; Amp Designer rig presets, gear menus
  and mic placement; the Pedalboard browser filter, double-click add, footswitch, router bus switching,
  drag-to-reorder, Delete and macro mapping; Window > Show Pedalboard; every plug-in category in the menu with
  presets, Save, Compare and typed values; new microphone tracks load Natural Vocal and guitar tracks Clean
  Combo with the input gate on at -60 dB; the Library browses and searches audio patches and loading Arena Lead
  shows amp knobs and a stomp switch in Smart Controls; the Amp Collection template makes 14 monitored guitar
  and bass tracks with different amps.
- Performance (`BENCH=1 npx vitest run packages/engine/src/bench.test.ts`; 16 instrument tracks with 4-note
  chords, half sampled, plus 16 audio tracks, every track with 4 effects, master chain on; one core of this
  sandbox's 2.3 GHz Xeon vCPU, roughly half a current desktop core): dry audio tracks 44 %, vocal chains 62 %,
  guitar rigs (Pedalboard, Amp Designer, compressor, EQ) 111 %, a stress case with 16 convolution reverbs,
  high-gain amps and pitch correction as inserts 613 %. The Windows CI runner (a shared cloud VM) measured
  66 %, 91 %, 160 % and 379 % on commit 10dd78a, whose CI run passed every step. Fixes found by the bench: amp cabinets moved from a 512-tap direct FIR to a zero-latency
  partitioned convolver; the bass amp no longer looks up parameters by name per sample.

## What Phase 4 verified

- Audio playback (engine tests): sample-exact playback from the region start at unity; 5 ms edge fades; left
  trims reveal hidden material and loops restart from the trimmed start with region gain; reverse plays the
  visible span backwards; starting mid-region after a locate; stereo clips; resampling of other rates at the
  right pitch; seamless cycle wraps; a one-block fade-out after Stop; regions follow tempo changes; silence
  until a clip loads. Model: segments per loop pass with offset, gain, reverse and mute.
- Media (unit tests): media paths are confined to the project's media folders; untitled-project folders;
  copying media on save; streamed 24-bit and 16-bit (dithered) WAV recording whose header is current every
  two seconds, so a crash keeps what was recorded. AIFF and SMF reading and writing round-trip.
- Live input (engine tests): monitoring through the track at the record level; metering without monitoring;
  stereo pairs from the chosen channels; the noise gate; Automatic Level Control near -6 dBFS; feedback
  protection fires on a building tone and not on vibrato singing or plucked notes; capture is tagged with the
  playhead and only armed tracks, and only inside the cycle when Cycle is on; latency calibration measures a
  loopback delay to within two samples.
- Recording (model tests): one take becomes a region starting where recording started with the latency hidden
  at the file's head; cycle passes become a take folder; takes switch, delete and unpack to new tracks;
  recording over audio trims it non-destructively; placement maths for the latency offset.
- DSP (engine tests): YIN pitch detection within one cent from 27.5 Hz to 2 kHz on pure and harmonic tones;
  onset detection within 10 ms; WSOLA stretch at 1.5x and 0.75x keeps pitch, level and sharp transients and
  is transparent at 1x; PSOLA transposition by +5 semitones keeps the vowel's formant (a plain speed-up moves
  it) and works an octave down; Pitch Correction snaps to the semitone or, with Limit to Key, to the scale;
  region variants for Follow Tempo, flex markers, audio Time Quantize and Transpose.
- UI tests (Chromium's fake microphone and the real Web Audio stack): imported WAV and AIFF become orange
  regions that play, names stay unique, saving copies the audio into the project and reopening plays it from
  there; MIDI files import as instrument tracks with General MIDI patches, tempo and metre; the selected audio
  track meters its input and is heard only with Monitoring on; Recording Settings change input, level, ALC and
  gate (undoable); the feedback dialog turns monitoring off and back on; recording the microphone makes
  "Audio#1.wav" (24-bit, non-silent) that plays back; cycle recording makes a take folder with the takes menu
  and Unpack; Calibrate Latency reports and stores its result; the Audio Editor edits gain, reverse, Pitch
  Correction and Limit to Key, and a marquee deletes a range keeping both sides aligned; the Tuner opens for
  audio tracks; exported files prove Transpose, Follow Tempo and Pitch Correction; flex markers add and remove;
  joining contiguous pieces merges them and joining different ones bounces to a new file after confirming; a
  missing file is reported on open and relinked with Locate.

## What Phase 3 verified

- Recording (model tests): a take becomes a region from the bar where recording started; empty takes create
  nothing; with Cycle off a take merges into and extends an existing region; cycle passes become takes, or merge
  into one region in merge mode; recording is one undo step and survives a save.
- Recording (UI tests): Musical Typing recorded into a new region on the selected track with "Undo Record" in the
  Edit menu; one-bar count-in pulses the Record button and recording starts at bar 1; cycle recording creates
  takes and the takes menu switches between them; merge mode layers passes; Capture Last Performance turns notes
  played while stopped into a region.
- Piano Roll (UI tests): draw, move, transpose, delete and undo notes; velocity editing; rubber-band selection and
  Alt-drag copy; Delete in the editor removes notes, not the region; region inspector quantize, strength and
  transpose; Ctrl+click adds a modulation point in the controller lane. Unit test: velocity colours run from
  blue-violet (soft) to red (loud).
- Sampler E1 (engine tests): SF2 parsing of presets, regions, samples and merged generators; non-SoundFont files
  refused; in tune across key splits; seamless loops while held and one-shots stopping at the sample end; release
  after note-off using the SoundFont release time; SoundFont velocity curve (about -12 dB at velocity 64);
  exclusive classes choke (open and closed hi-hat); sustain pedal; silent and idle without a library; plays
  through the engine after `loadSoundFont`. With the real FluidR3 bank: every General MIDI program and the drum
  kits parse quickly, the grand piano plays in tune at a sensible level, the kick drum plays.
- Patch library (content tests): every curated patch and every General MIDI patch loads and passes the audition
  gate (sound present, level within the calibrated window, peak at most -3 dBFS, no DC or NaN), Smart Controls
  map both ways, switches keep each patch's own setting.
- Library and Smart Controls (UI tests): new instrument tracks load Classic Electric Piano and the General MIDI
  library; browsing, search and arrow-key stepping, with the track taking the patch name; Smart Controls drive
  parameters and sends with one undo step per gesture and Revert; plug-in slots add, edit, bypass, reorder and
  remove effects; save a user patch, find it under User Patches and Compare against the saved sound; the Keyboard
  Collection template creates its instrument tracks.
- Export (engine tests): renders the range plus the effect tail and trims trailing silence; a cycle range renders
  from its start without the metronome; the offline render matches real-time playback sample for sample;
  cancellable; Auto Normalize raises to -0.1 dBFS and never lowers; WAV with INFO tags and AIFF headers decode.
- Export (UI tests): WAVE with audible notes, the expected length and the title tag; MP3 with an ID3v2.3 tag
  (UTF-16 title) followed by MPEG frames; AIFF; "Export cycle area only, or length of selected regions" exports
  just the selected region; an empty project says there is nothing to export and writes nothing; Cancel stops a
  long export (even while the sample library is still loading), writes nothing and re-enables the menu item.

## What Phase 2 verified

- Model unit tests: unique numbered track names, the 255-track limit and its message, duplicate (settings only,
  placed below), reorder, delete with selection hand-off; overlap rule (covered material trimmed, split around a
  new region, or removed); wrong region kinds refused; move, copy, cross-track move with type checks, group moves
  that do not trim each other, never before bar 1; non-destructive trim of both edges with hidden notes revealed
  again and MIDI regions growing left; loop by corner and L (to the next region, toggle off); split with
  Keep/Shorten/Split; split of a looped region keeps playback identical; join keeps every note in place and bakes
  in transposition; Delete and Move closes the gap; locked tracks refuse edits; event flattening with transpose,
  velocity offset, mute, region-end truncation, note-off before note-on, transposition track except drum kits;
  non-destructive quantize with strength, triplets and swing; note validation; undo/redo with names, immutable
  history, fader gestures coalesced into one step, silent view changes, no-op changes ignored; the same
  operations run inside Immer drafts; file round-trip, newer-version and damaged-file errors.
- Project files: folder layout, `.gbrp` path rules, atomic writes leave no temp files, ten newest backups kept,
  crash-recovery store.
- UI tests: New Track dialog (count, types, names, disabled Drummer tile); create, move with snap, Alt-copy to
  another track, trim, loop by corner, undo/redo with action names in the Edit menu, split at the playhead, join,
  delete; mute, solo, Alt+S, Alt+Shift+M, volume fader, pan knob, rename by double-click, reorder by dragging;
  LCD tempo typing (and the engine following), key and time-signature pop-ups, tap tempo, typed position, undo
  of musical changes; cycle area drawn in the ruler strip, click to move the playhead; save into a project
  folder, "Edited" title, autosave backup listed in File > Project Backups, Revert to Saved, Close, reopen from
  Recent and from File > Open, unsaved-changes prompt with Cancel; autosave recovery offered and restored after
  the process is killed.

## What Phase 1 verified

- Engine unit and golden-audio tests (Vitest, offline host): silence with no input; live note in tune at unity
  level; scheduled notes start on their exact sample; tempo changes move note times exactly; gain, constant-power
  pan, mute and solo; click-free mute; cycle wraps without gaps; one-bar count-in with accented first beat and the
  recording flag raised only after it; metronome silent when off; echo and reverb sends; parameter changes through
  the lock-free queue; meters and transport position published through shared memory; controller chase without
  retriggering notes; bit-identical repeat renders; golden fingerprint of a bass and pad arrangement.
- Analog synth tests: all four waveforms in tune; octave, semitone and fine tuning; aliasing below -30 dB for a C7
  saw; 24 dB low-pass, resonance, high-pass and band-pass responses; ADSR timing; idle detection; polyphony and the
  sustain pedal; voice stealing at the polyphony limit; mono legato glide with fallback to the held note; pitch-bend
  range; unison stereo spread with gain compensation; velocity; LFO vibrato through the mod matrix; stability at
  extreme settings; a 16-voice chord renders in under a quarter of real time.
- Tempo map: constant, step and ramped tempos convert exactly both ways.
- MIDI decoding and Musical Typing: the exact key map of section 8.4 (white keys, black keys, Z/X octave in
  C-2..C8, C/V velocity from 98, 1/2 bend with spring-back, 3-8 modulation 0/25/50/75/100/127, Tab sustain),
  auto-repeat ignored, notes released correctly after an octave change, Space and R left to the app.
- UI tests (Playwright for Electron with Chromium's fake audio device): the engine runs in the AudioWorklet at
  44.1 kHz; Musical Typing plays a chord and lights keys; single-letter shortcuts are suspended while it has focus
  and come back after clicking elsewhere; the on-screen keyboard plays with the mouse and flips back; play, stop,
  bar forward and back, Enter to start, cycle wrap, stop-while-stopped; metronome and count-in buttons light
  purple and the click never reaches the master meter; master volume slider and double-click reset; Settings shows
  measured latency and MIDI status.

## What Phase 0 verified

- Unit tests (Vitest): branding and disclaimer, bar/beat/tick and timecode maths, key naming, settings
  parsing and patching, IPC argument validation, protocol path safety and CSP, command ids and titles,
  shortcut map (no duplicate chords, AltGr handling, text-field rules, remapping), menu structure, licence audit.
- UI tests (Playwright for Electron, headless under xvfb): the app opens to the Project Chooser with seven
  templates; the renderer is cross-origin isolated with no Node access; invalid IPC is rejected; Details set
  tempo, key and time signature; every pane toggles by button, shortcut and menu; single-letter shortcuts do
  not fire while typing; Quick Help follows the pointer; all nine menus open and unfinished commands show
  "Not available yet"; About shows version and disclaimer; settings persist across a restart; the shortcut
  sheet is searchable.

## Not done (visible in the UI as disabled, tooltip "Not available yet")

Share > Share (the Windows share sheet) is off because Electron offers no access to it; every other Share item
works. The Groove Track moves MIDI and drummer notes only (audio transients do not follow a groove). Add Region to Loop Library
takes MIDI and drummer regions; audio regions are not supported yet. Vocoder Vocal uses the Vocal
Transformer's robot voice with an ensemble rather than a carrier-driven vocoder (no vocoder effect is listed
in section 16.2).

## Needs checking on a real Windows 11 PC

A cloud Linux sandbox has no sound card, no MIDI devices and no Windows desktop. The first real-PC check came on
2026-12-03: the owner installed a Linux-built installer (aed9589) silently on their Windows PC and the app
started. Everything else below is still unverified.

- [ ] The installer installs per-user without an administrator prompt, creates Start-menu and desktop
      shortcuts, and uninstalls cleanly while leaving projects alone.
- [~] The silent install (`/S`): installs per-user with no administrator prompt and the app starts (owner's PC,
      2026-12-03, after `Unblock-File`). The README one-line install command is not yet checked.
- [ ] SmartScreen behaviour for the unsigned installer.
- [ ] The custom title bar: native caption buttons, snap layouts, drag, double-click to maximise.
- [ ] Display scaling at 100, 150, 200 and 300 %, and moving the window between monitors.
- [ ] `.gbrp` file association: double-click a project in Explorer (opens it; a second double-click while the
      app runs switches project after the unsaved-changes prompt), and the same for a `.gbrz` archive.
- [ ] Save dialog creates "My Song\My Song.gbrp" with its subfolders under Music; Windows file-name rules.
- [ ] ARM64 build on a Windows-on-ARM device.
- [ ] Key-press-to-sound latency at or below 20 ms with Musical Typing and a USB MIDI keyboard (the measured
      output latency is shown in Settings, Audio/MIDI; the fake test device cannot measure the real figure).
- [ ] USB and Bluetooth MIDI keyboards: notes, velocity, sustain pedal, pitch bend, modulation, hot-plug, and
      the MIDI activity dot in the LCD.
- [ ] Output device switching, unplugging the active output (fallback toast) and plugging in a new one.
- [ ] Engine CPU on a 4-core machine with 32 tracks: the CI job summary shows the benchmark on the Windows
      runner (91 % of one core for the vocal mix there); still to check by ear with a real 256-frame device
      buffer (no dropouts, CPU meter in the LCD).
- [ ] A guitar through a Hi-Z interface into Clean Combo and Arena Lead: monitoring latency feels playable,
      the -60 dB input gate removes hum between notes, Tuner and amp together.
- [ ] An expression pedal (CC 11) on a USB MIDI controller moves the Classic Wah treadle in "Wah Clean" and
      the Whammer in "Pitch Whammy Dive".
- [ ] Amp Collection: switching tracks switches the amp heard, with no doubling.
- [ ] Recording from a USB MIDI keyboard lands notes where they were played (latency offset) and the sustain
      pedal is captured.
- [ ] Export: the Windows save dialog opens in the project's Bounces folder (or Music), the taskbar button shows
      progress, "Show in Explorer" selects the file, and the exported song sounds like playback on real speakers.
- [ ] A real microphone and a multi-input audio interface: the Windows privacy prompt and the "blocked" sheet,
      Input 1..N and pairs, record level and ALC on loud singing, the noise gate on a guitar.
- [ ] Feedback protection with a microphone near speakers (it must trigger) and with headphones (it must not).
- [ ] Calibrate Latency with a loopback cable, then a recorded take lining up with the click.
- [ ] Long recordings (10 minutes and more) and disk-full behaviour on a nearly full drive.
- [ ] The tuner with a guitar and a voice.
- [ ] Dragging audio and MIDI files from Explorer onto the tracks area (the UI tests cannot create OS file
      drops; menu import is tested).
- [ ] Loading the 148 MB General MIDI library on a typical laptop takes a few seconds at most and does not
      stall playback.
- [ ] AAC and ringtone export through the Windows Media Foundation encoder (the Linux CI has no AAC encoder,
      so only the "not available" path is tested there); the files play in Windows Media Player and on a phone.
- [ ] Score > Print to PDF output on paper and in a PDF reader (the test checks a valid PDF is written).
- [ ] Learn to Play with a real guitar through the audio input: single notes and strummed chords are judged
      fairly in How Did I Play?, at 100 % and at slower speeds.
- [ ] Read Aloud uses an installed Windows voice (Narrator voices through SAPI).

## Acceptance checklist (specification section 25)

Legend: `[x]` passing automated test or recorded manual check, `[~]` partly done, `[ ]` not done.

### Project and files
- [x] Chooser with 7 templates and Details
- [x] Save / open / save-as / revert / recent
- [x] Autosave and crash recovery
- [x] Missing-media relink
- [x] Import WAV / AIFF / FLAC / MP3 / M4A / OGG / MIDI / movie
- [x] Export WAV / AIFF / FLAC / MP3 / AAC / OGG with quality options, cycle-only, auto-normalize, tail handling (AAC needs the system encoder; see Needs checking)
- [x] Ringtone, stems, MIDI, archive, PDF score

### Window
- [x] Every control-bar button works and lights with the right colour
- [x] LCD: 4 modes, editable tempo / key / time signature, tap tempo
- [x] Library, Smart Controls, Editor, Loop Browser, Note Pad, Media Browser, Quick Help toggle by button, menu and shortcut
- [x] All menus populated and functional (Share > Share is the one command Electron cannot offer; it says so)

### Tracks and regions
- [x] 4 track types + master + 4 global tracks
- [x] Header buttons including optional ones (mute, solo, record enable, monitoring, lock and the groove column)
- [x] 255-track limit
- [x] Region move / copy / trim / loop / split / join / delete / rename / transpose
- [x] Region colours blue / green / yellow / orange (blue recorded audio, orange imported audio, green MIDI, yellow Drummer)
- [x] Snap, alignment guides, zoom

### Recording
- [x] Audio recording with count-in, metronome, monitoring, feedback protection, gate, level control
- [x] Latency-compensated (measured or calibrated round trip; accuracy on real hardware is listed under Needs checking)
- [~] Multitrack (every armed audio and instrument track records at once; tested with one fake input, real multi-input interfaces need checking)
- [x] Audio takes
- [x] MIDI recording, merge and takes, capture last performance
- [x] Musical Typing exact key map
- [x] Tuner accurate to ±1 cent on test tones

### Editors
- [x] Audio Editor: pitch correction, limit to key, flex markers, quantize, transpose, reverse, follow tempo
- [x] Piano Roll: all note edits, velocity colours, quantize / strength / swing, controller lanes
- [x] Score: clefs, insert / edit, print
- [x] Drummer Editor: presets, XY pad, kit pieces, sliders, follow, fills, swing, details

### Sound
- [x] All 14 engines
- [x] Every patch in section 13 loads, sounds, passes audition gates (591 patches, loudness gate through effects, parameter validity test)
- [x] GM bank
- [x] Arpeggiator
- [x] Every effect in 16.2 with editor and presets
- [x] 25 amps, 25 cabinets, 7 mics, placement grid, 5 EQ types, 10 reverbs, tremolo / vibrato
- [x] Bass Amp Designer complete
- [x] 36 pedals + router (39, as the spec's own list has)
- [x] All audio-track and master patches
- [x] Master Echo / Reverb sends

### Drummer and loops
- [x] 31 drummers × 8 presets, deterministic generation, section-aware fills
- [x] 20 acoustic + 26 electronic kits + percussion kits
- [x] ≥ 3,000 loops, all filters return results, seamless looping gate
- [x] Preview in tempo / key and in sync
- [x] Add-to-library dialog (MIDI and drummer regions; audio regions not yet)
- [x] Sound packs install / remove

### Automation and arrangement
- [x] A shows automation with per-track parameter menu covering volume, pan, sends, Smart Controls and every plug-in parameter
- [x] Points, curves, copy / paste, touch-write
- [x] Fade-out command
- [x] Arrangement markers move / copy / delete sections
- [x] Tempo curves
- [x] Transposition points
- [x] Movie sync + export

### Lessons
- [x] All piano and guitar lessons present (15 piano, 12 guitar)
- [x] Learn / Play, cycle sections, speed, mixer, notation views
- [x] How Did I Play scoring (MIDI and audio) with history (MIDI tested end to end; audio judging unit-tested, real guitar under Needs checking)

### Windows and GitHub
- [~] Installer installs / uninstalls per-user (built by CI; not yet run on a real PC)
- [ ] `.gbrp` double-click opens
- [~] Device hot-plug handled (output fallback and "connected" toast implemented; needs a real device to verify)
- [ ] DPI 100–300 % crisp
- [x] Accessibility checks (axe-core in the UI tests: no serious or critical findings; Narrator itself needs checking on a PC)
- [~] Performance budgets met (typical 32-track sessions fit in one engine core on the CI runner; 16 guitar rigs need Freeze on slower machines, see "What Phase 5 verified")
- [x] Repo exists with README, licences, CI
- [~] Tagged release with downloadable installer (every CI run builds and tests the 1.0.0 installer, downloadable without sign-in through the README's nightly.link; the Releases page waits for the owner's RELEASE_TOKEN)
- [x] THIRD_PARTY_NOTICES.md lists every bundled asset
- [x] Licence audit script finds no Apple content and no unlicensed assets
- [x] Installed and launched on the owner's PC, or the install command handed over and saved in the README (the one-line PowerShell install is in README > Install and was handed over)
- [x] Hardware-dependent items listed under "Needs checking on a real Windows 11 PC"
