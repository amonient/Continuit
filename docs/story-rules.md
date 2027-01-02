# How a story plays

These rules are shared by the simulator and the checker, and game engine players
must match them ([story bundle](story-bundle.md) has more for whoever writes one).
They are implemented in
[`play.rs`](../crates/continuit-core/src/play.rs) and tested in
[`tests/play.rs`](../crates/continuit-core/tests/play.rs).

## Moving through a story

1. A new game opens with the start scene.
2. Blocks run from top to bottom. Play stops for the player at a line of
   dialogue, a choice, free roam or an ending. Triggers, checks and
   chance run by themselves, and lines whose `when` does not hold are skipped.
3. A choice shows only the options whose `when` holds, without those with `once` that were picked
   before, in whatever visit or playing of the scene that was. The picked option's
   effects happen before its link is followed. With a time limit, one of them is picked when time is
   up, as if the player had picked it. While that one is not shown, there is no limit. Where the
   player [types an answer](story-format.md#typed-answers), it picks the option that accepts it. If
   none does, play stays where it is.
4. A check takes the first branch whose `when` holds, or else `otherwise`.
5. Chance takes one of its outcomes, each as often as its `weight` says. Its effects happen before
   its link is followed. A chance whose `when` does not hold is skipped.
6. A visit whose `when` holds plays its scene. Play goes on after the visit once that
   [returns](#visits).
7. In free roam, the player picks from the scenes that are open.

A scene counts as played once the player leaves it, by any route. `timesPlayed` is how often that
happened, so it is 0 while the player is in a scene for the first time.

The checks leave time out of it: the player could have picked the same option in time.

For the checks, chance is like a choice that nobody makes: every outcome is tried, however rare.
In the simulator the author can roll, or say what comes up.

## Visits

A `visit` block plays another scene from its start. The scene it is in waits, and the visit itself
does not count as leaving it. Visits ignore whether a scene is open, as links do.

- `"return"` goes back to the scene that waits, at the block after the visit. With more than one
  waiting, it goes to the one that began waiting last. With none, it is the same as `"leave"`.
- A visited scene can link on to others, and any of those can return. A scene *can return* when one
  of its links is `"return"` or leads to a scene that can return. That counts every `next`, `to`
  and `otherwise` as written, whether play can get there or not. The scene of a visit does not count.
- When play gets to a scene that cannot return, to free roam or to an ending, every scene that waits
  has been left. Each place that waits counts its scene as played once more, and nothing waits any more.
- Each visit block waits at most once. When play gets to it again while it waits, it only moves to
  the front.

## Which scenes are open

The player can walk into a scene when all of these are true:

- it has `open`, its `when` holds, and its `until` has never held
- its area, if it has one, is unlocked
- it has not been played, or it is `repeatable`
- its quest, if it has one, allows it:

| Quest is | Its scenes are |
| --- | --- |
| not started | open if the quest's `when` holds and it has not expired |
| active | open |
| completed | open |
| failed | closed |

Links ignore all of this. A link always leads to its scene, even one that is
closed, already played or in a locked area.

## Time running out

- `until` closes a scene or quest for good, even if it stops holding later.
- It is looked at after each trigger block, picked option, outcome or finished scene, not
  between the effects inside one. Completing a quest and moving to the day it
  expires in the same trigger counts as finishing in time.
- An active quest that expires becomes failed. One that never started stays not
  started, but can no longer begin.

## Effects

- Items, stats, factions and the day stop at their limits. Taking more than the
  player has leaves none.
- `setQuestStatus` and `setQuestStage` always work, whatever the quest's `when`
  says. If the quest has expired, making it active fails it at once.
- The day only moves through `advanceDay`.

## Getting stuck

A playthrough is stuck when:

- the start scene is not set
- a link is undecided, or leads to a missing scene, and so for the scene of a visit
- every option in a choice is ruled out, or a chance has no outcomes
- nothing is open in free roam
- scenes link in a circle that never stops for the player (after 10,000 blocks)

## Unfinished drafts

Drafts can be played. A condition about something that does not exist never
holds, and an effect on it does nothing. Each one is recorded for the checker.
