# Story format, version 1

A project is a folder of JSON files. The exact definition is
[`model.rs`](../crates/continuit-core/src/model.rs), and
[`every-feature`](../crates/continuit-core/tests/fixtures/every-feature) is a
small project that uses all of it.

```
my-story/
  continuit.json        name, format version, start scene, last day
  layout.json           where scenes sit on the map
  scenes/scn_*.json     one file per scene
  world/*.json          chapters, quests, npcs, items, factions, stats, areas, flags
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
| `stg_` | quest stage | | |

After the prefix come lowercase letters, digits, `_` or `-`. A scene's ID is its
file name. To duplicate a scene by hand, give the copy new block, option and
branch IDs too. Translations and voice lines attach to block and option IDs.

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
  to free roam) or `"ending"`. Leaving it out means not decided yet.
- `presence` says how speakers take part: `here` (alive and in the area),
  `remote` (alive, anywhere) or `flashback` (no expectations). A line of
  dialogue can override it.

A quest's `availability` works like `open`: when it can begin, and when it
expires if unfinished.

## Blocks

| Type | Holds |
| --- | --- |
| `dialogue` | `speaker` (`"narrator"`, `"player"` or `{ "npc": "npc_x" }`), `emotion`, `text`, `when` |
| `choice` | `prompt` and `options`, each with `text`, `when`, `effects` and `to` |
| `trigger` | `effects`, and an optional `when` |
| `check` | `branches`, tried in order, each with `when` and `to`; then `otherwise` |

`to` and `otherwise` are `{ "scene": "scn_x" }`, `"continue"` (the next block) or
`"leave"`. Leaving them out means not decided yet.

## Conditions

- Groups: `all`, `any`, `atLeast` (with a `count`), `not`
- Facts: `flag`, `item`, `stat`, `faction`, `npcStatus`, `npcIn`,
  `areaUnlocked`, `questStatus`, `questStage`, `day`, `scenePlayed`

`compare` is one of `==`, `!=`, `<`, `<=`, `>`, `>=`.

Required, "any two of" and optional missions are all conditions:

- Required: put `questStatus` in the `when` of the scene or quest that needs it.
- Any two of three: the same, inside `atLeast` with `"count": 2`.
- Optional: test it on a line, option or check inside the scene instead.

## Effects

`setFlag`, `giveItem`, `takeItem`, `adjustStat`, `adjustFaction`, `moveNpc`,
`setNpcStatus`, `setAreaUnlocked`, `setQuestStatus`, `setQuestStage`,
`advanceDay`.

Items, stats, factions and days all have a maximum. The checker needs those
limits to be able to prove anything.

## Saving

Only files whose content changed are written. If one of those was edited outside
Continuit since it was read, nothing is written and the save reports the files.
Links to things that do not exist can be saved: reporting them is the checker's
job.
