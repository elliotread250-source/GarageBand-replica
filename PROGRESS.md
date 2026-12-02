# Progress

## Hand-off note (read this first when resuming)

- Finished: Phases 0 and 1. Phase 2 core: `@gbr/model` (document schema, editing operations, overlap rule,
  undo/redo, file format with migrations), project folders with atomic save, rolling backups, crash recovery,
  Open/Save/Save As/Revert/Close/Recent/Project Backups, close prompt, `.gbrp` open requests from Explorer;
  tracks area (canvas lanes, ruler with cycle strip, playhead, zoom, snap, alignment guides), track headers
  (mute, solo, optional arm/monitor/lock, volume fader with meter, pan knob, rename, reorder), MIDI regions
  (create, move, copy, trim, loop, split, join, delete, rename, mute), New Track dialog, editable LCD.
- Half-done (rest of Phase 2): global tracks are Phase 9; Track Colour, Change Icon and Freeze are Phase 11/9.
- Next three steps: (1) Phase 3: MIDI recording (record button, count-in, merge/takes, capture last
  performance). (2) Piano Roll editor with controller lanes. (3) Library pane with patch loading, Smart
  Controls, SF2 sampler (E1) with a permissively licensed SoundFont, first 80 patches, WAV/MP3 export, v0.1.0.
- Model: Opus 5.5 since the Fable usage warning; stay on Opus 5.5.
- How to verify the current state: `pnpm install && pnpm lint && pnpm typecheck && pnpm test && pnpm build && xvfb-run -a pnpm test:e2e`.

## Phase status

| Phase | Scope | Status |
| --- | --- | --- |
| 0 | Skeleton: monorepo, Electron shell, theme, typed IPC, CI, window layout, menus, settings, About | Done |
| 1 | Engine core, analog synth, metronome, Musical Typing, MIDI input | Done |
| 2 | Document model and tracks area | Done (global tracks deferred to Phase 9 as the spec's phase list places them) |
| 3 | MIDI recording, Piano Roll, Library, Smart Controls, sampler, first 80 patches, export (v0.1.0) | Not started |
| 4 | Audio tracks, recording, Audio Editor, tuner, time-stretch and pitch | Not started |
| 5 | Effects, Amp Designer, Bass Amp Designer, Pedalboard | Not started |
| 6 | All instrument engines and the full patch library | Not started |
| 7 | Drummer | Not started |
| 8 | Loops and the Loop Factory | Not started |
| 9 | Automation and global tracks | Not started |
| 10 | Score, Learn to Play, sharing | Not started |
| 11 | Polish, acceptance checklist, v1.0.0 | Not started |
| 12 | VST3 hosting (optional) | Skipped by decision |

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

Everything after Phase 2. In the current build that means: recording, editors, the Library,
instruments other than the analog synth, effects other than echo and reverb, loops, drummer, automation, global
tracks (arrangement, tempo, transposition, movie, master), automation view, lessons, import and export. The six
template tiles other than Empty Project are disabled until their content exists. Record and Tuner are disabled.
New instrument tracks use the "Soft Analog Keys" synth patch until the Library lands (see DECISIONS.md). Track
Colour, Change Icon, Freeze and the Groove column show "Not available yet".

## Needs checking on a real Windows 11 PC

Nothing here has been verified on real hardware. A cloud Linux sandbox has no sound card, no MIDI devices and
no Windows desktop.

- [ ] The installer installs per-user without an administrator prompt, creates Start-menu and desktop
      shortcuts, and uninstalls cleanly while leaving projects alone.
- [ ] The silent install (`/S`) and the README one-line install command.
- [ ] SmartScreen behaviour for the unsigned installer.
- [ ] The custom title bar: native caption buttons, snap layouts, drag, double-click to maximise.
- [ ] Display scaling at 100, 150, 200 and 300 %, and moving the window between monitors.
- [ ] `.gbrp` file association: double-click a project in Explorer (opens it; a second double-click while the
      app runs switches project after the unsaved-changes prompt). `.gbrz` archives arrive with Phase 10.
- [ ] Save dialog creates "My Song\My Song.gbrp" with its subfolders under Music; Windows file-name rules.
- [ ] ARM64 build on a Windows-on-ARM device.
- [ ] Key-press-to-sound latency at or below 20 ms with Musical Typing and a USB MIDI keyboard (the measured
      output latency is shown in Settings, Audio/MIDI; the fake test device cannot measure the real figure).
- [ ] USB and Bluetooth MIDI keyboards: notes, velocity, sustain pedal, pitch bend, modulation, hot-plug, and
      the MIDI activity dot in the LCD.
- [ ] Output device switching, unplugging the active output (fallback toast) and plugging in a new one.
- [ ] Engine CPU on a 4-core machine with 32 tracks (budget check comes with Phase 5 effects).

## Acceptance checklist (specification section 25)

Legend: `[x]` passing automated test or recorded manual check, `[~]` partly done, `[ ]` not done.

### Project and files
- [~] Chooser with 7 templates and Details (chooser, tiles, Details and Recent work; only Empty Project has content until the Library exists)
- [ ] Save / open / save-as / revert / recent
- [ ] Autosave and crash recovery
- [ ] Missing-media relink
- [ ] Import WAV / AIFF / FLAC / MP3 / M4A / OGG / MIDI / movie
- [ ] Export WAV / AIFF / FLAC / MP3 / AAC / OGG with quality options, cycle-only, auto-normalize, tail handling
- [ ] Ringtone, stems, MIDI, archive, PDF score

### Window
- [~] Every control-bar button works and lights with the right colour (panes, transport, cycle, metronome, count-in and master volume work; Record and Tuner arrive in Phases 3 and 4)
- [x] LCD: 4 modes, editable tempo / key / time signature, tap tempo
- [x] Library, Smart Controls, Editor, Loop Browser, Note Pad, Media Browser, Quick Help toggle by button, menu and shortcut
- [~] All menus populated and functional (all populated; unfinished commands are disabled with "Not available yet")

### Tracks and regions
- [~] 4 track types + master + 4 global tracks (instrument and audio tracks work; drummer is Phase 7, master and global tracks Phase 9)
- [~] Header buttons including optional ones (mute, solo, record enable, monitoring, lock work; groove column is Phase 9)
- [x] 255-track limit
- [ ] Region move / copy / trim / loop / split / join / delete / rename / transpose
- [ ] Region colours blue / green / yellow / orange
- [x] Snap, alignment guides, zoom

### Recording
- [ ] Audio recording with count-in, metronome, monitoring, feedback protection, gate, level control
- [ ] Latency-compensated
- [ ] Multitrack
- [ ] Audio takes
- [ ] MIDI recording, merge and takes, capture last performance
- [x] Musical Typing exact key map
- [ ] Tuner accurate to ±1 cent on test tones

### Editors
- [ ] Audio Editor: pitch correction, limit to key, flex markers, quantize, transpose, reverse, follow tempo
- [ ] Piano Roll: all note edits, velocity colours, quantize / strength / swing, controller lanes
- [ ] Score: clefs, insert / edit, print
- [ ] Drummer Editor: presets, XY pad, kit pieces, sliders, follow, fills, swing, details

### Sound
- [ ] All 14 engines
- [ ] Every patch in section 13 loads, sounds, passes audition gates
- [ ] GM bank
- [ ] Arpeggiator
- [ ] Every effect in 16.2 with editor and presets
- [ ] 25 amps, 25 cabinets, 7 mics, placement grid, 5 EQ types, 10 reverbs, tremolo / vibrato
- [ ] Bass Amp Designer complete
- [ ] 36 pedals + router
- [ ] All audio-track and master patches
- [ ] Master Echo / Reverb sends

### Drummer and loops
- [ ] 31 drummers × 8 presets, deterministic generation, section-aware fills
- [ ] 20 acoustic + 26 electronic kits + percussion kits
- [ ] ≥ 3,000 loops, all filters return results, seamless looping gate
- [ ] Preview in tempo / key and in sync
- [ ] Add-to-library dialog
- [ ] Sound packs install / remove

### Automation and arrangement
- [ ] A shows automation with per-track parameter menu covering volume, pan, sends, Smart Controls and every plug-in parameter
- [ ] Points, curves, copy / paste, touch-write
- [ ] Fade-out command
- [ ] Arrangement markers move / copy / delete sections
- [ ] Tempo curves
- [ ] Transposition points
- [ ] Movie sync + export

### Lessons
- [ ] All piano and guitar lessons present
- [ ] Learn / Play, cycle sections, speed, mixer, notation views
- [ ] How Did I Play scoring (MIDI and audio) with history

### Windows and GitHub
- [~] Installer installs / uninstalls per-user (built by CI; not yet run on a real PC)
- [ ] `.gbrp` double-click opens
- [~] Device hot-plug handled (output fallback and "connected" toast implemented; needs a real device to verify)
- [ ] DPI 100–300 % crisp
- [ ] Accessibility checks
- [ ] Performance budgets met
- [x] Repo exists with README, licences, CI
- [ ] Tagged release with downloadable installer
- [x] THIRD_PARTY_NOTICES.md lists every bundled asset
- [x] Licence audit script finds no Apple content and no unlicensed assets
- [~] Installed and launched on the owner's PC, or the install command handed over and saved in the README (command is in the README; first release not yet tagged)
- [x] Hardware-dependent items listed under "Needs checking on a real Windows 11 PC"
