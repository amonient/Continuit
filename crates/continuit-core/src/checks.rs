//! Checks that need no playthrough, quick enough to run on every edit.
//!
//! Each looks at one thing at a time: a link, a flag, a condition. Whether a
//! problem can really be met in play is a question for the deep checks.

use crate::model::*;
use crate::simulator::texts;
use crate::story::*;
use crate::text::{self, Shown};
use std::collections::{BTreeMap, BTreeSet, HashSet};

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Alert {
    pub place: Place,
    pub kind: AlertKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum AlertKind {
    /// Refers to an ID that is not in the project.
    Missing(String),
    /// The start value is outside the limits, or the limits are crossed.
    Limits,
    /// Uses days, but the project has no day counter.
    NoDayCounter,
    /// A link or visit that has not been decided, or a choice without options,
    /// or a chance without outcomes.
    Unfinished,
    /// Checked, but nothing in the story can change it from its start value.
    NeverSet,
    /// Changed, but nothing checks it.
    NeverChecked,
    /// Neither changed nor checked.
    Unused,
    /// A condition that can never hold, whatever happens in the story.
    Contradiction,
    /// An `until` that can never hold.
    NeverExpires,
    /// A text has something in braces that a story cannot show.
    UnknownValue(String),
}

/// Runs every instant check. `story` must be compiled from `project`.
pub fn check(project: &Project, story: &Story) -> Vec<Alert> {
    let mut checker = Checker {
        project,
        story,
        alerts: Vec::new(),
        seen: HashSet::new(),
    };
    for fault in story.faults() {
        let kind = match &fault.kind {
            FaultKind::Missing(id) => AlertKind::Missing(id.clone()),
            FaultKind::Limits => AlertKind::Limits,
            FaultKind::NoDayCounter => AlertKind::NoDayCounter,
            FaultKind::UnknownValue(name) => AlertKind::UnknownValue(name.clone()),
        };
        checker.alert(fault.place.clone(), kind);
    }
    checker.use_of_variables();
    checker.use_of_answers();
    checker.links();
    checker.conditions();
    checker.alerts
}

struct Checker<'a> {
    project: &'a Project,
    story: &'a Story,
    alerts: Vec<Alert>,
    seen: HashSet<Alert>,
}

impl Checker<'_> {
    /// The same mistake twice in one block is still one alert.
    fn alert(&mut self, place: Place, kind: AlertKind) {
        let alert = Alert { place, kind };
        if self.seen.insert(alert.clone()) {
            self.alerts.push(alert);
        }
    }

    fn use_of_variables(&mut self) {
        let story = self.story;
        let mut checked = vec![false; story.variables.len()];
        let mut set = vec![false; story.variables.len()];
        let mut moves = vec![false; story.variables.len()];

        visit_conditions(story, &mut |condition| {
            visit_tests(condition, &mut |var, _, _| checked[var] = true);
        });
        // Walking into a scene needs its area to be unlocked.
        for open in story.scenes.iter().filter_map(|s| s.open.as_ref()) {
            if let Some(var) = open.area_unlocked {
                checked[var] = true;
            }
        }
        for change in changes(story) {
            let (Change::Set(var, _) | Change::Add(var, _)) = *change;
            let Variable {
                min, start, max, ..
            } = story.variables[var];
            set[var] = true;
            // Taking an item the player never gets does not count as a change.
            moves[var] |= match *change {
                Change::Set(_, value) => value != start,
                Change::Add(_, by) => (by > 0 && start < max) || (by < 0 && start > min),
            };
        }

        for (var, variable) in story.variables.iter().enumerate() {
            // Whether something left alone is worth mentioning at all.
            let (place, tracked) = match &variable.subject {
                Subject::Flag(id) => (Place::Flag(id.clone()), true),
                Subject::Item(id) => (Place::Item(id.clone()), true),
                Subject::Stat(id) => (Place::Stat(id.clone()), true),
                Subject::Faction(id) => (Place::Faction(id.clone()), true),
                Subject::QuestStatus(id) => (Place::Quest(id.clone()), false),
                Subject::Day => (Place::Settings, false),
                // Checking that an open area is open does no harm.
                Subject::AreaUnlocked(id) if variable.start == 0 => {
                    (Place::Area(id.clone()), false)
                }
                _ => continue,
            };
            if checked[var] && !moves[var] {
                self.alert(place, AlertKind::NeverSet);
            } else if tracked && !checked[var] && !story.shown.contains(&var) {
                let kind = if set[var] {
                    AlertKind::NeverChecked
                } else {
                    AlertKind::Unused
                };
                self.alert(place, kind);
            }
        }
    }

    /// The story never decides anything by these, so they are no variables.
    fn use_of_answers(&mut self) {
        let project = self.project;
        let mut kept = HashSet::new();
        let mut shown = HashSet::new();
        let mut look = |text: &String| {
            shown.extend(text::shown(text).into_iter().filter_map(|s| match s {
                Shown::Answer(id) => Some(id),
                _ => None,
            }));
        };
        for block in project.scenes.values().flat_map(|scene| &scene.blocks) {
            texts(block).into_iter().for_each(&mut look);
            if let Block::Choice {
                typed: true,
                keep: Some(id),
                ..
            } = block
            {
                kept.insert(id);
            }
        }
        for wording in &project.world.wordings {
            let cases = wording.cases.iter().map(|case| &case.text);
            cases.chain([&wording.text]).for_each(&mut look);
        }
        for Answer { id, .. } in &project.world.answers {
            let kind = match (kept.contains(id), shown.contains(id)) {
                (true, true) => continue,
                (false, true) => AlertKind::NeverSet,
                (true, false) => AlertKind::NeverChecked,
                (false, false) => AlertKind::Unused,
            };
            self.alert(Place::Answer(id.clone()), kind);
        }
    }

    fn links(&mut self) {
        if self.project.settings.start.is_none() {
            self.alert(Place::Settings, AlertKind::Unfinished);
        }
        let story = self.story;
        for ((id, scene), compiled) in self.project.scenes.iter().zip(&story.scenes) {
            let mut reaches_end = true;
            for (block, step) in scene.blocks.iter().zip(&compiled.steps) {
                match (block, step) {
                    (
                        Block::Choice {
                            id: block,
                            typed,
                            options,
                            ..
                        },
                        _,
                    ) => {
                        if options.is_empty() {
                            let place = Place::Block(id.clone(), block.clone());
                            self.alert(place, AlertKind::Unfinished);
                        }
                        let is_unfinished = |o: &&ChoiceOption| {
                            let has_answer = o.any_other || !o.text.trim().is_empty();
                            o.to == Destination::Unset || *typed && !has_answer
                        };
                        for option in options.iter().filter(is_unfinished) {
                            let place = Place::Option(id.clone(), block.clone(), option.id.clone());
                            self.alert(place, AlertKind::Unfinished);
                        }
                        reaches_end &= options.iter().any(|o| o.to == Destination::Continue);
                    }
                    (
                        Block::Check {
                            id: block,
                            branches,
                            otherwise,
                        },
                        Step::Check {
                            branches: compiled, ..
                        },
                    ) => {
                        for branch in branches.iter().filter(|b| b.to == Destination::Unset) {
                            let place = Place::Branch(id.clone(), block.clone(), branch.id.clone());
                            self.alert(place, AlertKind::Unfinished);
                        }
                        // `otherwise` can be left out when the branches cover
                        // every case.
                        let whens = compiled.iter().map(|(when, _)| when.clone()).collect();
                        let needed = possible(&Cond::Not(Box::new(Cond::Any(whens))), story);
                        if needed && *otherwise == Destination::Unset {
                            let place = Place::Block(id.clone(), block.clone());
                            self.alert(place, AlertKind::Unfinished);
                        }
                        reaches_end &= needed && *otherwise == Destination::Continue
                            || branches.iter().any(|b| b.to == Destination::Continue);
                    }
                    (
                        Block::Chance {
                            id: block,
                            outcomes,
                            ..
                        },
                        Step::Chance { when, .. },
                    ) => {
                        if outcomes.is_empty() {
                            let place = Place::Block(id.clone(), block.clone());
                            self.alert(place, AlertKind::Unfinished);
                        }
                        for outcome in outcomes.iter().filter(|o| o.to == Destination::Unset) {
                            let place =
                                Place::Outcome(id.clone(), block.clone(), outcome.id.clone());
                            self.alert(place, AlertKind::Unfinished);
                        }
                        reaches_end &= can_be_skipped(when, story)
                            || outcomes.iter().any(|o| o.to == Destination::Continue);
                    }
                    (Block::Visit { id: block, .. }, Step::Visit { when, to }) => {
                        if matches!(to, Go::Undecided) {
                            let place = Place::Block(id.clone(), block.clone());
                            self.alert(place, AlertKind::Unfinished);
                        }
                        reaches_end &= can_be_skipped(when, story) || returns(to, story);
                    }
                    _ => {}
                }
            }
            if reaches_end && scene.next == Next::Unset {
                self.alert(Place::Scene(id.clone()), AlertKind::Unfinished);
            }
        }
    }

    fn conditions(&mut self) {
        let (project, story) = (self.project, self.story);
        let mut check = |place: Place, condition: Option<&Cond>, kind: AlertKind| {
            if condition.is_some_and(|c| !possible(c, story)) {
                self.alert(place, kind);
            }
        };
        for (quest, compiled) in project.world.quests.iter().zip(&story.quests) {
            let place = Place::Quest(quest.id.clone());
            check(place, compiled.when.as_ref(), AlertKind::Contradiction);
        }
        for expiry in &story.expiries {
            let place = match &story.variables[expiry.expired].subject {
                Subject::QuestExpired(id) => Place::Quest(id.clone()),
                Subject::SceneExpired(id) => Place::Scene(id.clone()),
                other => unreachable!("{other:?} does not expire"),
            };
            check(place, Some(&expiry.until), AlertKind::NeverExpires);
        }
        for ((id, scene), compiled) in project.scenes.iter().zip(&story.scenes) {
            let when = compiled.open.as_ref().and_then(|open| open.when.as_ref());
            check(Place::Scene(id.clone()), when, AlertKind::Contradiction);
            for (block, step) in scene.blocks.iter().zip(&compiled.steps) {
                match (block, step) {
                    (Block::Dialogue { id: block, .. }, Step::Line { when, .. })
                    | (Block::Trigger { id: block, .. }, Step::Trigger { when, .. })
                    | (Block::Chance { id: block, .. }, Step::Chance { when, .. })
                    | (Block::Visit { id: block, .. }, Step::Visit { when, .. }) => {
                        let place = Place::Block(id.clone(), block.clone());
                        check(place, when.as_ref(), AlertKind::Contradiction);
                    }
                    (
                        Block::Choice {
                            id: block, options, ..
                        },
                        Step::Choice(choices),
                    ) => {
                        for (option, choice) in options.iter().zip(choices) {
                            let place = Place::Option(id.clone(), block.clone(), option.id.clone());
                            check(place, choice.when.as_ref(), AlertKind::Contradiction);
                        }
                    }
                    (
                        Block::Check {
                            id: block,
                            branches,
                            ..
                        },
                        Step::Check {
                            branches: compiled, ..
                        },
                    ) => {
                        for (branch, (when, _)) in branches.iter().zip(compiled) {
                            let place = Place::Branch(id.clone(), block.clone(), branch.id.clone());
                            check(place, Some(when), AlertKind::Contradiction);
                        }
                    }
                    _ => unreachable!("blocks compile to steps of the same type"),
                }
            }
        }
        for (wording, whens) in project.world.wordings.iter().zip(&story.wordings) {
            for (case, when) in wording.cases.iter().zip(whens) {
                let place = Place::Case(wording.id.clone(), case.id.clone());
                check(place, Some(when), AlertKind::Contradiction);
            }
        }
        for rule in story.rules.iter().flatten() {
            // Such a rule would hold, or not, whatever the story does.
            if rule.must != Must::Always {
                let place = Place::Rule(rule.id.clone());
                check(place, Some(&rule.when), AlertKind::Contradiction);
            }
        }
    }
}

fn visit_conditions(story: &Story, visit: &mut impl FnMut(&Cond)) {
    for rule in story.rules.iter().flatten() {
        visit(&rule.when);
    }
    story.wordings.iter().flatten().for_each(&mut *visit);
    for quest in &story.quests {
        quest.when.iter().for_each(&mut *visit);
    }
    for expiry in &story.expiries {
        visit(&expiry.until);
    }
    for scene in &story.scenes {
        if let Some(open) = &scene.open {
            open.when.iter().for_each(&mut *visit);
        }
        for step in &scene.steps {
            match step {
                Step::Line { when, .. }
                | Step::Trigger { when, .. }
                | Step::Chance { when, .. }
                | Step::Visit { when, .. } => {
                    when.iter().for_each(&mut *visit);
                }
                Step::Choice(choices) => {
                    let whens = choices.iter().filter_map(|c| c.when.as_ref());
                    whens.for_each(&mut *visit);
                }
                Step::Check { branches, .. } => {
                    branches.iter().for_each(|(when, _)| visit(when));
                }
            }
        }
    }
}

pub(crate) fn visit_tests(condition: &Cond, visit: &mut impl FnMut(Var, Compare, i32)) {
    match condition {
        Cond::Never => {}
        Cond::Test(var, compare, value) => visit(*var, *compare, *value),
        Cond::All(of) | Cond::Any(of) | Cond::AtLeast(_, of) => {
            of.iter().for_each(|c| visit_tests(c, visit));
        }
        Cond::Not(of) => visit_tests(of, visit),
    }
}

fn changes(story: &Story) -> impl Iterator<Item = &Change> {
    let steps = story.scenes.iter().flat_map(|scene| &scene.steps);
    steps.flat_map(|step| -> Vec<&Change> {
        match step {
            Step::Trigger { changes, .. } => changes.iter().collect(),
            Step::Choice(choices)
            | Step::Chance {
                outcomes: choices, ..
            } => choices.iter().flat_map(|c| &c.changes).collect(),
            Step::Line { .. } | Step::Check { .. } | Step::Visit { .. } => Vec::new(),
        }
    })
}

/// Whether play can pass over something with this condition.
pub(crate) fn can_be_skipped(when: &Option<Cond>, story: &Story) -> bool {
    when.as_ref()
        .is_some_and(|when| possible(&Cond::Not(Box::new(when.clone())), story))
}

/// Whether play can come back from a visit. Yes for one that is not decided,
/// since that is still possible.
pub(crate) fn returns(to: &Go, story: &Story) -> bool {
    match to {
        Go::Scene(scene) => story.scenes[*scene].can_return,
        Go::Undecided => true,
        _ => false,
    }
}

/// How many partial answers to try before giving up on a condition.
const EFFORT: usize = 10_000;

/// Whether some combination of values within the limits makes a condition hold.
///
/// Says yes when it cannot tell: when the condition mentions something missing,
/// which has its own alert, or is too tangled to settle quickly.
pub(crate) fn possible(condition: &Cond, story: &Story) -> bool {
    // A comparison only changes its answer next to the number it mentions, so
    // these few values stand in for the whole range.
    let mut candidates: BTreeMap<Var, BTreeSet<i32>> = BTreeMap::new();
    visit_tests(condition, &mut |var, _, value| {
        let Variable { min, max, .. } = story.variables[var];
        let near = [value.saturating_sub(1), value, value.saturating_add(1)];
        let values = candidates.entry(var).or_default();
        values.extend(near.into_iter().filter(|v| (min..=max).contains(v)));
        values.extend([min, max]);
    });
    let candidates: Vec<_> = candidates.into_iter().collect();
    let mut effort = EFFORT;
    satisfy(condition, &candidates, &mut BTreeMap::new(), &mut effort)
}

fn satisfy(
    condition: &Cond,
    candidates: &[(Var, BTreeSet<i32>)],
    chosen: &mut BTreeMap<Var, i32>,
    effort: &mut usize,
) -> bool {
    if *effort == 0 {
        return true;
    }
    *effort -= 1;
    if let Some(answer) = evaluate(condition, chosen) {
        return answer;
    }
    let Some(((var, values), rest)) = candidates.split_first() else {
        // Only something missing can leave the answer open.
        return true;
    };
    let found = values.iter().any(|&value| {
        chosen.insert(*var, value);
        satisfy(condition, rest, chosen, effort)
    });
    chosen.remove(var);
    found
}

/// The answer with only some values chosen, or `None` if it depends on the rest.
fn evaluate(condition: &Cond, chosen: &BTreeMap<Var, i32>) -> Option<bool> {
    let at_least = |count: usize, of: &[Cond]| {
        let (mut yes, mut open) = (0, 0);
        for condition in of {
            match evaluate(condition, chosen) {
                Some(true) => yes += 1,
                Some(false) => {}
                None => open += 1,
            }
        }
        if yes >= count {
            Some(true)
        } else if yes + open < count {
            Some(false)
        } else {
            None
        }
    };
    match condition {
        Cond::Never => None,
        Cond::Test(var, compare, value) => chosen.get(var).map(|v| compare.holds(*v, *value)),
        Cond::All(of) => at_least(of.len(), of),
        Cond::Any(of) => at_least(1, of),
        Cond::AtLeast(count, of) => at_least(*count as usize, of),
        Cond::Not(of) => evaluate(of, chosen).map(|answer| !answer),
    }
}
