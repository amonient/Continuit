# Story format, version 8

A project is a folder of JSON files. The exact definition is
[`model.rs`](../crates/continuit-core/src/model.rs), and
[`every-feature`](../crates/continuit-core/tests/fixtures/every-feature) is a
small project that uses all of it.

```
my-story/
  continuit.json        name, format version, language, start scene, last day, look of the web page
  layout.json           where scenes sit on the map, and the sticky notes between them
  scenes/scn_*.json     one file per scene
  world/*.json          chapters, quests, npcs, items, factions, stats, areas, flags, rules,
                        wordings, answers, tags
  translations/*.json   one file per language
  reader-notes.json     what readers of the web page said
  pictures/*            what the web page shows
  sounds/*              what the web page and games play
  history/*             earlier versions. Not part of the story
```

Empty lists have no file, and fields left at their default are not written.
Unknown fields are errors, so a typo is reported rather than lost on save.

## IDs

Everything refers to everything else by ID, never by name, so renaming changes
one file. IDs are permanent and unique across the project.

| Prefix | Thing | Prefix | Thing |
| --- | --- | --- | --- |
| `scn_` | scene | `npc_` | NPC |
| `blk_` | block | `itm_` | item |
| `opt_` | choice option | `fac_` | faction |
| `brn_` | check branch | `stt_` | stat |
| `chp_` | chapter | `are_` | area |
| `qst_` | quest | `flg_` | flag |
| `stg_` | quest stage | `out_` | outcome of chance |
| `not_` | note from a reader | `rul_` | rule |
| `wrd_` | wording | `cas_` | case of a wording |
| `tag_` | tag | `stk_` | sticky note |
| `ans_` | remembered answer | | |

After the prefix come lowercase letters, digits, `_` or `-`. A scene's ID is its
file name. To duplicate a scene by hand, give the copy new block, option,
branch and outcome IDs too. Translations and voice lines attach to block and option IDs.

## Scenes

```json
{
  "name": "Harbour at dawn",
  "area": "are_harbour",
  "open": { "until": { "type": "day", "compare": ">", "value": 3 } },
  "repeatable": true,
  "blocks": [],
  "next": "leave"
}
```

How all of this plays out is described in [story rules](story-rules.md).

- Without `open`, a scene can only be reached by a link. With it, the player can
  walk in while `when` holds, until `until` holds. `{}` means always.
- `next` is what follows the last block: `{ "scene": "scn_x" }`, `"leave"` (back
  to free roam), `"return"` (back to the scene that [visits](story-rules.md#visits) this one) or
  `"ending"`. Leaving it out means not decided yet.
- `presence` says how speakers take part: `here` (alive and in the area),
  `remote` (alive, anywhere) or `flashback` (no expectations). A line of
  dialogue can override it.

A quest's `availability` works like `open`: when it can begin, and when it
expires if unfinished.

## Blocks

| Type | Holds |
| --- | --- |
| `dialogue` | `speaker` (`"narrator"`, `"player"` or `{ "npc": "npc_x" }`), `emotion`, `text`, `when` |
| `choice` | `prompt` and `options`, each with `text`, `when`, `effects` and `to`, and `"once": true` for one that is gone for good once it was picked; an optional `timeLimit`; and `typed` when the player [types an answer](#typed-answers) |
| `trigger` | `effects`, and an optional `when` |
| `check` | `branches`, tried in order, each with `when` and `to`; then `otherwise` |
| `chance` | `outcomes`, each with `weight`, `effects` and `to`; and an optional `when` |
| `visit` | `scene`, the ID of another scene to play before this one goes on; and an optional `when`. Leaving out `scene` means not decided yet |

`to` and `otherwise` are `{ "scene": "scn_x" }`, `"continue"` (the next block),
`"leave"` or `"return"`. Leaving them out means not decided yet.

`timeLimit` is `{ "seconds": 8, "option": "opt_x" }`: how long the player has, in whole seconds from 1,
and which of the options is picked when time is up. While that option is ruled out, there is no limit.

`weight` is a whole number from 1. An outcome comes up as often as its `weight` is a part of all of
them together, so 30 and 70 mean the same as 3 and 7.

### Typed answers

With `"typed": true`, the player types instead of seeing the options of a choice. The `text` of each
option is then what picks it: one answer, or several with commas between them, such as
`lantern, a lantern`. An option with `"anyOther": true` is picked by whatever no other option accepts,
and has no text. Everything else about options stays the same.

- Options that are ruled out accept nothing. Of the others, the first that accepts the answer is
  picked, then the first with `anyOther`. Without one the player is asked again, and nothing has
  happened.
- Only whole answers count. Capitals do not matter. Apostrophes are left out of both the answer and
  what was typed, and everything else that is not a letter, a mark on one or a digit counts as a space.
  Accents do matter. Something with no letters or digits at all, such as `?`, is compared as it is.
- `，`, `、` and `،` are commas too. A `,` between two digits is part of a number, and one after a
  backslash is part of the answer.
- [Values](#text) in an answer are filled in first, so `{itm_coins}` is how many there are at that time.
- Nothing typed is no answer.

`"keep": "ans_x"` in such a choice remembers what was typed, whichever option it picked, in place of
what was remembered before. When time runs out, or a game picks an option by itself, nothing was typed
and nothing changes. `world/answers.json` lists what can be remembered, each with an `id`, a `name`
for the author, and `start`, which is what texts show until the player has answered. Nothing in the
story can depend on it: for that, give the choice options of its own.

[`answers.json`](../crates/continuit-core/tests/fixtures/answers.json) has examples of all of this.

## Text

What players read, which is `text` and `prompt`, can have these in it:

| Written | Shows |
| --- | --- |
| `{itm_x}`, `{stt_x}`, `{fac_x}` | How many or how much there is right now |
| `{wrd_x}` | What a [wording](#wordings) says right now |
| `{ans_x}` | What the player [typed](#typed-answers), or the `start` of that answer until then. Stars and braces in it are only signs |
| `{day}` | The day |
| `{player}` | The player's name, or `playerName` in `continuit.json` until they have one, or "Player" |
| `*text*`, `**text**`, `***text***` | Italic, bold, and both |
| `\*`, `\{` | A plain star or brace |

- Anything else in braces is shown as it is written, and is worth a look to the checks.
- A star opens a style only when a letter or other sign follows it, and closes one only when
  it follows one. Stars that do neither, or that have no partner, are plain.
- The exact answers for difficult cases are in
  [`text.json`](../crates/continuit-core/tests/fixtures/text.json). The app, the web page and
  the players for Unity and Godot are all tested with it.

## Pictures and the web page

A scene can have a `picture`: `{ "file": "harbour.webp", "description": "Boats at dawn" }`.
The file is in the `pictures` folder, and is a PNG, JPEG, WebP or GIF. Only the web page
shows pictures. An NPC can have a `portrait` of the same kind, which is beside what they say.
Its `moods` are other ones, for lines with that emotion: `[{ "emotion": "tired", "file": "mara-tired.webp" }]`.
Capitals make no difference.

A scene can also have `music`: `{ "file": "rain.mp3" }`, or `"silence"`. Without it, what was
playing goes on. A line can have a `sound`: `"bell.ogg"`. Those files are in the `sounds`
folder, and are MP3, M4A, OGG or WAV. Exported stories for games have neither.

`page` in `continuit.json` has the look of that page. All of it can be left out:

| Field | Holds |
| --- | --- |
| `theme` | `auto` (light or dark, as the reader's system), `light`, `dark`, `parchment`, `forest`, `midnight` or `rose` |
| `accent` | A colour such as `#8a3b1e`. The page makes it darker or lighter if it would be hard to read |
| `lettering` | `book`, `plain` or `typewriter` |
| `cover` | A picture, as in a scene |
| `notes` | `true` when readers can write notes. They cannot when it is left out |
| `endings` | `true` when readers are told how many of the endings they have found |
| `status` | `true` when readers can look up their items, stats and factions |

With `status`, an item, stat or faction with `"hidden": true` is not shown there. Exported stories for
games leave `hidden` out.

## Notes from readers

`reader-notes.json` is a list. Only `id`, `scene` and `text` are always there:

| Field | Holds |
| --- | --- |
| `id` | The note's own ID. Loading the same note again changes it instead of adding another |
| `reader` | What the reader calls themselves |
| `scene`, `block` | What it is about. Without `block` it is the scene, such as its end. Either can be gone from the story |
| `text` | What they wrote |
| `about` | The text of the line, or the prompt of the choice, as it was in the page |
| `language` | The translation they were reading |
| `path` | What they did from the beginning: a number for so many lines read, or the ID of the option picked, the outcome that came up or the scene walked into |
| `done` | `true` once the author has dealt with it |

The file that a reader sends has the same notes, without `reader` and `done`, in
`{ "continuitNotes": 1, "story": "…", "start": "scn_…", "reader": "…", "notes": […] }`.

## Translations

`language` in `continuit.json` is what the story is written in, such as `es`. English when it is
left out. Each translation is a file named after its language:

```json
{
  "texts": {
    "blk_7k2m9x4qwz": { "from": "Night falls.", "to": "La nuit tombe." },
    "emotion:wary": { "from": "wary", "to": "méfiante" }
  }
}
```

`from` is what the author's text was at the time. When that is another by now, the app points the
translation out. Texts without a translation show as they are. A language is written as `fr`,
`pt-BR`, `zh-Hans` or `sr-Latn-RS`, with the same capitals, and the keys are:

| Key | Translates |
| --- | --- |
| The ID of a block | The `text` of a line, or the `prompt` of a choice |
| The ID of an option | Its `text` |
| The ID of a case of a wording | Its `text` |
| The ID of a wording | Its `text`, for when no case holds |
| The ID of a remembered answer | Its `start` |
| The ID of an NPC, area, item, stat, faction, quest, quest stage or open scene | Its `name` |
| `name`, `playerName` | The same in `continuit.json` |
| `emotion:` and an emotion | That emotion, wherever it is used |
| `picture:` and the ID of a scene or NPC, or `picture:cover` | The `description` of the picture |
| `page:` and a word | What the web page says itself. [`words.ts`](../src/page/words.ts) lists them |

Lines, questions, options and wordings can have [values and styles](#text) in them, and the rest cannot.

## Conditions

- Groups: `all`, `any`, `atLeast` (with a `count`), `not`
- Facts: `flag`, `item`, `stat`, `faction`, `npcStatus`, `npcIn`,
  `areaUnlocked`, `questStatus`, `questStage`, `day`, `scenePlayed`, `timesPlayed`

`timesPlayed` has a `scene`, a `compare` and a `value`, and is about how often the player has left that scene.

`compare` is one of `==`, `!=`, `<`, `<=`, `>`, `>=`.

Required, "any two of" and optional missions are all conditions:

- Required: put `questStatus` in the `when` of the scene or quest that needs it.
- Any two of three: the same, inside `atLeast` with `"count": 2`.
- Optional: test it on a line, option or check inside the scene instead.

## Wordings

Words that depend on what happened, for any [text](#text) to show. They change nothing else in play.

```json
{
  "id": "wrd_mara_calls_you",
  "name": "friend",
  "cases": [
    { "id": "cas_trusts", "when": { "type": "flag", "flag": "flg_helped", "is": true }, "text": "friend" }
  ],
  "text": "stranger"
}
```

- The first of the `cases` whose `when` holds says what it is. When none does, it is `text`. Either
  can be left out, and then there is nothing in its place.
- The words can have values and styles of their own. A style around `{wrd_mara_calls_you}` goes for
  all of them too, and one that begins in the wording has to end there.
- With `varies`, it goes through its `cases` by itself, whatever their `when`, and `text` only counts
  when there are none. `"inOrder"` begins at the first and stays at the last, `"around"` begins again
  after the last, and `"random"` picks any. Each goes on when the player leaves a line or choice that
  shows it, by one step however often it is in there. With three cases or more, `"random"` never picks
  the same one twice in a row.
- A case without a `when` always holds.
- A wording in another wording is shown as it is written, and is worth a look to the checks.

## Details

Scenes, chapters, quests, NPCs, items, factions, stats, areas and flags can have `details`: whatever
else the author keeps about them. They change nothing in play, but a game can read them.

```json
"details": [{ "name": "Voice", "text": "Low, and never in a hurry" }, { "name": "Portrait", "text": "mara.png" }]
```

The `text` is plain: it has no values or styles. Of two with the same `name`, a game gets the first, and
one without a name is only for the author.

## Tags and sticky notes

These are for the author. They change nothing in play, and are left out of a
[story bundle](story-bundle.md).

- A scene's `tags` is a list of IDs from `world/tags.json`, where each has a `name` and a `color`. An
  ID that is not there is ignored.
- The sticky notes on the map are the `notes` in `layout.json`. Each has an `id`, `x`, `y`, `width`,
  `height`, `color` and `text`.
- A `color` is `purple`, `teal`, `pink`, `olive`, `brown` or `slate`.

## Rules

What the author wants to be true of the story, whichever way it goes. Rules change nothing in play, and
are left out of a [story bundle](story-bundle.md).

```json
{
  "id": "rul_dawn",
  "name": "Dawn is for people who kept Ines safe",
  "must": "always",
  "at": { "ending": "scn_dawn" },
  "when": { "type": "npcStatus", "npc": "npc_ines", "is": "alive" }
}
```

- `must` is `never` (no route may make `when` hold), `always` (it holds on every route) or `possible`
  (at least one route makes it hold).
- `at` is where it counts: `"anytime"`, `{ "scene": "scn_x" }` (each time that scene begins),
  `"endings"` or `{ "ending": "scn_x" }`. Leaving it out means at any time.

## Effects

`setFlag`, `giveItem`, `takeItem`, `adjustStat`, `adjustFaction`, `moveNpc`,
`setNpcStatus`, `setAreaUnlocked`, `setQuestStatus`, `setQuestStage`,
`advanceDay`.

Items, stats, factions and days all have a maximum. The checker needs those
limits to be able to prove anything.

## Saving

Only files whose content changed are written. If one of those was edited outside
Continuit since it was read, nothing is written and the save reports the files,
with any others that were changed, added or deleted there. When the author keeps
their own version, all of those are replaced or removed, so that the folder holds
just that version. What was in them goes to `history` first: as a version, or as
plain copies in `history/replaced-*` when they cannot be read as a project.
Links to things that do not exist can be saved: reporting them is the checker's
job.

Every ten minutes of work, what is about to be replaced goes to `history` first. Each file there is
named after the time, in seconds since 1970, and packed with gzip. Inside is a line of JSON about
the version, then one with the whole project. Any of them can be deleted, and Git ignores them.

## Versions

Version 7 added `timeLimit` and [typed answers](#typed-answers), which can be remembered. Version 6 added [rules](#rules), [wordings](#wordings), [details](#details), and [tags and sticky notes](#tags-and-sticky-notes). Version 5 added [notes from readers](#notes-from-readers), and
[`music` and `sound`](#pictures-and-the-web-page). Version 4 added [`chance`, `visit`](#blocks) and `"return"`. Version 3 added [translations](#translations) and `language`. Version 2 added everything under
[Text](#text) and [Pictures and the web page](#pictures-and-the-web-page). Continuit still opens
older versions, and saves them as version 8 at the first change. A star or brace in a story of
version 1 now means what it does here.
