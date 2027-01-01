//! What the checks found, put together for the interface.
//!
//! The instant and deep checks each describe one thing at a time. Here, what
//! they say about the same mistake becomes one alert, and each alert is given a
//! severity. The interface puts them into words.

use crate::checks::{self, AlertKind};
use crate::deep::{self, FindingKind, Limits, Verdict};
use crate::id::{RuleId, SceneId};
use crate::model::*;
use crate::play::{Action, At, Exit, Moment, Passed, SpeakerProblem, State, Stuck};
use crate::simulator::{Move, to_move, to_moves};
use crate::story::*;
use crate::text::only_shown;
use serde::Serialize;
use std::collections::HashSet;
use std::num::NonZeroU32;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Alert {
    pub place: Spot,
    pub severity: Severity,
    pub problem: Problem,
    /// Pass this to [`Routes::route`] for the way there. `None` when there is
    /// no way there to show.
    pub route: Option<usize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Severity {
    /// Players would meet this, or miss what they should meet.
    Broken,
    /// Left over or not finished.
    Warning,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Problem {
    /// Refers to something that is not in the project.
    Missing {
        id: String,
    },
    /// Refers to something the author has not chosen yet.
    NotChosen,
    Limits,
    NoDayCounter,
    Unfinished,
    NeverSet,
    NeverChecked,
    Unused,
    Contradiction,
    NeverExpires,
    /// What is in braces in a text, which is not a value.
    UnknownValue {
        name: String,
    },
    /// This move puts every ending out of reach.
    SoftLock,
    /// No ending can be reached at all.
    NeverEnds,
    GhostSpeaker {
        because: SpeakerProblem,
    },
    /// `unfinished` when deciding the links that are still open could help.
    Unreachable {
        unfinished: bool,
    },
    /// One of the author's rules. `unfinished` as above.
    RuleBroken {
        unfinished: bool,
    },
}

/// The part of a project that something is about. `kind` is the list it is in,
/// or `project` for the settings.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Spot {
    pub kind: &'static str,
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub block: Option<String>,
    /// An option, branch or outcome in the block, or a case of a wording.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub part: Option<String>,
}

impl From<&Place> for Spot {
    fn from(place: &Place) -> Self {
        let (kind, scene, block, part) = match place {
            Place::Settings => ("project", None, None, None),
            Place::Quest(_) => ("quests", None, None, None),
            Place::Npc(_) => ("npcs", None, None, None),
            Place::Item(_) => ("items", None, None, None),
            Place::Faction(_) => ("factions", None, None, None),
            Place::Stat(_) => ("stats", None, None, None),
            Place::Area(_) => ("areas", None, None, None),
            Place::Flag(_) => ("flags", None, None, None),
            Place::Rule(_) => ("rules", None, None, None),
            Place::Wording(_) => ("wordings", None, None, None),
            Place::Answer(_) => ("answers", None, None, None),
            Place::Case(wording, case) => {
                return Self {
                    kind: "wordings",
                    id: wording.to_string(),
                    block: None,
                    part: Some(case.to_string()),
                };
            }
            Place::Scene(scene) => ("scenes", Some(scene), None, None),
            Place::Block(scene, block) => ("scenes", Some(scene), Some(block), None),
            Place::Option(scene, block, part) => {
                ("scenes", Some(scene), Some(block), Some(part.to_string()))
            }
            Place::Branch(scene, block, part) => {
                ("scenes", Some(scene), Some(block), Some(part.to_string()))
            }
            Place::Outcome(scene, block, part) => {
                ("scenes", Some(scene), Some(block), Some(part.to_string()))
            }
        };
        Self {
            kind,
            id: scene.map_or_else(|| place.id().to_owned(), ToString::to_string),
            block: block.map(ToString::to_string),
            part,
        }
    }
}

/// The alerts that need no playthrough. `story` must be compiled from
/// `project`.
pub fn instant(project: &Project, story: &Story) -> Vec<Alert> {
    use Severity::{Broken, Warning};
    checks::check(project, story)
        .into_iter()
        .map(|alert| {
            let (severity, problem) = match alert.kind {
                // What the interface puts in place of a choice still to be made.
                AlertKind::Missing(id) if id.ends_with("_unset") => (Warning, Problem::NotChosen),
                AlertKind::Missing(id) => (Broken, Problem::Missing { id }),
                AlertKind::Limits => (Warning, Problem::Limits),
                AlertKind::NoDayCounter => (Broken, Problem::NoDayCounter),
                AlertKind::Unfinished => (Warning, Problem::Unfinished),
                AlertKind::NeverSet => (Warning, Problem::NeverSet),
                AlertKind::NeverChecked => (Warning, Problem::NeverChecked),
                AlertKind::Unused => (Warning, Problem::Unused),
                // Nobody gets stuck on a rule, or on words that never show.
                AlertKind::Contradiction
                    if matches!(alert.place, Place::Rule(_) | Place::Case(..)) =>
                {
                    (Warning, Problem::Contradiction)
                }
                AlertKind::Contradiction => (Broken, Problem::Contradiction),
                AlertKind::NeverExpires => (Warning, Problem::NeverExpires),
                AlertKind::UnknownValue(name) => (Warning, Problem::UnknownValue { name }),
            };
            Alert {
                place: Spot::from(&alert.place),
                severity,
                problem,
                route: None,
            }
        })
        .collect()
}

/// What trying every route found, on top of the instant alerts.
#[derive(Debug, Clone)]
pub struct Routes {
    pub alerts: Vec<Alert>,
    /// What became of each of the author's rules, in their order. One that
    /// refers to something missing is left out.
    pub rules: Vec<RuleResult>,
    pub not_proven: NotProven,
    paths: Vec<Vec<Action>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RuleResult {
    pub rule: RuleId,
    pub verdict: RuleVerdict,
    /// As in [`Alert`]. How a rule is broken, or how something that must be
    /// possible can come about.
    pub route: Option<usize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RuleVerdict {
    Holds,
    Broken,
    /// Play never gets to where the rule looks.
    NeverThere,
    NotProven,
}

/// What there were too many routes to be sure about.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotProven {
    /// There may be more moves that put every ending out of reach.
    pub soft_locks: bool,
    /// Things no route has got to yet.
    pub unreached: Vec<Spot>,
    /// Lines whose speaker has not been a problem yet.
    pub speakers: Vec<Spot>,
    pub rules: Vec<Spot>,
}

/// Tries every route, within the limits. `instant` is what [`instant`] said
/// about the same story.
pub fn routes(project: &Project, story: &Story, instant: &[Alert], limits: Limits) -> Routes {
    let report = deep::check(project, story, limits);
    let has_loose_ends = instant.iter().any(|a| a.problem == Problem::Unfinished);
    // These are reason enough for something to be out of reach. For a whole
    // scene, something missing could be about where it leads instead.
    let explained: HashSet<&Spot> = instant
        .iter()
        .filter(|alert| match alert.problem {
            Problem::Contradiction => true,
            Problem::Missing { .. } | Problem::NotChosen | Problem::NoDayCounter => {
                alert.place.block.is_some()
            }
            _ => false,
        })
        .map(|alert| &alert.place)
        .collect();

    let mut alerts = Vec::new();
    let mut paths = Vec::new();
    for finding in report.findings {
        let place = Spot::from(&finding.place);
        let is_unreachable = finding.kind == FindingKind::Unreachable;
        let is_covered = if is_unreachable {
            explained.contains(&place)
        } else {
            // The link that is not decided has an alert of its own.
            finding.unfinished && has_loose_ends
        };
        if is_covered {
            continue;
        }
        let problem = match finding.kind {
            FindingKind::SoftLock if finding.path.is_empty() => Problem::NeverEnds,
            FindingKind::SoftLock => Problem::SoftLock,
            FindingKind::GhostSpeaker(because) => Problem::GhostSpeaker { because },
            FindingKind::Unreachable => Problem::Unreachable {
                unfinished: finding.unfinished,
            },
        };
        let route = (!is_unreachable).then(|| {
            paths.push(finding.path);
            paths.len() - 1
        });
        alerts.push(Alert {
            place,
            severity: if finding.unfinished {
                Severity::Warning
            } else {
                Severity::Broken
            },
            problem,
            route,
        });
    }
    let mut rules = Vec::new();
    for result in report.rules {
        let route = result.path.map(|path| {
            paths.push(path);
            paths.len() - 1
        });
        let place = Spot::from(&Place::Rule(result.rule.clone()));
        let verdict = match result.verdict {
            Verdict::Holds => RuleVerdict::Holds,
            Verdict::NeverThere => RuleVerdict::NeverThere,
            Verdict::NotProven => RuleVerdict::NotProven,
            Verdict::Broken { unfinished } => {
                // A condition that can never hold has an alert of its own.
                if !explained.contains(&place) {
                    alerts.push(Alert {
                        place,
                        severity: if unfinished {
                            Severity::Warning
                        } else {
                            Severity::Broken
                        },
                        problem: Problem::RuleBroken { unfinished },
                        route,
                    });
                }
                RuleVerdict::Broken
            }
        };
        rules.push(RuleResult {
            rule: result.rule,
            verdict,
            route,
        });
    }
    let open_rules = report.not_proven.rules.into_iter().map(Place::Rule);
    let open_rules: Vec<Place> = open_rules.collect();
    let spots = |places: &[Place]| places.iter().map(Spot::from).collect();
    Routes {
        alerts,
        rules,
        not_proven: NotProven {
            soft_locks: report.not_proven.soft_locks,
            unreached: spots(&report.not_proven.unreachable),
            speakers: spots(&report.not_proven.speakers),
            rules: spots(&open_rules),
        },
        paths,
    }
}

/// The shortest way from a new game to a problem.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Route {
    pub steps: Vec<RouteStep>,
    /// How play can end up afterwards.
    pub after: After,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum RouteStep {
    /// A new game begins in this scene.
    Start { scene: String },
    /// The player picks an option, or chance picks an outcome.
    Pick {
        scene: String,
        block: String,
        option: String,
    },
    /// The player walks into a scene from free roam.
    Enter { scene: String },
    /// Play leaves a scene, or visits another. `exit` is the option, branch or
    /// outcome, `<check block>:otherwise`, the block that visits, or `next`. `to` is `None` for free roam, or
    /// when the link leads nowhere.
    Out {
        scene: String,
        exit: String,
        to: Option<String>,
    },
    /// Play is back in a scene that visited another.
    Back { scene: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum After {
    /// Play goes on, though not to an ending when that is the problem.
    GoesOn,
    /// Every option of a choice is ruled out by its condition.
    NoOption { scene: String },
    /// In free roam, with no scene open.
    NothingOpen,
    /// A link that leads nowhere, or is not decided.
    NoDestination { scene: String },
    /// Scenes that lead to each other without stopping for the player.
    Loop { scene: String },
}

/// How many moments to look at for a place where play gets stuck.
const LOOK_AHEAD: usize = 500;

impl Routes {
    /// Plays the way to an alert. `project` and `story` must be the ones these
    /// routes came from.
    pub fn route(&self, project: &Project, story: &Story, index: usize) -> Option<Route> {
        let path = self.paths.get(index)?;
        let id = |scene: usize| story.scene_id(scene).to_string();
        let mut steps = Vec::new();
        let out = |steps: &mut Vec<RouteStep>, passed: Passed| match passed {
            Passed::Out { scene, exit, to } => steps.push(RouteStep::Out {
                scene: id(scene),
                exit: exit_id(project, story.scene_id(scene), exit),
                to: match to {
                    Go::Scene(scene) => Some(id(scene)),
                    _ => None,
                },
            }),
            Passed::Back(scene) => steps.push(RouteStep::Back { scene: id(scene) }),
            _ => {}
        };
        let mut opening = Vec::new();
        let mut state = story.start_watched(&mut |passed, _| out(&mut opening, passed));
        steps.push(RouteStep::Start {
            scene: id(story.start?),
        });
        steps.append(&mut opening);
        for &action in path {
            match (state.at, action) {
                (At::Block { scene, block }, Action::Pick(option)) => {
                    let scene_id = story.scene_id(scene);
                    let source = &project.scenes[scene_id].blocks[block];
                    steps.push(RouteStep::Pick {
                        scene: scene_id.to_string(),
                        block: source.id().to_string(),
                        option: part_id(source, option),
                    });
                }
                (_, Action::Enter(scene)) => steps.push(RouteStep::Enter { scene: id(scene) }),
                _ => {}
            }
            story.perform(&mut state, action, &mut |passed, _| out(&mut steps, passed));
        }
        Some(Route {
            steps,
            after: after(story, state).0,
        })
    }

    /// Turns the way to an alert into moves. `project` and `story` must be the
    /// ones these routes came from.
    pub fn replay(&self, project: &Project, story: &Story, index: usize) -> Option<Replay> {
        let path = self.paths.get(index)?;
        let mut state = story.start();
        for &action in path {
            story.perform(&mut state, action, &mut |_, _| {});
        }
        // Getting stuck later on has nothing to do with a rule.
        let is_about_rule = self.rules.iter().any(|r| r.route == Some(index));
        let rest = if is_about_rule {
            Vec::new()
        } else {
            after(story, state).1
        };
        Some(Replay {
            moves: to_moves(project, story, path),
            rest: rest
                .into_iter()
                .map(|(state, action)| to_move(project, story, &state, action))
                .collect(),
        })
    }
}

/// How to play to a problem in the simulator.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Replay {
    /// From a new game to the problem.
    pub moves: Vec<Move>,
    /// From there to where play gets stuck, when it is not stuck already.
    pub rest: Vec<Move>,
}

/// The nearest way that play can get stuck from here, and how to get there.
fn after(story: &Story, state: State) -> (After, Vec<(State, Action)>) {
    let id = |scene: usize| story.scene_id(scene).to_string();
    let mut seen = HashSet::from([state.clone()]);
    // Each with the one before it, and the action between them.
    let mut found: Vec<(State, Option<(usize, Action)>)> = vec![(state, None)];
    let mut at = 0;
    while let Some((state, _)) = found.get(at) {
        let state = state.clone();
        let actions: Vec<_> = match story.moment(&state) {
            Moment::Stuck(stuck) => {
                let after = match stuck {
                    Stuck::NoOption { scene, .. } => After::NoOption { scene: id(scene) },
                    Stuck::NothingOpen | Stuck::NoStart => After::NothingOpen,
                    Stuck::Undecided { scene, .. } | Stuck::NoDestination { scene, .. } => {
                        After::NoDestination { scene: id(scene) }
                    }
                    Stuck::Loop { scene } => After::Loop { scene: id(scene) },
                };
                let mut way = Vec::new();
                while let Some((before, action)) = found[at].1 {
                    way.push((found[before].0.clone(), action));
                    at = before;
                }
                way.reverse();
                return (after, way);
            }
            Moment::Ended { .. } => vec![],
            Moment::Line { .. } => vec![Action::Continue],
            Moment::Choice { options, .. } => options.into_iter().map(Action::Pick).collect(),
            Moment::Chance { outcomes, .. } => (0..outcomes).map(Action::Pick).collect(),
            Moment::Roaming { scenes } => scenes.into_iter().map(Action::Enter).collect(),
        };
        for action in actions {
            let mut next = state.clone();
            story.perform(&mut next, action, &mut |_, _| {});
            if seen.len() < LOOK_AHEAD && seen.insert(next.clone()) {
                found.push((next, Some((at, action))));
            }
        }
        at += 1;
    }
    (After::GoesOn, Vec::new())
}

fn exit_id(project: &Project, scene: &SceneId, exit: Exit) -> String {
    let blocks = &project.scenes[scene].blocks;
    match exit {
        Exit::Part { block, part } => part_id(&blocks[block], part),
        Exit::Otherwise { block } => format!("{}:otherwise", blocks[block].id()),
        Exit::Visit { block } => blocks[block].id().to_string(),
        Exit::Next => "next".into(),
    }
}

/// The ID of an option, branch or outcome.
fn part_id(block: &Block, part: usize) -> String {
    match block {
        Block::Choice { options, .. } => options[part].id.to_string(),
        Block::Check { branches, .. } => branches[part].id.to_string(),
        Block::Chance { outcomes, .. } => outcomes[part].id.to_string(),
        _ => unreachable!("nothing else has parts"),
    }
}

/// The same story without the author's words, or where scenes are on the map.
/// Values that a text shows stay, since they are checked too. Two drafts that
/// agree in this have the same alerts.
pub fn without_words(mut project: Project) -> Project {
    let world = &mut project.world;
    macro_rules! clear_words {
        ($($field:ident),*) => {$(
            for entry in &mut world.$field {
                entry.name.clear();
                entry.notes.clear();
            }
        )*};
    }
    macro_rules! clear_details {
        ($($field:ident),*) => {
            $(world.$field.iter_mut().for_each(|entry| entry.details.clear());)*
        };
    }
    clear_words!(
        chapters, quests, npcs, items, factions, stats, areas, flags, rules, wordings, answers
    );
    clear_details!(
        chapters, quests, npcs, items, factions, stats, areas, flags, answers
    );
    world.answers.iter_mut().for_each(|a| a.start.clear());
    for npc in &mut world.npcs {
        npc.portrait = None;
        npc.moods.clear();
    }
    world.items.iter_mut().for_each(|item| item.hidden = false);
    world.stats.iter_mut().for_each(|stat| stat.hidden = false);
    (world.factions.iter_mut()).for_each(|faction| faction.hidden = false);
    for scene in project.scenes.values_mut() {
        scene.name.clear();
        scene.notes.clear();
        scene.details.clear();
    }
    for stage in world.quests.iter_mut().flat_map(|quest| &mut quest.stages) {
        stage.name.clear();
    }
    for wording in &mut world.wordings {
        wording.text = only_shown(&wording.text);
        for case in &mut wording.cases {
            case.text = only_shown(&case.text);
        }
    }
    for block in project.scenes.values_mut().flat_map(|s| &mut s.blocks) {
        match block {
            Block::Dialogue {
                emotion,
                text,
                sound,
                ..
            } => {
                emotion.clear();
                *sound = None;
                *text = only_shown(text);
            }
            Block::Choice {
                prompt,
                typed,
                options,
                time_limit,
                ..
            } => {
                if let Some(limit) = time_limit {
                    limit.seconds = NonZeroU32::MIN;
                }
                *prompt = only_shown(prompt);
                for option in options {
                    let has_answer = *typed && !option.text.trim().is_empty();
                    option.text = only_shown(&option.text);
                    // Having no answer is an alert, whatever the answer is.
                    if has_answer && option.text.is_empty() {
                        option.text = "-".into();
                    }
                }
            }
            Block::Trigger { .. }
            | Block::Check { .. }
            | Block::Chance { .. }
            | Block::Visit { .. } => {}
        }
    }
    world.tags.clear();
    for scene in project.scenes.values_mut() {
        scene.tags.clear();
        scene.picture = None;
        scene.music = None;
    }
    project.settings.name.clear();
    project.settings.player_name = None;
    project.settings.page = PageLook::default();
    project.layout = Layout::default();
    project.reader_notes.clear();
    project
}
