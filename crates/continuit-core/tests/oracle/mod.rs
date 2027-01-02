//! Finds what the deep checks should find, by the simplest means possible:
//! playing every route through the whole story, with no shortcuts.

#![allow(dead_code)]

use continuit_core::deep::{self, FindingKind, Limits, NotProven};
use continuit_core::id::{QuestId, SceneId};
use continuit_core::model::*;
use continuit_core::play::{Action, Moment, SpeakerProblem, State, Stuck};
use continuit_core::story::{Story, Subject, npc_status_value, quest_status_value};
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// Stories with more situations than this are too slow to play in full.
const MOST_STATES: usize = 5_000;

/// Results in the wording of `samples/faults`, with the fewest decisions it
/// takes to show each one. Unreachable things have none.
pub type Results = BTreeMap<String, Option<usize>>;

/// Returns `None` for a story that is too big.
pub fn deep_findings(project: &Project) -> Option<Results> {
    let story = Story::new(project);
    let all = play_everything(project, &story)?;
    let mut found = Results::new();
    soft_locks(project, &story, &all, &mut found);
    ghosts(project, &story, &all, &mut found);
    unreachable(project, &story, &all, &mut found);
    Some(found)
}

fn problem_name(problem: SpeakerProblem) -> &'static str {
    match problem {
        SpeakerProblem::Dead => "dead",
        SpeakerProblem::Missing => "missing",
        SpeakerProblem::Elsewhere => "elsewhere",
    }
}

/// Marks what may only be wrong because a link is not decided yet.
fn unfinished(unfinished: bool) -> &'static str {
    if unfinished { " unfinished" } else { "" }
}

/// Runs the real deep checks, and plays every path to see that it does show
/// what was found.
pub fn deep_checks(project: &Project, limits: Limits) -> (Results, NotProven) {
    let story = Story::new(project);
    let report = deep::check(project, &story, limits);
    let mut results = Results::new();
    for finding in &report.findings {
        let place = finding.place.id();
        let mut state = story.start();
        for &action in &finding.path {
            state = story.act(&state, action).expect("the path can be played");
        }
        let decisions = finding.path.iter().filter(|a| **a != Action::Continue);
        let mut decisions = Some(decisions.count());
        let result = match finding.kind {
            FindingKind::SoftLock => {
                assert!(!can_finish(&story, &state), "softLock {place}");
                format!("softLock {place}{}", unfinished(finding.unfinished))
            }
            FindingKind::GhostSpeaker(problem) => {
                assert_eq!(story.speaker_problem(&state), Some(problem), "{place}");
                let Moment::Line { scene: s, block } = story.moment(&state) else {
                    panic!("{place} is not being said");
                };
                assert_eq!(block_id(&scene(project, &story, s).blocks[block]), place);
                format!("ghostSpeaker {place} {}", problem_name(problem))
            }
            FindingKind::Unreachable => {
                decisions = None;
                format!("unreachable {place}{}", unfinished(finding.unfinished))
            }
        };
        assert!(results.insert(result, decisions).is_none(), "repeated");
    }
    (results, report.not_proven)
}

/// How an ending can come, as far as one quest goes.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Comes {
    pub with_it_completed: bool,
    pub without: bool,
}

/// Every ending that can be reached, by quest and ending, and the quests that
/// can be completed at all. Returns `None` for a story that is too big.
#[allow(clippy::type_complexity)]
pub fn endings(project: &Project) -> Option<(BTreeMap<(QuestId, SceneId), Comes>, Vec<QuestId>)> {
    let story = Story::new(project);
    let all = play_everything(project, &story)?;
    let mut found = BTreeMap::<_, Comes>::new();
    let mut completable = Vec::new();
    for quest in &project.world.quests {
        let status = story
            .variable(&Subject::QuestStatus(quest.id.clone()))
            .unwrap();
        let is_done = |s: &State| s.value(status) == quest_status_value(QuestStatus::Completed);
        if all.states.iter().any(is_done) {
            completable.push(quest.id.clone());
        }
        for (state, moment) in all.states.iter().zip(&all.moments) {
            if let Moment::Ended { scene } = moment {
                let key = (quest.id.clone(), story.scene_id(*scene).clone());
                let comes = found.entry(key).or_default();
                comes.with_it_completed |= is_done(state);
                comes.without |= !is_done(state);
            }
        }
    }
    Some((found, completable))
}

/// What looking for a rule's condition comes to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Looked {
    /// The fewest decisions after which it holds where the rule looks.
    pub holds: Option<usize>,
    /// The same, for when it does not.
    pub fails: Option<usize>,
}

/// Returns `None` for a story that is too big.
pub fn look_for(project: &Project, rule: &Rule) -> Option<Looked> {
    let not = Condition::Not {
        of: Box::new(rule.when.clone()),
    };
    // Scenes are only counted as far as anything in the project asks.
    let mut with_rule = project.clone();
    with_rule.world.rules = vec![rule.clone()];
    let project = &with_rule;
    if let RulePlace::Scene(scene) = &rule.at {
        return Some(Looked {
            holds: beginning(project, scene, &rule.when)?,
            fails: beginning(project, scene, &not)?,
        });
    }
    let story = Story::new(project);
    let all = play_everything(project, &story)?;
    let fewest = |when: &Condition| {
        let there = (0..all.states.len()).filter(|&i| match (&rule.at, &all.moments[i]) {
            (RulePlace::Anytime, _) | (RulePlace::Endings, Moment::Ended { .. }) => true,
            (RulePlace::Ending(wanted), Moment::Ended { scene }) => {
                story.scene_id(*scene) == wanted
            }
            _ => false,
        });
        let found = there.filter(|&i| is_true(project, &story, &all.states[i], when));
        found.map(|i| all.decisions[i]).min()
    };
    Some(Looked {
        holds: fewest(&rule.when),
        fails: fewest(&not),
    })
}

/// The fewest decisions after which a scene begins with a condition holding.
/// Found by putting a way to an ending of its own before everything else in it.
fn beginning(project: &Project, scene: &SceneId, when: &Condition) -> Option<Option<usize>> {
    let mut project = project.clone();
    let probe: SceneId = "scn_probe".parse().unwrap();
    let mut ending = Scene::new("Probe");
    ending.next = Next::Ending;
    project.scenes.insert(probe.clone(), ending);
    let check = Block::Check {
        id: "blk_probe".parse().unwrap(),
        branches: vec![Branch {
            id: "brn_probe".parse().unwrap(),
            when: when.clone(),
            to: Destination::Scene(probe.clone()),
        }],
        otherwise: Destination::Continue,
    };
    let blocks = &mut project.scenes.get_mut(scene).unwrap().blocks;
    blocks.insert(0, check);
    let story = Story::new(&project);
    let all = play_everything(&project, &story)?;
    let there = (0..all.states.len()).filter(
        |&i| matches!(all.moments[i], Moment::Ended { scene } if *story.scene_id(scene) == probe),
    );
    Some(there.map(|i| all.decisions[i]).min())
}

/// Works out a condition from the values in a state.
pub fn is_true(project: &Project, story: &Story, state: &State, when: &Condition) -> bool {
    let value = |subject| state.value(story.variable(&subject).unwrap());
    let compare = |actual: i32, compare: &Compare, wanted: i32| match compare {
        Compare::Equal => actual == wanted,
        Compare::NotEqual => actual != wanted,
        Compare::Less => actual < wanted,
        Compare::AtMost => actual <= wanted,
        Compare::Greater => actual > wanted,
        Compare::AtLeast => actual >= wanted,
    };
    let count = |of: &[Condition]| {
        let true_ones = of.iter().filter(|c| is_true(project, story, state, c));
        true_ones.count()
    };
    match when {
        Condition::All { of } => count(of) == of.len(),
        Condition::Any { of } => count(of) > 0,
        Condition::AtLeast { count: n, of } => count(of) >= *n as usize,
        Condition::Not { of } => !is_true(project, story, state, of),
        Condition::Flag { flag, is } => value(Subject::Flag(flag.clone())) == i32::from(*is),
        Condition::Item {
            item,
            compare: c,
            value: v,
        } => compare(value(Subject::Item(item.clone())), c, *v as i32),
        Condition::Stat {
            stat,
            compare: c,
            value: v,
        } => compare(value(Subject::Stat(stat.clone())), c, *v),
        Condition::Faction {
            faction,
            compare: c,
            value: v,
        } => compare(value(Subject::Faction(faction.clone())), c, *v),
        Condition::NpcStatus { npc, is } => {
            value(Subject::NpcStatus(npc.clone())) == npc_status_value(*is)
        }
        Condition::NpcIn { npc, area } => {
            let index = project.world.areas.iter().position(|a| a.id == *area);
            value(Subject::NpcArea(npc.clone())) == index.unwrap() as i32
        }
        Condition::AreaUnlocked { area, is } => {
            value(Subject::AreaUnlocked(area.clone())) == i32::from(*is)
        }
        Condition::QuestStatus { quest, is } => {
            value(Subject::QuestStatus(quest.clone())) == quest_status_value(*is)
        }
        Condition::QuestStage {
            quest,
            compare: c,
            stage,
        } => {
            let source = project.world.quests.iter().find(|q| q.id == *quest);
            let stages = &source.unwrap().stages;
            let index = stages.iter().position(|s| s.id == *stage).unwrap();
            let active = quest_status_value(QuestStatus::Active);
            value(Subject::QuestStatus(quest.clone())) == active
                && compare(value(Subject::QuestStage(quest.clone())), c, index as i32)
        }
        Condition::Day {
            compare: c,
            value: v,
        } => compare(value(Subject::Day), c, *v as i32),
        Condition::ScenePlayed { scene, is } => {
            (value(Subject::ScenePlayed(scene.clone())) > 0) == *is
        }
        Condition::TimesPlayed {
            scene,
            compare: c,
            value: v,
        } => compare(value(Subject::ScenePlayed(scene.clone())), c, *v as i32),
    }
}

/// Whether any ending can be reached from here.
fn can_finish(story: &Story, state: &State) -> bool {
    let mut seen = std::collections::HashSet::from([state.clone()]);
    let mut waiting = vec![state.clone()];
    while let Some(state) = waiting.pop() {
        let actions: Vec<_> = match story.moment(&state) {
            Moment::Ended { .. } => return true,
            Moment::Stuck(_) => vec![],
            Moment::Line { .. } => vec![Action::Continue],
            Moment::Choice { options, .. } => options.into_iter().map(Action::Pick).collect(),
            Moment::Chance { outcomes, .. } => (0..outcomes).map(Action::Pick).collect(),
            Moment::Roaming { scenes } => scenes.into_iter().map(Action::Enter).collect(),
        };
        for action in actions {
            let next = story.act(&state, action).unwrap();
            if seen.insert(next.clone()) {
                waiting.push(next);
            }
        }
    }
    false
}

/// Every state a player can reach, and what they did to get between them.
struct Playthroughs {
    states: Vec<State>,
    moments: Vec<Moment>,
    /// From, to, and the ID of the line, option or scene acted on.
    steps: Vec<(usize, usize, String)>,
    /// The fewest decisions it takes to reach each state.
    decisions: Vec<usize>,
}

fn block_id(block: &Block) -> &str {
    let (Block::Dialogue { id, .. }
    | Block::Choice { id, .. }
    | Block::Trigger { id, .. }
    | Block::Check { id, .. }
    | Block::Chance { id, .. }
    | Block::Visit { id, .. }) = block;
    id.as_str()
}

fn scene<'a>(project: &'a Project, story: &Story, scene: usize) -> &'a Scene {
    &project.scenes[story.scene_id(scene)]
}

fn play_everything(project: &Project, story: &Story) -> Option<Playthroughs> {
    let start = story.start();
    let mut seen = HashMap::from([(start.clone(), 0)]);
    let mut all = Playthroughs {
        moments: vec![story.moment(&start)],
        states: vec![start],
        steps: vec![],
        decisions: vec![],
    };
    let mut from = 0;
    while from < all.states.len() {
        let actions: Vec<(Action, String)> = match &all.moments[from] {
            Moment::Line { scene: s, block } => {
                let id = block_id(&scene(project, story, *s).blocks[*block]);
                vec![(Action::Continue, id.into())]
            }
            Moment::Choice {
                scene: s,
                block,
                options: offered,
            } => {
                let Block::Choice { options, .. } = &scene(project, story, *s).blocks[*block]
                else {
                    unreachable!()
                };
                let action = |&i: &usize| (Action::Pick(i), options[i].id.to_string());
                offered.iter().map(action).collect()
            }
            Moment::Chance {
                scene: s, block, ..
            } => {
                let Block::Chance { outcomes, .. } = &scene(project, story, *s).blocks[*block]
                else {
                    unreachable!()
                };
                let action = |(i, o): (usize, &Outcome)| (Action::Pick(i), o.id.to_string());
                outcomes.iter().enumerate().map(action).collect()
            }
            Moment::Roaming { scenes } => {
                let action = |&s: &usize| (Action::Enter(s), story.scene_id(s).to_string());
                scenes.iter().map(action).collect()
            }
            Moment::Ended { .. } | Moment::Stuck(_) => vec![],
        };
        for (action, id) in actions {
            let state = story.act(&all.states[from], action).unwrap();
            let to = *seen.entry(state.clone()).or_insert_with(|| {
                all.moments.push(story.moment(&state));
                all.states.push(state);
                all.states.len() - 1
            });
            all.steps.push((from, to, id));
        }
        from += 1;
        if all.states.len() > MOST_STATES {
            return None;
        }
    }
    all.decisions = vec![usize::MAX; all.states.len()];
    all.decisions[0] = 0;
    loop {
        let mut changed = false;
        for (from, to, _) in &all.steps {
            if all.decisions[*from] == usize::MAX {
                continue;
            }
            // Reading on after a line is not a decision.
            let decision = !matches!(all.moments[*from], Moment::Line { .. });
            let decisions = all.decisions[*from] + usize::from(decision);
            if decisions < all.decisions[*to] {
                all.decisions[*to] = decisions;
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
    Some(all)
}

/// Whether a condition ever holds when a block is reached. Found by swapping
/// the block for a check that leads to an ending of its own.
fn ever_true(project: &Project, id: &SceneBlock, before: &[Branch], when: &Condition) -> bool {
    let mut project = project.clone();
    let probe: SceneId = "scn_probe".parse().unwrap();
    let mut ending = Scene::new("Probe");
    ending.next = Next::Ending;
    project.scenes.insert(probe.clone(), ending);

    let mut branches: Vec<_> = before.to_vec();
    branches.push(Branch {
        id: "brn_probe".parse().unwrap(),
        when: when.clone(),
        to: Destination::Scene(probe.clone()),
    });
    let block = &mut project.scenes.get_mut(&id.0).unwrap().blocks[id.1];
    let otherwise = match block {
        Block::Check { .. } => Destination::Unset,
        _ => Destination::Continue,
    };
    // Whether links can lead back from here makes a difference even before play
    // gets to them, so the one that is swapped has to stay.
    if let Block::Check { branches: old, .. } = &*block
        && let Some(swapped) = old.get(before.len())
    {
        branches.push(Branch {
            id: "brn_never".parse().unwrap(),
            when: Condition::Any { of: vec![] },
            to: swapped.to.clone(),
        });
    }
    // Only the first arrival matters, so it is safe that what comes after
    // this block has changed.
    let original = block.clone();
    *block = Block::Check {
        id: "blk_probe".parse().unwrap(),
        branches,
        otherwise,
    };
    if let Block::Check {
        branches,
        otherwise,
        ..
    } = original
        && let Block::Check {
            branches: probing,
            otherwise: after,
            ..
        } = block
    {
        probing.extend(branches.into_iter().skip(before.len() + 1));
        *after = otherwise;
    }
    let story = Story::new(&project);
    play_everything(&project, &story)
        .expect("a probe only makes a story smaller")
        .moments
        .iter()
        .any(|m| matches!(m, Moment::Ended { scene } if *story.scene_id(*scene) == probe))
}

type SceneBlock = (SceneId, usize);

/// Which states can get to a moment like this.
fn can_reach(all: &Playthroughs, is_goal: impl Fn(&Moment) -> bool) -> Vec<bool> {
    let mut can: Vec<bool> = all.moments.iter().map(is_goal).collect();
    loop {
        let before = can.iter().filter(|&&c| c).count();
        for &(from, to, _) in all.steps.iter().rev() {
            can[from] |= can[to];
        }
        if can.iter().filter(|&&c| c).count() == before {
            return can;
        }
    }
}

fn is_undecided(project: &Project, story: &Story, moment: &Moment) -> bool {
    match moment {
        Moment::Stuck(Stuck::Undecided { .. }) => true,
        Moment::Stuck(Stuck::NoOption { scene: s, block }) => {
            let block = &scene(project, story, *s).blocks[*block];
            match block {
                Block::Choice { options, .. } => options.is_empty(),
                Block::Chance { outcomes, .. } => outcomes.is_empty(),
                _ => false,
            }
        }
        _ => false,
    }
}

/// The moves that put every ending out of reach.
fn soft_locks(project: &Project, story: &Story, all: &Playthroughs, found: &mut Results) {
    let can_finish = can_reach(all, |m| matches!(m, Moment::Ended { .. }));
    let can_roam = can_reach(all, |m| {
        matches!(
            m,
            Moment::Roaming { .. } | Moment::Stuck(Stuck::NothingOpen)
        )
    });
    let to_decide = can_reach(all, |m| is_undecided(project, story, m));
    let is_unfinished = |state: usize| to_decide[state] || (can_roam[state] && to_decide[0]);

    if !can_finish[0] {
        let start = project.settings.start.as_ref().unwrap();
        let result = format!("softLock {start}{}", unfinished(is_unfinished(0)));
        found.insert(result, Some(0));
    }
    let mut maybe = Results::new();
    for (from, to, id) in &all.steps {
        if can_finish[*from] && !can_finish[*to] {
            let into = if is_unfinished(*to) {
                &mut maybe
            } else {
                &mut *found
            };
            fewest(into, format!("softLock {id}"), all.decisions[*from] + 1);
        }
    }
    for (result, decisions) in maybe {
        if !found.contains_key(&result) {
            found.insert(format!("{result} unfinished"), decisions);
        }
    }
}

fn ghosts(project: &Project, story: &Story, all: &Playthroughs, found: &mut Results) {
    for (index, (state, moment)) in all.states.iter().zip(&all.moments).enumerate() {
        if let Moment::Line { scene: s, block } = moment
            && let Some(problem) = story.speaker_problem(state)
        {
            let id = block_id(&scene(project, story, *s).blocks[*block]);
            let problem = problem_name(problem);
            let result = format!("ghostSpeaker {id} {problem}");
            fewest(found, result, all.decisions[index]);
        }
    }
}

/// What no playthrough ever gets to. The contents of a scene are only listed
/// when the scene itself can be reached.
fn unreachable(project: &Project, story: &Story, all: &Playthroughs, found: &mut Results) {
    let to_decide = all.moments.iter().any(|m| is_undecided(project, story, m));
    let mark = unfinished(to_decide);
    let ever = |subject: Subject, value: i32| {
        let variable = story.variable(&subject).unwrap();
        all.states.iter().any(|s| s.value(variable) == value)
    };
    let mut lines_and_options = BTreeSet::new();
    let mut stopped_in = BTreeSet::new();
    for moment in &all.moments {
        match moment {
            Moment::Line { scene: s, block }
            | Moment::Chance {
                scene: s, block, ..
            } => {
                stopped_in.insert(*s);
                lines_and_options.insert(block_id(&scene(project, story, *s).blocks[*block]));
            }
            Moment::Choice { scene: s, .. }
            | Moment::Stuck(
                Stuck::Undecided { scene: s, .. }
                | Stuck::NoDestination { scene: s, .. }
                | Stuck::NoOption { scene: s, .. }
                | Stuck::Loop { scene: s },
            ) => {
                stopped_in.insert(*s);
            }
            _ => {}
        }
    }
    lines_and_options.extend(all.steps.iter().map(|(_, _, id)| id.as_str()));

    for (index, (id, scene)) in project.scenes.iter().enumerate() {
        // Play can go on from a visit without stopping in the scene, and then
        // never leave it.
        let visits = || {
            scene.blocks.iter().enumerate().any(|(position, block)| {
                matches!(block, Block::Visit { when, .. }
                    if ever_true(project, &(id.clone(), position), &[], &or_always(when)))
            })
        };
        let played = story.variable(&Subject::ScenePlayed(id.clone())).unwrap();
        let was_left = all.states.iter().any(|s| s.value(played) > 0);
        if !stopped_in.contains(&index) && !was_left && !visits() {
            found.insert(format!("unreachable {id}{mark}"), None);
            continue;
        }
        for (position, block) in scene.blocks.iter().enumerate() {
            let here = (id.clone(), position);
            match block {
                Block::Dialogue { id, .. } | Block::Chance { id, .. }
                    if !lines_and_options.contains(id.as_str()) =>
                {
                    found.insert(format!("unreachable {id}{mark}"), None);
                }
                Block::Choice { options, .. } => {
                    for option in options {
                        if !lines_and_options.contains(option.id.as_str()) {
                            found.insert(format!("unreachable {}{mark}", option.id), None);
                        }
                    }
                }
                Block::Trigger { id, when, .. } | Block::Visit { id, when, .. }
                    if !ever_true(project, &here, &[], &or_always(when)) =>
                {
                    found.insert(format!("unreachable {id}{mark}"), None);
                }
                Block::Check { branches, .. } => {
                    for (i, branch) in branches.iter().enumerate() {
                        if !ever_true(project, &here, &branches[..i], &branch.when) {
                            found.insert(format!("unreachable {}{mark}", branch.id), None);
                        }
                    }
                }
                _ => {}
            }
        }
    }
    let completed = quest_status_value(QuestStatus::Completed);
    for quest in &project.world.quests {
        if !ever(Subject::QuestStatus(quest.id.clone()), completed) {
            found.insert(format!("unreachable {}{mark}", quest.id), None);
        }
    }
}

fn or_always(when: &Option<Condition>) -> Condition {
    when.clone().unwrap_or(Condition::All { of: vec![] })
}

fn fewest(found: &mut Results, result: String, decisions: usize) {
    let best = found.entry(result).or_insert(Some(decisions));
    *best = (*best).min(Some(decisions));
}
