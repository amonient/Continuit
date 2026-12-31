# Continuit

A local desktop app for writing branching game stories, with automatic
continuity checks. Early development: you can write a whole story in the editor.
The map, live alerts and export are still to come.

## Run it

You need Node 24, Rust, and the
[Tauri requirements](https://tauri.app/start/prerequisites/) for your system.

```
npm install
npm run tauri dev
```

## Test it

```
npm test
cargo test --workspace
```

## Layout

- `src/`: the interface (React, TypeScript, Tailwind). Colours and fonts are in `theme.css`.
- `crates/continuit-core/`: story format, story logic and checks. It has no dependency on the desktop app.
- `src-tauri/`: the desktop shell that connects the two.

## Story files

Projects are folders of plain JSON. See [the story format](docs/story-format.md),
[how a story plays](docs/story-rules.md), and
[how it is checked](docs/deep-checks.md). There are four in [`samples`](samples/README.md).

## Editing

- Changes save themselves about a second after you stop. If a file was also
  changed outside Continuit, it asks before replacing anything.
- Ctrl+Z undoes and Ctrl+Y redoes, back to when the project was opened.
- Renaming is always safe: everything refers to permanent IDs, not names.
- Type a new name in any list to make that thing on the spot.
- Links that still need deciding are shown in amber.

## Licence

MIT. The bundled Barlow font uses the SIL Open Font License.
