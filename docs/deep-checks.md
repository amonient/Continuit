# Deep checks

The deep checks look for soft-locks, ghost speakers, and anything no route can
reach. They play the story by [the same rules](story-rules.md) as the simulator.
The code is in [`deep`](../crates/continuit-core/src/deep/mod.rs).

## Three answers

- **Broken**: comes with the moves that show it, in as few decisions as
  possible. Reading a line does not count as a decision. Something unreachable
  has no moves to show.
- **Proven**: every route was tried, and nothing was wrong.
- **Not proven**: there were too many routes to try. The report lists what was
  left open: whether there may be more soft-locks, what has not been reached
  yet, and which speakers were not fully checked.

A partial search still reports the problems it met, because each one has moves
that show it. It never calls something unreachable unless every route that
matters was tried.

## What a quest means for an ending

The quest lanes show, for every quest and ending:

- **Needed for**: no route gets to the ending without completing the quest.
- **Rules out**: no route gets there once the quest is completed.
- **Can affect**: routes get there both ways, but what the quest changes is
  looked at on the way.
- **May affect**: there were too many routes to tell. It is never guessed.

Quests that make no difference are left out, as are endings that no route gets
to, which have an alert of their own. The code is in
[`endings`](../crates/continuit-core/src/deep/endings.rs).

## The author's own rules

Each [rule](story-format.md#rules) is settled by a search of the scenes that lead to where it counts
and whatever can change what it asks about. Rules that need the same part of the story share a search. So a rule about one quest can be proven in a story that is
too large to prove as a whole. The code is in
[`rules`](../crates/continuit-core/src/deep/rules.rs).

- At any time means whenever play waits for the player, or has ended. What is only so between two blocks
  that run by themselves does not count.
- When a scene begins means before anything in it has happened.
- A rule about a place that play never gets to has nothing to hold for, and the answer says so.
- The search ends as soon as it has the shortest way to what it looks for.
- A rule that refers to something missing is not tried, because half of it would mean something else.

## Unfinished stories

A link that has not been decided yet may still lead to an ending, so nothing is
called broken for want of one. Such findings are marked unfinished, and the
interface shows them in amber. A dead end that no undecided link could get the
player out of is broken all the same.

## In the editor

The interface sends the story after a pause in the editing. The instant checks
answer at once; the routes follow from
[another thread](../src-tauri/src/checks.rs), which stops as soon as there is a
newer draft. Changes to words or to the map are not a new draft.
[`report`](../crates/continuit-core/src/report.rs) turns what both found into
alerts, and leaves out what follows from an alert that is already there.

## Keeping the number of routes down

1. **Only what matters.** Scenes joined by links form a group, and free roam is
   the only way between groups. A group is searched together with the groups that
   can change something it reads, and no others. Side quests that have nothing to
   do with each other are checked one at a time. A scene that several groups visit
   is checked as a part of each, so sharing one does not tie them together.
2. **Forgetting.** Once nothing ahead can read a flag, situations that differ
   only in that flag count as one.
3. **Counting only as far as needed.** How often a scene was played stops counting
   just past the highest number that anything in the search asks about.
4. **Reading on.** Lines that follow each other in a scene are one step.

None of these change the answers. The tests compare them with
[playing every route](../crates/continuit-core/tests/oracle/mod.rs) the slow way,
on the samples and on random stories. To try many more random stories:

```
STORIES=60000 cargo test --release -p continuit-core --test deep random_stories
STORIES=60000 cargo test --release -p continuit-core --test endings random_stories
STORIES=60000 cargo test --release -p continuit-core --test rules random_rules
```

## What is hard to prove

Many side quests that all feed one thing the ending needs, such as a shared
reputation, have to be tried in every combination. With the default limits, that
stops being provable at around a dozen three-scene quests. Separate quests have
no such limit.
