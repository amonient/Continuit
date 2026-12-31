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

## Keeping the number of routes down

1. **Only what matters.** Scenes joined by links form a group, and free roam is
   the only way between groups. A group is searched together with the groups that
   can change something it reads, and no others. Side quests that have nothing to
   do with each other are checked one at a time.
2. **Forgetting.** Once nothing ahead can read a flag, situations that differ
   only in that flag count as one.
3. **Reading on.** Lines that follow each other in a scene are one step.

None of these change the answers. The tests compare them with
[playing every route](../crates/continuit-core/tests/oracle/mod.rs) the slow way,
on the samples and on random stories. To try many more random stories:

```
STORIES=60000 cargo test --release -p continuit-core --test deep random_stories
```

## What is hard to prove

Many side quests that all feed one thing the ending needs, such as a shared
reputation, have to be tried in every combination. With the default limits, that
stops being provable at around a dozen three-scene quests. Separate quests have
no such limit.
