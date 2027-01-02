# Contributing

Thank you for helping. Bug reports, story ideas that Continuit cannot express, and fixes are
all welcome. For anything large, open an issue first, so that nobody does work that cannot be
used.

A bug report is most useful with the story that shows it. Projects are plain folders, so you
can zip one. Leave out anything you do not want others to read.

By contributing you agree that your work is released under the [MIT licence](LICENSE).

## Set up

You need Node 24, Rust, and the [Tauri requirements](https://tauri.app/start/prerequisites/)
for your system. Cargo gets the part of Rust that compiles for browsers by itself, as
`rust-toolchain.toml` asks. The Unity player's tests also need the .NET 10 SDK, but not
Unity. The Godot player's need Godot 4.8.

```
npm install
npm run tauri dev
```

## How it is put together

| Folder | Holds |
| --- | --- |
| `crates/continuit-core` | The story engine: file format, rules of play, checks, export. It knows nothing about the app |
| `crates/continuit-page` | The same engine for exported web pages, compiled to WebAssembly |
| `src-tauri` | The desktop app around it: windows, files, and commands for the interface |
| `src` | The interface, in React and TypeScript. Colours, light and dark, and fonts are in `theme.css` |
| `src/page` | The web page that stories are exported to. `scripts/page.ts` puts it together |
| `src/script` | The script as a Word document and a spreadsheet |
| `src/translate` | What there is to translate, and reading the spreadsheets that come back |
| `src/twine` | Twine stories made into projects. `file.ts` finds the passages, each story format has a reader, and `convert.ts` makes the scenes |
| `unity/org.continuit.player` | The Unity package that plays exported stories |
| `godot` | The Godot player, in `addons/continuit`, in a project with its tests |
| `docs` | What the engine promises, and the guide. The app shows `guide.md` in its own window |
| `samples` | Sample stories, and faults to plant in them |

In the engine, a project (`model.rs`) is compiled to a story (`story.rs`), in which everything
that can change is a numbered variable. `play.rs` says how a story moves. The checks, the
simulator and the quest lanes all play by it, so there is one set of rules.

What the engine must never do is guess. It says that something is broken only with moves that
show it, and that a story is sound only when every route that matters was tried. Otherwise the
answer is "not proven". [How it is checked](docs/deep-checks.md) explains more.

## Test it

```
npm run typecheck
npm test
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Cargo needs a `dist` folder to exist. `npm run build` makes one.

The Unity player is compared with the engine, situation by situation. In PowerShell:

```
$env:WALKS = "$env:TEMP\continuit-walks"
cargo test -p continuit-core --test bundle -- --ignored
dotnet test unity/tests/Continuit.Player.Tests.csproj
```

The same tests run in Unity when `org.continuit.player` is listed under `testables` in a
project's `Packages/manifest.json`.

The Godot player is compared with the same recordings. With `WALKS` still set:

```
godot --headless --path godot --import
godot --headless --path godot --script tests/walks.gd
godot --headless --path godot --script tests/play.gd
```

The last one makes mistakes on purpose, so it prints errors. What counts is the line it ends with.

Some tests are worth knowing about:

- `tests/oracle` finds faults by the simplest means there is, trying every route. The checks
  are compared with it on random stories. Change it only when the rules change.
- `samples/faults` lists faults to plant and exactly what should be reported.
  [Its README](samples/README.md) says how to add one.
- `tests/checks.rs`, `deep.rs` and `endings.rs` measure speed on large stories. They are
  skipped unless you ask, as described above each.

## Common changes

**A new condition or effect** touches these places:

1. The format in `model.rs` and `docs/story-format.md`, and the rules in `docs/story-rules.md`
2. How it compiles, in `story.rs`
3. The `every-feature` project in the engine's test fixtures, and `tests/random`, so that it
   is part of the comparisons
4. The interface: `src/story/model.ts`, `create.ts`, `describe.ts` and `causes.ts`, then
   `ConditionEditor.tsx` or `EffectList.tsx`
5. The Unity player: `Compiler.cs`, and the Godot player: `continuit_story.gd`
6. The version of the story format, and of the bundle if older players would get it wrong

**The hub sample** is also in both players. After changing it, run
`cargo test -p continuit-core --test bundle` with `UPDATE` set to export it again.

**A new or updated dependency** needs `npm run notices`, which writes
`THIRD-PARTY-NOTICES.txt` and the licences that go in exported pages. It stops at a licence that nobody has agreed to yet.

**The guide's tutorial** should be followed from start to finish after a change to it, or to
the parts of the app that it names.

**The rules for values and styles in text** are in `src/story/text.ts` and the players'
`Text.cs` and `continuit_text.gd`, and `text.rs` finds the values for the checks. All are held to
`tests/fixtures/text.json`, so begin with a case there.

## Style

- `cargo fmt` for Rust. For the rest, follow what is there.
- Comments say why, not what.
- Text in the app is plain and short. It says what happened and what to do about it.
- Red and amber are for alerts only.

## Release

1. Set the new version in `Cargo.toml`, in `unity/org.continuit.player/package.json` and in
   `godot/addons/continuit/continuit_story.gd`, and run `cargo check` to update `Cargo.lock`.
2. Say what changed in `CHANGELOG.md`, and commit.
3. Tag the commit with `v` and the version, such as `v0.2.0`, and push the tag.
4. GitHub runs all the tests. Only when they pass does it build the installers and put them in a
   draft release. Install the Windows one, follow the tutorial with it, and then publish the draft.
   The last job checks that there is an update for every system. If only that one fails, run the
   builds again before publishing.

Installed copies look for `latest.json` in the newest release that is published, and only accept
an update that is signed with the project's key. The public half is `pubkey` in
`src-tauri/tauri.conf.json`. The private half and its password are secrets of the repository on
GitHub, `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep a copy of both
somewhere safe, and never in the repository. Without them, nobody who has Continuit can get an
update from within it again. `npx tauri signer generate` makes a new pair.

The workflows name each action by its commit, with the version after it, since a tag can be moved to
other code. To update one, look up the commit of its new version with
`git ls-remote https://github.com/actions/checkout`. Where a tag is listed twice, take the one that
ends in `^{}`.

To build an installer yourself, run `npm run tauri build`. It ends up in
`target/release/bundle`.
