//! Checking the author's own rules about the story.
//!
//! A rule is settled by a search of the scenes that lead to where it looks and
//! everything that can change what it asks about. Rules that need the same part
//! of the story are searched for together.

use super::search::{Items, Met, Search, Sighting, Watch};
use super::slice::{Extra, Slice, Structure, counted};
use super::{Limits, NotProven};
use crate::checks::visit_tests;
use crate::id::RuleId;
use crate::model::*;
use crate::play::Action;
use crate::story::*;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RuleResult {
    pub rule: RuleId,
    pub verdict: Verdict,
    /// The moves that lead from a new game to what was found: how a rule is
    /// broken, or how something that must be possible can come about.
    pub path: Option<Vec<Action>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    Holds,
    Broken {
        /// Play can get to links that are not decided yet, and deciding them
        /// could put this right.
        unfinished: bool,
    },
    /// Play never gets to where the rule looks, so there is nothing to break.
    NeverThere,
    /// There were too many routes to try.
    NotProven,
}

/// Checks every rule that says what it means. One that refers to something
/// missing has an instant alert instead, and no result. `undecided` is whether
/// play can get to a link that is still to be decided.
pub(super) fn check(
    story: &Story,
    structure: &Structure,
    items: &Items,
    limits: &Limits,
    met: &mut Met,
    undecided: bool,
) -> Vec<RuleResult> {
    let asked: Vec<Asked> = (story.rules.iter().flatten())
        .map(|rule| Asked::new(story, structure, rule))
        .collect();
    // Rules about the same part of the story share a search.
    let mut shared: Vec<(Slice, Vec<usize>)> = Vec::new();
    for (index, one) in asked.iter().enumerate() {
        let slice = one.slice(story, structure);
        match shared.iter_mut().find(|(s, _)| s.groups == slice.groups) {
            Some((_, members)) => members.push(index),
            None => shared.push((slice, vec![index])),
        }
    }
    // What is quick to settle should not wait for what may never be.
    shared.sort_by_key(|(slice, _)| slice.size);

    // A budget of their own, so that a large story still has its rules tried.
    let mut budget = limits.states_in_total / 2;
    let mut verdicts = vec![(Verdict::NotProven, None); asked.len()];
    let mut search = |members: &[usize]| {
        let groups = members.iter().flat_map(|&i| &asked[i].groups).copied();
        let extras: Vec<&Extra> = members.iter().map(|&i| &asked[i].extra).collect();
        let slice = structure.slice_for(story, groups, &extras);
        let watches: Vec<Watch> = members.iter().map(|&i| asked[i].watch()).collect();
        let search = Search::run(story, items, &slice, limits, &mut budget, met, &watches);
        for (&index, sighting) in members.iter().zip(search.sightings()) {
            let verdict = asked[index].verdict(&sighting, search.complete, undecided);
            verdicts[index] = (verdict, sighting.path);
        }
        // Each has to remember what the others ask about, so one may still be
        // settled by itself.
        let open = |&index: &usize| verdicts[index].0 == Verdict::NotProven;
        members.iter().copied().filter(open).collect::<Vec<_>>()
    };
    let mut open = Vec::new();
    for (_, members) in &shared {
        let left = search(members);
        if members.len() > 1 {
            open.extend(left);
        }
    }
    for index in open {
        search(&[index]);
    }
    (asked.iter().zip(verdicts))
        .map(|(asked, (verdict, path))| RuleResult {
            rule: asked.rule.id.clone(),
            verdict,
            path,
        })
        .collect()
}

/// A rule, and the part of the story where it can be settled.
struct Asked<'a> {
    rule: &'a CompiledRule,
    /// What settles the rule once it is seen.
    when: Cond,
    groups: Vec<usize>,
    extra: Extra,
}

impl<'a> Asked<'a> {
    fn new(story: &Story, structure: &Structure, rule: &'a CompiledRule) -> Self {
        let when = match rule.must {
            Must::Never | Must::Possible => rule.when.clone(),
            // It is broken where this does not hold.
            Must::Always => Cond::Not(Box::new(rule.when.clone())),
        };
        let mut vars = Vec::new();
        visit_tests(&when, &mut |var, _, _| vars.push(var));
        let scenes: Option<Vec<usize>> = match rule.at {
            Where::Anytime => None,
            Where::Scene(scene) => Some(vec![scene]),
            Where::Ending(ending) => Some(
                (0..story.scenes.len())
                    .filter(|&s| ending.is_none_or(|ending| ending == s))
                    .filter(|&s| matches!(story.scenes[s].next, Go::Ending))
                    .collect(),
            ),
        };
        let groups = (scenes.iter().flatten())
            .flat_map(|&s| &structure.groups[structure.group_of[s]].entrances)
            .copied()
            .collect();
        let counted = counted(&when);
        Self {
            rule,
            when,
            groups,
            extra: Extra {
                vars,
                counted,
                scenes,
            },
        }
    }

    fn slice(&self, story: &Story, structure: &Structure) -> Slice {
        structure.slice_for(story, self.groups.iter().copied(), &[&self.extra])
    }

    fn watch(&self) -> Watch {
        Watch {
            at: self.rule.at,
            when: self.when.clone(),
        }
    }

    fn verdict(&self, sighting: &Sighting, is_complete: bool, undecided: bool) -> Verdict {
        let is_found = sighting.path.is_some();
        match self.rule.must {
            Must::Possible if is_found => Verdict::Holds,
            Must::Never | Must::Always if is_found => Verdict::Broken { unfinished: false },
            _ if !is_complete => Verdict::NotProven,
            Must::Possible => Verdict::Broken {
                unfinished: undecided,
            },
            _ if !sighting.was_there => Verdict::NeverThere,
            _ => Verdict::Holds,
        }
    }
}

/// What to say when nothing can be played.
pub(super) fn not_proven(story: &Story) -> Vec<RuleResult> {
    (story.rules.iter().flatten())
        .map(|rule| RuleResult {
            rule: rule.id.clone(),
            verdict: Verdict::NotProven,
            path: None,
        })
        .collect()
}

impl NotProven {
    pub(super) fn add_rules(&mut self, results: &[RuleResult]) {
        let open = results.iter().filter(|r| r.verdict == Verdict::NotProven);
        self.rules = open.map(|r| r.rule.clone()).collect();
    }
}
