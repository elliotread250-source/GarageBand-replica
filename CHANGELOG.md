# Changelog

All notable changes to GarageBand Replica are recorded here. Versions follow semantic versioning.

## Unreleased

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
