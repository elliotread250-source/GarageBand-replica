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
