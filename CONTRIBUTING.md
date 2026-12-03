# Contributing

## Ground rules

1. No Apple material, ever. Do not copy, extract, convert or commit any Apple sound, loop, sample,
   instrument file, icon, image, font, help text or code, and do not read content from an installed copy of
   GarageBand or Logic. See section 0.2 of the build specification and `THIRD_PARTY_NOTICES.md`.
2. Every binary asset must be declared in `packages/content/ASSETS.json`. Third-party assets also need an
   entry in `THIRD_PARTY_NOTICES.md` with source URL and licence. `pnpm licence-audit` enforces this.
3. No real manufacturer trademarks in the UI (amp, pedal, instrument and drummer names are original).
4. No silent stubs. A feature that is not finished is disabled in the UI with the tooltip "Not available yet"
   and listed under "Not done" in `PROGRESS.md`.
5. The audio thread never allocates, locks, logs or awaits.

## Working on the code

```bash
pnpm install
pnpm dev          # run the app with hot reload
pnpm lint
pnpm typecheck
pnpm test         # unit, model and golden-audio tests (Vitest)
pnpm build
pnpm test:e2e     # UI tests against the built app (Playwright for Electron)
```

On Linux without a display, run the UI tests with `xvfb-run -a pnpm test:e2e`.

Windows installers are built only by GitHub Actions on `windows-latest`.

## Commits

Conventional commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, `ci:`), one commit per meaningful step.
Record every deviation from the specification in `DECISIONS.md`, and keep `PROGRESS.md` current.
