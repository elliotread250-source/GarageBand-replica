# Progress

## Hand-off note (read this first when resuming)

- Finished: Phase 0 (skeleton).
- Half-done: nothing.
- Next three steps: (1) Phase 1 engine core: `@gbr/engine` graph, transport, tempo map, mixer, metering,
  command queue, worklet and offline hosts, metronome, analog synth E2, basic reverb and echo.
  (2) Musical Typing, on-screen keyboard and Web MIDI input wired to the engine, device selection.
  (3) Golden-audio tests, then Phase 2 (document model and tracks area).
- How to verify the current state: `pnpm install && pnpm lint && pnpm typecheck && pnpm test && pnpm build && xvfb-run -a pnpm test:e2e`.

## Phase status

| Phase | Scope | Status |
| --- | --- | --- |
| 0 | Skeleton: monorepo, Electron shell, theme, typed IPC, CI, window layout, menus, settings, About | Done |
| 1 | Engine core, analog synth, metronome, Musical Typing, MIDI input | Not started |
| 2 | Document model and tracks area | Not started |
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

Everything outside Phase 0. In the current build that means: transport, recording, tracks, regions, editors,
instruments, effects, loops, drummer, automation, global tracks, lessons, import and export, save and open.
The six template tiles other than Empty Project are disabled until their content exists. The LCD shows values
but is not yet editable. The master volume slider and zoom slider are disabled.

## Needs checking on a real Windows 11 PC

Nothing here has been verified on real hardware. A cloud Linux sandbox has no sound card, no MIDI devices and
no Windows desktop.

- [ ] The installer installs per-user without an administrator prompt, creates Start-menu and desktop
      shortcuts, and uninstalls cleanly while leaving projects alone.
- [ ] The silent install (`/S`) and the README one-line install command.
- [ ] SmartScreen behaviour for the unsigned installer.
- [ ] The custom title bar: native caption buttons, snap layouts, drag, double-click to maximise.
- [ ] Display scaling at 100, 150, 200 and 300 %, and moving the window between monitors.
- [ ] `.gbrp` and `.gbrz` file associations and icons (opening files arrives with Phase 2).
- [ ] ARM64 build on a Windows-on-ARM device.

## Acceptance checklist (specification section 25)

Legend: `[x]` passing automated test or recorded manual check, `[~]` partly done, `[ ]` not done.

### Project and files
- [~] Chooser with 7 templates and Details (chooser, tiles and Details work; only Empty Project has content)
- [ ] Save / open / save-as / revert / recent
- [ ] Autosave and crash recovery
- [ ] Missing-media relink
- [ ] Import WAV / AIFF / FLAC / MP3 / M4A / OGG / MIDI / movie
- [ ] Export WAV / AIFF / FLAC / MP3 / AAC / OGG with quality options, cycle-only, auto-normalize, tail handling
- [ ] Ringtone, stems, MIDI, archive, PDF score

### Window
- [~] Every control-bar button works and lights with the right colour (pane buttons work; transport, tuner, count-in, metronome and master volume are disabled)
- [~] LCD: 4 modes, editable tempo / key / time signature, tap tempo (4 modes work; editing not yet)
- [x] Library, Smart Controls, Editor, Loop Browser, Note Pad, Media Browser, Quick Help toggle by button, menu and shortcut
- [~] All menus populated and functional (all populated; unfinished commands are disabled with "Not available yet")

### Tracks and regions
- [ ] 4 track types + master + 4 global tracks
- [ ] Header buttons including optional ones
- [ ] 255-track limit
- [ ] Region move / copy / trim / loop / split / join / delete / rename / transpose
- [ ] Region colours blue / green / yellow / orange
- [ ] Snap, alignment guides, zoom

### Recording
- [ ] Audio recording with count-in, metronome, monitoring, feedback protection, gate, level control
- [ ] Latency-compensated
- [ ] Multitrack
- [ ] Audio takes
- [ ] MIDI recording, merge and takes, capture last performance
- [ ] Musical Typing exact key map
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
- [ ] Device hot-plug handled
- [ ] DPI 100–300 % crisp
- [ ] Accessibility checks
- [ ] Performance budgets met
- [x] Repo exists with README, licences, CI
- [ ] Tagged release with downloadable installer
- [x] THIRD_PARTY_NOTICES.md lists every bundled asset
- [x] Licence audit script finds no Apple content and no unlicensed assets
- [~] Installed and launched on the owner's PC, or the install command handed over and saved in the README (command is in the README; first release not yet tagged)
- [x] Hardware-dependent items listed under "Needs checking on a real Windows 11 PC"
