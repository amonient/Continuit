<p align="center">
  <img alt="Continuit Logo" src="Continuit_Logo.png" width="260">
</p>

<h1 align="center">Continuit</h1>

<p align="center">
  <strong>Write branching game stories, and be told where they break.</strong>
</p>

<p align="center">
  Continuit is a free desktop app for stories in which the player decides. You write
  scenes and link them on a map. While you do, Continuit plays through your story and automatically identifies issues.
  Track characters, variables, locations, scenes and more.
</p>

# The App
![A story on the map, with a fault pointed out](docs/images/alert.png)

- **Any kind of game**: scenes one after another, side quests in any order, free roam,
  and quests that run out of time.
- **Chance**: give the guard a 30% chance to notice the player. The checks try every outcome.
- **Typed answers**: passwords and riddles, where the player has to come up with the answer.
  The story can also remember what they type, such as the name of their ship.
- **Choices against the clock**: give the player eight seconds, and say what happens if they say nothing.
- **Scenes to use again**: write the shop once and visit it from anywhere.
- **Honest checks**: every fault comes with the steps that lead to it. When a story has
  too many routes to try them all, it says so.
- **Rules of your own**: say what must never happen, or must always stay possible, and every route
  is tried to see whether it holds.
- **A map to think on**: see the whole story, sort scenes with coloured tags, and leave sticky notes.
- **The whole script on one page**, to read from top to bottom and to write in.
- **A simulator** to play any scene in any situation.
- **Story in numbers**: how long it takes to play, how many players reach each ending, and which
  scenes hardly anyone sees.
- **Share it as a web page**: one file that anyone can play in their browser on a computer,
  with nothing to install and no website needed. Pick its colours, and add pictures,
  music and sounds. Those also play in Unity and Godot.
- **Notes from readers**: they write a note on any line of that page and send you a file. Load
  it, and play to where each note was written.
- **Text that keeps up**: lines can show the player's name, or how many coins they have, and a word
  in them can change with what happened.
- **Earlier versions**: go back to how a scene or the whole story was last week, without
  having made a copy.
- **Translations**: send your translator a spreadsheet, load it when it comes back, and be
  told which lines changed since. Players pick their language.
- **Script export** to Word for proofreading and recording, and to Excel. Corrections made in Excel can
  come back into the story.
- **Unity and Godot export**, with players that follow the same rules.
- **Your files stay yours**: a story is a folder of small text files on your computer.
  Continuit works without the internet and sends nothing anywhere. It only goes online when you
  press **Check for updates**, to ask GitHub for the newest version and to install it.

## Install it

Download the newest version from this repository's **Releases** page.

- **Windows 10 or 11**: run the file that ends in `-setup.exe`. It does not need
  administrator rights. Continuit is not signed yet, so Windows may say that it
  "protected your PC". Choose **More info**, then **Run anyway**.
- **macOS**: open the `.dmg` and drag Continuit to Applications. If macOS will not open
  it, go to **System Settings > Privacy & Security** and choose **Open Anyway**.
- **Linux**: use the `.AppImage`, or the `.deb` on Debian and Ubuntu.

Continuit is made and tested on Windows. The macOS and Linux versions are built from the
same code, but nobody has tried them yet. Reports are welcome.

Then press **Start the tutorial** on the first screen. It takes about ten minutes. The same
[guide](docs/guide.md) is here too.

## Documentation

- [Guide](docs/guide.md): the tutorial, and how everything works
- [Unity player](unity/org.continuit.player/README.md) and
  [Godot player](godot/addons/continuit/README.md): play a story in your game
- [How a story plays](docs/story-rules.md): the exact rules
- [How it is checked](docs/deep-checks.md): what the checks prove, and what they do not
- [Story format](docs/story-format.md) and [story bundle](docs/story-bundle.md): the files,
  for tools and other game engines
- [Sample stories](samples/README.md)
- [What changed](CHANGELOG.md)

## Build it yourself

You need Node 24, Rust, and the [Tauri requirements](https://tauri.app/start/prerequisites/)
for your system.

```
npm install
npm run tauri dev
```

[CONTRIBUTING.md](CONTRIBUTING.md) explains how the code is put together, how to test it and
how to help.

## Licence

[MIT](LICENSE). Stories you write with Continuit are entirely your own.

Continuit is made with [Tauri](https://tauri.app), [React Flow](https://reactflow.dev) and the
Barlow font, among others. [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt) has all their
licences.
