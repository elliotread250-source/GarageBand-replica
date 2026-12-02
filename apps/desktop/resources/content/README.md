# Bundled sound content

Files here are copied into the installed app's `resources/content` folder and served to the app at
`app://studio/content/...`.

- `soundfonts/FluidR3_GM.sf2` and its licence are not kept in git. Run `node tools/fetch-soundfont.mjs` to fetch
  them (pinned by SHA-256). CI does this before packaging.
