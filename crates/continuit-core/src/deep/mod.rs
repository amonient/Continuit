//! Checks that try every route through a story.
//!
//! Each answer is one of three: broken, with the moves that show it; proven
//! fine; or not proven, when a story has too many routes to try within the
//! limits. Nothing is ever reported broken on a guess.

mod endings;
mod rules;
mod search;
mod slice;

pub use endings::{Effect, QuestEffect, quest_effects};
pub use rules::{RuleResult, Verdict};

use crate::checks::{can_be_skipped, possible, returns};
use crate::id::RuleId;
use crate::model::*;
use crate::play::{Action, SpeakerProblem};
use crate::story::*;
use indexmap::IndexMap;
use search::{Doom, DoomedBy, Goal, Items, Met, Prospects, Search};
use slice::{BitSet, Slice, Structure};
use std::collections::BTreeSet;
use std::sync::atomic::{AtomicBool, Ordering};

/// How hard to try before answering "not proven".
#[derive(Debug, Clone, Copy)]
pub struct Limits<'a> {
    /// Situations to look at in any one part of the story.
    pub states_per_search: usize,
    /// Situations to look at altogether.
    pub states_in_total: usize,
    /// Set this from another thread to stop early.
    pub cancel: Option<&'a AtomicBool>,
}

impl Default for Limits<'_> {
    fn default() -> Self {
        Self {
            states_per_search: 500_000,
            states_in_total: 2_000_000,
            cancel: None,
        }
    }
}

impl Limits<'_> {
    fn cancelled(&self) -> bool {
        self.cancel.is_some_and(|c| c.load(Ordering::Relaxed))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Finding {
    pub place: Place,
    pub kind: FindingKind,
    /// The moves that lead from a new game to the problem, with as few
    /// decisions as possible. Empty for something unreachable, which no moves
    /// can show.
    pub path: Vec<Action>,
    /// Play can get to links that are not decided yet, and deciding them could
    /// put this right.
    pub unfinished: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum FindingKind {
    /// The last move of the path puts every ending out of reach. At the start
    /// scene, with no moves, no ending can ever be reached.
    SoftLock,
    /// A line is spoken by someone who cannot be there to say it.
    GhostSpeaker(SpeakerProblem),
    /// No route gets to this scene, line, option, branch, trigger, chance or
    /// visit, or completes this quest. The contents of an unreachable scene are not
    /// listed.
    Unreachable,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Report {
    pub findings: Vec<Finding>,
    /// What became of each of the author's rules, in their order.
    pub rules: Vec<RuleResult>,
    pub not_proven: NotProven,
}

/// What the limits left open.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct NotProven {
    /// There may be soft-locks other than the ones found.
    pub soft_locks: bool,
    /// Things no route has got to yet.
    pub unreachable: Vec<Place>,
    /// Lines whose speaker has not been a problem yet.
    pub speakers: Vec<Place>,
    pub rules: Vec<RuleId>,
}

impl NotProven {
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

/// Runs every deep check. `story` must be compiled from `project`.
///
/// Without a start scene there is nothing to play, so nothing is found and
/// nothing is proven.
pub fn check(project: &Project, story: &Story, limits: Limits) -> Report {
    let Some(start) = story.start else {
        let rules = rules::not_proven(story);
        let mut not_proven = NotProven {
            soft_locks: true,
            ..Default::default()
        };
        not_proven.add_rules(&rules);
        return Report {
            findings: Vec::new(),
            rules,
            not_proven,
        };
    };
    let structure = Structure::new(story, start);
    let items = Items::new(story);
    let mut checker = Checker {
        project,
        story,
        start,
        limits,
        budget: limits.states_in_total,
        met: Met::new(story, &items),
        covered: BitSet::new(structure.groups.len()),
        structure,
        items: &items,
        soft_locks: IndexMap::new(),
        ghosts: IndexMap::new(),
        soft_locks_open: false,
    };
    checker.search();
    checker.report()
}

struct Checker<'a> {
    project: &'a Project,
    story: &'a Story,
    start: usize,
    structure: Structure,
    items: &'a Items,
    limits: Limits<'a>,
    /// Situations left to look at.
    budget: usize,
    met: Met,
    /// Enterable groups of scenes that a complete search has covered.
    covered: BitSet,
    soft_locks: IndexMap<(Option<DoomedBy>, Prospects), Vec<Action>>,
    ghosts: IndexMap<(usize, usize, SpeakerProblem), Vec<Action>>,
    soft_locks_open: bool,
}

impl Checker<'_> {
    fn search(&mut self) {
        let groups = &self.structure.groups;
        let enterable: Vec<usize> = (0..groups.len()).filter(|&g| groups[g].enterable).collect();

        // Everything that has a say in whether the story can be finished.
        let ending: Vec<usize> = enterable
            .iter()
            .copied()
            .filter(|&g| groups[g].ends)
            .collect();
        let core = self.structure.slice(self.story, ending.iter().copied());
        let (core_complete, dooms) = self.run(&core, Goal::Finish);
        self.soft_locks_open |= !core_complete;
        let never_finishes = dooms.iter().any(|doom| doom.at.is_none());
        self.add_soft_locks(dooms);

        // The other groups cannot change whether the story can be finished,
        // except by never letting the player out again.
        let mut rest: Vec<(usize, Slice)> = enterable
            .into_iter()
            .filter(|&group| !self.covered.contains(group))
            .map(|group| (group, self.structure.slice(self.story, [group])))
            .collect();
        rest.sort_by_key(|(_, slice)| slice.size);
        let mut traps = Vec::new();
        // The groups that a trap is in, or is visited from.
        let mut trapping = BTreeSet::new();
        for (group, slice) in rest {
            // Searching the same part again would stop at the same limit.
            if self.covered.contains(group) || (!core_complete && slice.groups == core.groups) {
                continue;
            }
            let (complete, dooms) = self.run(&slice, Goal::GetOut);
            self.soft_locks_open |= !complete;
            for doom in &dooms {
                if let Some(DoomedBy::Option { scene, .. } | DoomedBy::Enter(scene)) = doom.at {
                    let entrances =
                        &self.structure.groups[self.structure.group_of[scene]].entrances;
                    trapping.extend(entrances.iter().filter(|&&g| slice.groups.contains(g)));
                }
            }
            traps.extend(dooms);
        }
        if never_finishes {
            self.soft_locks_open = false;
            return;
        }

        if !core_complete {
            self.add_soft_locks(traps);
            return;
        }
        // A trap only counts if the story could still be finished before it, so
        // look again at both together.
        trapping.retain(|&group| !core.groups.contains(group));
        for group in trapping {
            let groups = ending.iter().copied().chain([group]);
            let both = self.structure.slice(self.story, groups);
            let (complete, dooms) = self.run(&both, Goal::Finish);
            self.add_soft_locks(dooms);
            self.soft_locks_open |= !complete;
        }
    }

    /// Searches a slice. Returns whether that was complete, and the moves that
    /// put the goal out of reach.
    fn run(&mut self, slice: &Slice, goal: Goal) -> (bool, Vec<Doom>) {
        let search = Search::run(
            self.story,
            self.items,
            slice,
            &self.limits,
            &mut self.budget,
            &mut self.met,
            &[],
        );
        if search.complete {
            for group in 0..self.structure.groups.len() {
                if slice.groups.contains(group) && self.structure.groups[group].enterable {
                    self.covered.insert(group);
                }
            }
        }
        for ghost in search.ghosts() {
            let key = (ghost.scene, ghost.block, ghost.problem);
            keep_shorter(&mut self.ghosts, key, ghost.path);
        }
        (search.complete, search.dooms(goal))
    }

    /// Whether every way into a group was searched in full.
    fn is_settled(&self, group: usize) -> bool {
        let entrances = &self.structure.groups[group].entrances;
        entrances.iter().all(|&g| self.covered.contains(g))
    }

    fn add_soft_locks(&mut self, dooms: Vec<Doom>) {
        for doom in dooms {
            keep_shorter(&mut self.soft_locks, (doom.at, doom.prospects), doom.path);
        }
    }

    fn report(mut self) -> Report {
        let mut findings = Vec::new();
        // A search that was cut short may not have got to them yet.
        let everywhere = (0..self.structure.groups.len()).all(|g| self.is_settled(g));
        let undecided = self.met.undecided || (!everywhere && has_undecided(self.story));

        let rules = rules::check(
            self.story,
            &self.structure,
            self.items,
            &self.limits,
            &mut self.met,
            undecided,
        );

        // One move can be a mistake in some situations and only unfinished in
        // others. The mistake is what matters.
        let mut soft_locks: [IndexMap<Option<DoomedBy>, Vec<Action>>; 2] = Default::default();
        for ((at, prospects), path) in &self.soft_locks {
            let unfinished = prospects.undecided || (prospects.roaming && undecided);
            keep_shorter(&mut soft_locks[usize::from(unfinished)], *at, path.clone());
        }
        let [mistakes, unfinished] = &soft_locks;
        let unfinished = unfinished
            .iter()
            .filter(|(at, _)| !mistakes.contains_key(*at));
        let soft_locks =
            (mistakes.iter().map(|lock| (lock, false))).chain(unfinished.map(|lock| (lock, true)));
        for ((at, path), unfinished) in soft_locks {
            let place = match *at {
                None => self.scene(self.start),
                Some(DoomedBy::Enter(scene)) => self.scene(scene),
                Some(DoomedBy::Option {
                    scene,
                    block,
                    option,
                }) => self.part(scene, block, option),
            };
            findings.push(Finding {
                place,
                kind: FindingKind::SoftLock,
                path: path.clone(),
                unfinished,
            });
        }
        for (&(scene, block, problem), path) in &self.ghosts {
            findings.push(Finding {
                place: self.block(scene, block),
                kind: FindingKind::GhostSpeaker(problem),
                path: path.clone(),
                unfinished: false,
            });
        }

        let mut not_proven = NotProven {
            soft_locks: self.soft_locks_open,
            ..Default::default()
        };
        not_proven.add_rules(&rules);
        let mut unmet = |place: Place, settled: bool| {
            if settled {
                findings.push(Finding {
                    place,
                    kind: FindingKind::Unreachable,
                    path: Vec::new(),
                    unfinished: undecided,
                });
            } else {
                not_proven.unreachable.push(place);
            }
        };
        for (scene, compiled) in self.story.scenes.iter().enumerate() {
            let settled = self.is_settled(self.structure.group_of[scene]);
            if !self.met.items.contains(scene) {
                unmet(self.scene(scene), settled);
                continue;
            }
            for (block, step) in compiled.steps.iter().enumerate() {
                let parts = match step {
                    Step::Choice(choices) => choices.len(),
                    Step::Check { branches, .. } => branches.len(),
                    // Where there is a chance, each of its outcomes can happen.
                    Step::Line { .. }
                    | Step::Trigger { .. }
                    | Step::Chance { .. }
                    | Step::Visit { .. } => {
                        if !self.met.items.contains(self.items.block(scene, block)) {
                            unmet(self.block(scene, block), settled);
                        }
                        0
                    }
                };
                for part in 0..parts {
                    if !self.met.items.contains(self.items.part(scene, block, part)) {
                        unmet(self.part(scene, block, part), settled);
                    }
                }
            }
        }
        for (index, quest) in self.project.world.quests.iter().enumerate() {
            if !self.met.quests_completed.contains(index) {
                let settled = self.completers(index).all(|group| self.is_settled(group));
                unmet(Place::Quest(quest.id.clone()), settled);
            }
        }

        for (scene, compiled) in self.story.scenes.iter().enumerate() {
            if self.is_settled(self.structure.group_of[scene]) {
                continue;
            }
            for (block, step) in compiled.steps.iter().enumerate() {
                let has_speaker = matches!(
                    step,
                    Step::Line {
                        speaker: Some(_),
                        ..
                    }
                );
                let found = self
                    .ghosts
                    .keys()
                    .any(|&(s, b, _)| (s, b) == (scene, block));
                if has_speaker && !found {
                    not_proven.speakers.push(self.block(scene, block));
                }
            }
        }
        Report {
            findings,
            rules,
            not_proven,
        }
    }

    /// The groups of scenes with an effect that completes a quest.
    fn completers(&self, quest: usize) -> impl Iterator<Item = usize> {
        let status = self.story.quests[quest].status;
        let completes = move |changes: &Vec<Change>| {
            let completed = quest_status_value(QuestStatus::Completed);
            changes.iter().any(
                |c| matches!(*c, Change::Set(var, value) if (var, value) == (status, completed)),
            )
        };
        self.story
            .scenes
            .iter()
            .enumerate()
            .filter(move |(_, scene)| {
                scene.steps.iter().any(|step| match step {
                    Step::Trigger { changes, .. } => completes(changes),
                    Step::Choice(choices)
                    | Step::Chance {
                        outcomes: choices, ..
                    } => choices.iter().any(|c| completes(&c.changes)),
                    _ => false,
                })
            })
            .map(|(scene, _)| self.structure.group_of[scene])
    }

    fn scene(&self, scene: usize) -> Place {
        Place::Scene(self.story.scene_id(scene).clone())
    }

    fn source(&self, scene: usize, block: usize) -> &Block {
        &self.project.scenes[self.story.scene_id(scene)].blocks[block]
    }

    fn block(&self, scene: usize, block: usize) -> Place {
        let id = self.source(scene, block).id();
        Place::Block(self.story.scene_id(scene).clone(), id.clone())
    }

    /// An option, branch or outcome.
    fn part(&self, scene: usize, block: usize, part: usize) -> Place {
        let scene_id = self.story.scene_id(scene).clone();
        match self.source(scene, block) {
            Block::Choice { id, options, .. } => {
                Place::Option(scene_id, id.clone(), options[part].id.clone())
            }
            Block::Check { id, branches, .. } => {
                Place::Branch(scene_id, id.clone(), branches[part].id.clone())
            }
            Block::Chance { id, outcomes, .. } => {
                Place::Outcome(scene_id, id.clone(), outcomes[part].id.clone())
            }
            _ => unreachable!("nothing else has parts"),
        }
    }
}

/// Whether any link or choice in the story is still to be written, leaving out
/// those that play can never get to. The instant checks say where they are.
fn has_undecided(story: &Story) -> bool {
    let is = |to: &Go| matches!(to, Go::Undecided);
    let goes_on = |to: &Go| matches!(to, Go::Continue);
    story.scenes.iter().any(|scene| {
        let mut reaches_end = true;
        let in_steps = scene.steps.iter().any(|step| match step {
            Step::Choice(choices) => {
                reaches_end &= choices.iter().any(|c| goes_on(&c.to));
                choices.is_empty() || choices.iter().any(|c| is(&c.to))
            }
            Step::Check {
                branches,
                otherwise,
            } => {
                let whens = branches.iter().map(|(when, _)| when.clone()).collect();
                let needed = possible(&Cond::Not(Box::new(Cond::Any(whens))), story);
                reaches_end &=
                    needed && goes_on(otherwise) || branches.iter().any(|(_, to)| goes_on(to));
                needed && is(otherwise) || branches.iter().any(|(_, to)| is(to))
            }
            Step::Chance { when, outcomes } => {
                reaches_end &=
                    can_be_skipped(when, story) || outcomes.iter().any(|o| goes_on(&o.to));
                outcomes.is_empty() || outcomes.iter().any(|o| is(&o.to))
            }
            Step::Visit { when, to } => {
                reaches_end &= can_be_skipped(when, story) || returns(to, story);
                is(to)
            }
            Step::Line { .. } | Step::Trigger { .. } => false,
        });
        in_steps || reaches_end && is(&scene.next)
    })
}

fn keep_shorter<K: std::hash::Hash + Eq>(
    paths: &mut IndexMap<K, Vec<Action>>,
    key: K,
    path: Vec<Action>,
) {
    let decisions = |path: &[Action]| path.iter().filter(|a| **a != Action::Continue).count();
    paths
        .entry(key)
        .and_modify(|old| {
            if decisions(&path) < decisions(old) {
                old.clone_from(&path);
            }
        })
        .or_insert(path);
}
