# Continuit

A local desktop app for writing branching game stories, with automatic
continuity checks. Early development: you can write a whole story, see it on a
map and in quest lanes, be told about faults as you write, play it, and export
it to a Unity game.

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

The Unity player is tested against the story engine. This needs the .NET 10 SDK,
but not Unity:

```
$env:WALKS = "$env:TEMP\continuit-walks"
cargo test -p continuit-core --test bundle -- --ignored
dotnet test unity/tests/Continuit.Player.Tests.csproj
```

## Layout

- `src/`: the interface (React, TypeScript, Tailwind). Colours and fonts are in `theme.css`.
- `crates/continuit-core/`: story format, story logic and checks. It has no dependency on the desktop app.
- `src-tauri/`: the desktop shell that connects the two.
- `unity/org.continuit.player/`: the Unity package that plays exported stories.

## Story files

Projects are folders of plain JSON. See [the story format](docs/story-format.md),
[how a story plays](docs/story-rules.md), and
[how it is checked](docs/deep-checks.md). There are four samples in [`samples`](samples/README.md).

## Editing

- Changes save themselves about a second after you stop. If a file was also
  changed outside Continuit, it asks before replacing anything.
- Ctrl+Z undoes and Ctrl+Y redoes, back to when the project was opened.
- Renaming is always safe: everything refers to permanent IDs, not names.
- Type a new name in any list to make that thing on the spot.
- Links that still need deciding are shown in amber.

## The map

- Drag empty ground to move around, and use the wheel to zoom. "Fit" shows the
  whole story; "Tidy" arranges it from left to right.
- Drag from a dot to a scene to link them, or to empty ground to make a new
  scene there. Click a link and press Delete to remove it.
- Double-click empty ground to add a scene.
- Choose an NPC, item, flag or anything else on the left to point out every
  scene that uses it, and how.
- Ctrl+F searches names and script. Enter goes to the next scene found.
- Far out, the story is drawn as one picture. Point at a scene for its name,
  click to open it, or double-click to zoom in on it.

## Quest lanes

"Quest lanes" at the top of the map shows the same story with the main story on
top and a lane underneath for every side quest. What comes later is further to
the right, and Continuit works out where everything goes.

- **Opens** says when a quest can be started, and **Closes for good** when it no
  longer can. In between, its lane is green. Click either card to change it.
- A dashed green line runs from a scene to what it helps open, and a dotted grey
  line to what it helps close for good.
- **Effect on endings** says what completing the quest means for each ending:
  the ending needs it, is ruled out by it, or can be affected by it. This is
  worked out by trying the routes, so it follows a moment after a change.
- Drag a scene to another lane to change its quest. Double-click a lane, or use
  the plus beside its name, to add a scene to it.
- Linking, searching, alerts and undo work as they do on the map. Nothing here
  moves a scene on the map.

## Alerts

The story is checked in the background after every change. Click the counts at
the bottom of the window for the whole list.

- **Broken** (red): players would run into it, such as a dead end, a speaker who
  is dead by then, or a scene no route gets to.
- **Worth a look** (amber): unfinished or left over, such as a link still to be
  decided or a flag that nothing checks.
- **Not proven** (grey): there are too many routes to try them all.

Click an alert to open what it is about. If there is a way to run into it, the
shortest one glows on the map and is listed step by step. It goes away once the
fault is fixed. A dashed line is a walk through free roam.

## The simulator

Press "Play" for a new game, or "Play from here" in any scene. Nothing you do
here changes the story's files.

- Everything the story remembers is on the left. Change any of it at any time.
  Changes made before the first move count from the start of the scene.
- Options that are ruled out are shown with what they need.
- "Jump to…" goes to any scene and keeps the state as it is. "Step back" undoes
  the last thing you did, back to the start.
- "Load in the simulator" on an alert plays to the moment it goes wrong. If the
  player only gets stuck later, you can play on to there.
- "Edit scene", or a click on the map, goes back to editing. The playthrough
  waits, and is played again in the story as you leave it.

## Export to Unity

Press "Export" and choose a place in your game's `Assets` folder. The whole
story goes into one file, without your notes and the map. Continuit remembers
the place for the next time. Unity picks up the new story
when you go back to it.

You can export at any time. If something is broken, the window says so first.

To play the file, add the [Continuit Player](unity/org.continuit.player/README.md)
package to your game. It comes with a small scene that plays a story as text and
buttons. For other engines, the file is described in
[the story bundle](docs/story-bundle.md).

## Licence

MIT. The bundled Barlow font uses the SIL Open Font License.
The map is built with [React Flow](https://reactflow.dev) (MIT).
