# Story bundle, version 6

"Export" writes a story to one JSON file, for a game to play. This page is for
anyone who writes a player for it. There are some already, for
[Unity](../unity/org.continuit.player/README.md) and [Godot](../godot/addons/continuit/README.md).

The file is made by [`bundle.rs`](../crates/continuit-core/src/bundle.rs). It is
UTF-8, with or without a byte-order mark.

```json
{
  "continuit": 2,
  "name": "The Lantern Festival",
  "start": "scn_arrival",
  "lastDay": 5,
  "playerName": "Wren",
  "language": "en",
  "world": {
    "chapters": [], "quests": [], "npcs": [], "items": [],
    "factions": [], "stats": [], "areas": [], "flags": [], "wordings": [],
    "answers": []
  },
  "scenes": [
    { "id": "scn_arrival", "name": "Festival eve", "blocks": [], "next": "leave" }
  ],
  "translations": {
    "fr": { "scn_arrival": "La veille de la fête" }
  }
}
```

| Field | Holds |
| --- | --- |
| `continuit` | The version of this format, or a [lower one](#versions) for a story that older players can play too. It also marks the file as a bundle |
| `start` | The scene a new game begins in. Left out when there is none |
| `lastDay` | The last day of the day counter. Left out in a story without days |
| `playerName` | What `{player}` shows until the player has a name. Left out when the author gave none |
| `language` | What the story is written in. Left out for English, or when the author never said |
| `world` | Everything in the project's `world` folder, under the names of its files |
| `scenes` | Every scene, sorted by ID. Show open scenes in this order |
| `translations` | The texts in each other language, by the keys in [the story format](story-format.md#translations). Left out when there are none |

What is inside `world` and `scenes` is written as in
[the story format](story-format.md), with two differences: a scene has its `id`
in it, and there are no `notes`. There are [`details`](story-format.md#details), except in a web page. The map, the pictures and the look of the web page are left
out too.

A scene can have `music`, and a line a `sound`, as in [the story format](story-format.md#pictures-and-the-web-page).
Continuit puts those files in a folder beside the story, which has its name without `.json` and then ` sounds`.
A web page has neither in its story, but in its look.

## Fields that are left out

A field is left out when it has its usual value.

| Left out | Means |
| --- | --- |
| a list | empty |
| `when` | always |
| `until` | never closes |
| `open` | the player can never walk in, only be led in by a link |
| `next`, `to`, `otherwise`, or `scene` of a visit | not decided |
| `presence` of a scene | `here` |
| `presence` of a line | that of its scene |
| `status` of an NPC | `alive` |
| `area` of an NPC, or `to` in `moveNpc` | nowhere the player can go |
| `start` of an item or flag | 0, or off |
| `repeatable` | no |
| `emotion`, `prompt` | empty |
| `timeLimit` | the player has all the time they want |
| `typed`, `anyOther`, `once` | no |
| `keep` | what is typed is not remembered |
| `start` of a remembered answer | empty |

## Playing it

A player must follow [how a story plays](story-rules.md). These details matter
as well:

- **Text.** Lines, questions and options can have
  [values and styles](story-format.md#text) in them. Fill in the values when the text comes
  up, and keep them in what was already shown.
- **Wordings.** Read what a [wording](story-format.md#wordings) says for values and styles on its
  own, in the language that is shown, and then put it in its place. Styles around it are added to its
  own. A wording in another one stays as it is written, and so does one that does not exist.
- **Wordings that vary.** Keep the place of each in the saved game, by the ID of its case. They go on
  when the player continues from a line or picks an option, before anything else happens. An option
  that is ruled out counts as shown. Any dice will do for the random ones. Continuit's own players use
  the same in all of them, to be tested against each other: see
  [`variety.rs`](../crates/continuit-core/src/variety.rs).
- **Languages.** Show a text from `translations` in its place where there is one. Without one, or
  for an empty one, show the author's. It changes nothing about how the story plays.
- **Start values.** Items, stats and factions begin at `start`, within their
  limits. The least of an item is 0. Quests begin as `notStarted` at their first
  stage, and the day at 1. Then everything whose `until` holds expires, before
  the start scene begins.
- **Limits.** If `max` is below `min`, both are `min`. Amounts above
  2,147,483,647 count as that. Adding must not overflow on the way to a limit.
- **Running out of time.** Look at every `until` first, then close all that
  hold, and then fail the active quests among everything that has closed so far.
  Repeat until nothing changes, because one quest failing can end another.
- **Quest stages.** `setQuestStage` also makes the quest active. A `questStage`
  condition holds only while the quest is active, and compares places in the
  list of stages.
- **Things that do not exist.** Unfinished stories can be exported. A condition
  about something missing never holds, so `not` around it always does. An effect
  on it does nothing. That includes moving an NPC to a missing area, setting a
  missing stage, and anything about days without a `lastDay`. A scene ignores an
  area or quest that is missing.
- **Empty groups.** An empty `all` holds, and an empty `any` does not. `atLeast`
  with a `count` of 0 holds.
- **Chance.** Roll when play gets there, not before, and do it evenly: with weights 30 and 70, the
  first comes up in 30 of 100 rolls. The weights together can be more than 2,147,483,647. Games may
  want to show dice of their own, so let them take over the roll if they ask for it.
- **Typed answers.** Where a choice is [`typed`](story-format.md#typed-answers), do not show the options.
  Let the player type, and pick the option that accepts it. In a translated story, the answers are those
  from `translations`. Without an option for it, ask again.
  With `keep`, remember what was typed, without the spaces around it, before the option's effects. Save
  it with the game.
- **Time limits.** When the `seconds` of a [`timeLimit`](story-format.md#blocks) are over, pick its
  `option`, as if the player had. If that is ruled out or does not exist, there is no limit. Let time
  stand still while the game is paused. Not everyone can choose that fast, so let players turn limits
  off.
- **Options that go away.** Remember each picked option with `once` by its ID, before its effects, and put
  that in a saved game. Do not show one again, not even as ruled out.
- **How often a scene was played.** Keep the number in a saved game, and stop at 2,147,483,647.
  `scenePlayed` holds from 1.
- **Music and sounds.** Music plays over and over until a scene begins that has other music, or `"silence"`.
  After a visit, what played in the scene that waited comes back. Put in a saved game which scene the music is
  from, so that the author can still choose another file. Play the sound of a line once, and stop it when
  play goes on.
- **Visits.** Work out which scenes [can return](story-rules.md#visits) once, when the story is
  read. Leaving a scene marks it and everything that stops waiting as played, and only then is every
  `until` looked at. Put the places that wait in a saved game too. If one is gone when the save is
  loaded, count its scene as played once more.
- **Playing a scene.** A scene that gets stuck on a link was not left, so it does
  not count as played.
- **Circles.** Passing over a block, rolling for chance, beginning a visit and following the link after the last
  block each count as one of the 10,000 steps that can go by without the player.

## Versions

`continuit` goes up when a player made for the version before could get a story
wrong. Refuse a higher version than you know. Ignore fields you do not know, but
refuse a block, condition or effect that you do not know: leaving it out would
change the story without a word.

Version 6 added `once` for options, and the `timesPlayed` condition. A story with neither is still written as
version 5 or lower. Version 5 added `typed` choices and `answers`. A story without either is still written as version 4 or lower. Version 4 added `wordings`. A story without them is still written as version 3 or lower, and has
no list of them. Version 3 added the `chance` and `visit` blocks, and `"return"`. A story without any of these is
written as version 2, so that older players can go on with it. Version 2 added values and styles in text, and `playerName`. `language`
and `translations` came later, and a player that does not know them plays the story as it was
written. So did `timeLimit`, without which players have all the time they want, and `music` and `sound`, without
which they hear nothing.

## Testing a player

Continuit can record how stories play, to compare a player with:

```
WALKS=<folder> cargo test -p continuit-core --test bundle -- --ignored
```

In PowerShell, set it first with `$env:WALKS = "<folder>"`.

This writes the samples, all their planted faults and 3,000 random stories. Set
`STORIES` for another number. Every file is a list of stories:

| Field | Holds |
| --- | --- |
| `story` | The bundle, as text |
| `variables` | What the numbers in `values` are about, such as `flag flg_x`. In `played scn_x 3`, Continuit stops counting at 3, so compare with no more than that |
| `states` | Situations play can get to. The first is a new game |
| `isWhole` | Whether these are all of them. Random stories stop at 300 |

Each of the `states` has:

- `now`: what the player is faced with, such as `line scn_a blk_1`, `chance scn_a blk_2`,
  `roaming` or `stuck noOption scn_a`
- `values`: everything the story remembers, with `false` as 0 and `true` as 1.
  Statuses count from 0 in the order of the story format. Areas and stages are
  places in their lists, and -1 is nowhere.
- `says`: what the player reads, with its values filled in and without the styles
- `next`: each thing the player can do, or that can come up by chance, in order, and
  the place in `states` that it leads to. The place is `null` when it is not in the list.

[`SameAsContinuitTests.cs`](../unity/org.continuit.player/Tests/Editor/SameAsContinuitTests.cs)
and [`walks.gd`](../godot/tests/walks.gd) show how to use them.
