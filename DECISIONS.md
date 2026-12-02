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
- Default instrument patch. The specification makes "Classic Electric Piano" the default for new software
  instrument tracks. That sound needs the electric piano engine (E6, Phase 6). Until then new instrument tracks
  load "Soft Analog Keys", an analog synth patch, and the default switches when E6 lands.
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
  puts a typical chord near -12 dBFS RMS. The audition tool in Phase 6 enforces the same window per patch.
