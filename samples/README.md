# Sample stories

Four small, complete stories with nothing wrong in them. Each is an ordinary
project folder.

| Folder | Story | Shows |
| --- | --- | --- |
| `linear` | The Last Train | Links only, choices that matter later, a flashback |
| `hub` | The Lantern Festival | Side quests in any order, "any two of three", reputation |
| `open` | Salt Flats | Free roam, a resource to spend, an NPC who can move or die |
| `days` | Five Days to Midwinter | A day counter, quests that expire, an NPC who leaves |

## Planted faults

`faults/<sample>.json` lists ways to break each story. Every fault has:

- `id` and `why`: what was broken, in plain words
- `edits`: the change to make to a copy of the sample. `at` is a
  [JSON pointer](https://www.rfc-editor.org/rfc/rfc6901).
- `expect`: everything the checker should report, and nothing else

| Result | Means |
| --- | --- |
| `missing <where> <id>` | Refers to something that does not exist |
| `limits <id>` | The start value is outside the limits |
| `noDayCounter <where>` | Uses days in a project without a day counter |
| `neverSet <id>` | Checked or needed, but nothing ever changes it |
| `neverChecked <id>` | Changed, but nothing ever checks it |
| `contradiction <where>` | The condition can never hold, whatever happens in the story, because of its own parts or the limits |
| `ghostSpeaker <line> <problem>` | A line is spoken by someone `dead`, `missing` or `elsewhere` |
| `softLock <move>` | The option, line or scene entered that puts every ending out of reach. It is the start scene when no ending can ever be reached |
| `unreachable <id>` | No playthrough gets to this scene, line, option, branch or trigger, or completes this quest. The contents of an unreachable scene are not listed |

The tests confirm these results by trying every possible playthrough, except
`contradiction`: for that they confirm only that the thing is unreachable.

When adding a fault, keep the sample small enough for that, and break one thing
at a time.
