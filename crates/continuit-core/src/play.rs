//! The rules of play.
//!
//! The simulator and the checker both move through a story with these
//! functions, so what the checker reports is exactly what a player would meet.
//! `docs/story-rules.md` describes the same rules for authors.

use crate::model::{NpcStatus, QuestStatus};
use crate::story::*;
use serde::Serialize;

/// How many blocks may run without the player doing anything. Reaching this
/// means scenes are linked in a circle with nothing to stop on.
const AUTOMATIC_LIMIT: usize = 10_000;

/// Everything about one moment of a playthrough. Equal states have equal
/// futures.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct State {
    pub(crate) values: Box<[i32]>,
    pub(crate) at: At,
    /// The blocks that wait for the scene they visit to return, the latest
    /// last. Each is in here once at most, so there are only so many states.
    pub(crate) waiting: Vec<(usize, usize)>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum At {
    Block { scene: usize, block: usize },
    Roaming,
    Ended { scene: usize },
    Stuck(Stuck),
}

/// What the player is faced with. Scenes, blocks and options are positions in
/// the project's own lists.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Moment {
    /// A line of dialogue, waiting for [`Action::Continue`].
    Line {
        scene: usize,
        block: usize,
    },
    /// The options open to the player, waiting for [`Action::Pick`].
    Choice {
        scene: usize,
        block: usize,
        options: Vec<usize>,
    },
    /// Something is left to chance. Whoever plays the story decides which of
    /// the outcomes it is, with [`Action::Pick`].
    Chance {
        scene: usize,
        block: usize,
        /// How many there are.
        outcomes: usize,
    },
    /// The scenes the player can walk into, waiting for [`Action::Enter`].
    Roaming {
        scenes: Vec<usize>,
    },
    Ended {
        scene: usize,
    },
    Stuck(Stuck),
}

/// Why a playthrough cannot go on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Stuck {
    /// The project has no start scene, or it does not exist.
    NoStart,
    /// A link was never decided. `block` is `None` when it is what follows the
    /// scene's last block.
    Undecided { scene: usize, block: Option<usize> },
    /// A link leads to a missing scene. `block` is as above.
    NoDestination { scene: usize, block: Option<usize> },
    /// Every option in a choice is ruled out by its condition, or there is
    /// none. Also for a chance without outcomes.
    NoOption { scene: usize, block: usize },
    /// Free roam, with no scene open.
    NothingOpen,
    /// Scenes lead to each other for ever without stopping for the player.
    Loop { scene: usize },
}

impl Stuck {
    /// The scene it happens in, if it is in one.
    pub fn scene(self) -> Option<usize> {
        match self {
            Self::NoStart | Self::NothingOpen => None,
            Self::Undecided { scene, .. }
            | Self::NoDestination { scene, .. }
            | Self::NoOption { scene, .. }
            | Self::Loop { scene } => Some(scene),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Action {
    Continue,
    /// An option's or outcome's position in its block.
    Pick(usize),
    /// A scene's position in the project.
    Enter(usize),
}

/// Something passed while blocks run by themselves.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Passed {
    Scene(usize),
    /// A line was shown, a trigger's effects happened, or something is left to
    /// chance.
    Step {
        scene: usize,
        block: usize,
    },
    /// A check was made. `branch` is `None` when no branch holds.
    Branch {
        scene: usize,
        block: usize,
        branch: Option<usize>,
    },
    /// A link was followed out of a scene.
    Out {
        scene: usize,
        exit: Exit,
        to: Go,
    },
    /// Play is back in a scene that was waiting.
    Back(usize),
}

/// A way out of a scene.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Exit {
    /// An option, branch or outcome.
    Part { block: usize, part: usize },
    /// What a check does when no branch holds.
    Otherwise { block: usize },
    /// To a scene that will return.
    Visit { block: usize },
    /// What follows the last block.
    Next,
}

/// The action is not possible at this moment.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NotPossible;

/// Why the speaker of a line should not be able to say it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SpeakerProblem {
    Dead,
    Missing,
    /// Alive, but not in the scene's area.
    Elsewhere,
}

impl State {
    /// A value by its position in [`Story::variables`].
    pub fn value(&self, variable: usize) -> i32 {
        self.values[variable]
    }
}

impl Story {
    /// A new game, at the first thing that waits for the player.
    pub fn start(&self) -> State {
        self.start_watched(&mut |_, _| {})
    }

    pub(crate) fn start_watched(&self, passed: &mut impl FnMut(Passed, &State)) -> State {
        let mut state = self.fresh();
        self.expire(&mut state);
        if let Some(scene) = self.start {
            self.begin_scene(&mut state, scene, passed);
        }
        state
    }

    /// The start values, before anything has been looked at.
    pub(crate) fn fresh(&self) -> State {
        State {
            values: self.variables.iter().map(|v| v.start).collect(),
            at: At::Stuck(Stuck::NoStart),
            waiting: Vec::new(),
        }
    }

    /// Goes to a scene, open or not, and on to the first thing in it that waits
    /// for the player.
    pub(crate) fn begin_scene(
        &self,
        state: &mut State,
        scene: usize,
        passed: &mut impl FnMut(Passed, &State),
    ) {
        state.at = At::Block { scene, block: 0 };
        state.waiting.clear();
        self.run(state, passed);
    }

    pub fn moment(&self, state: &State) -> Moment {
        match state.at {
            At::Block { scene, block } => match &self.scenes[scene].steps[block] {
                Step::Choice(choices) => {
                    let options: Vec<_> = (0..choices.len())
                        .filter(|&i| holds_or_none(&choices[i].when, state))
                        .collect();
                    if options.is_empty() {
                        Moment::Stuck(Stuck::NoOption { scene, block })
                    } else {
                        Moment::Choice {
                            scene,
                            block,
                            options,
                        }
                    }
                }
                Step::Chance { outcomes, .. } if outcomes.is_empty() => {
                    Moment::Stuck(Stuck::NoOption { scene, block })
                }
                Step::Chance { outcomes, .. } => Moment::Chance {
                    scene,
                    block,
                    outcomes: outcomes.len(),
                },
                _ => Moment::Line { scene, block },
            },
            At::Roaming => {
                let scenes: Vec<_> = (0..self.scenes.len())
                    .filter(|&scene| self.is_open(scene, state))
                    .collect();
                if scenes.is_empty() {
                    Moment::Stuck(Stuck::NothingOpen)
                } else {
                    Moment::Roaming { scenes }
                }
            }
            At::Ended { scene } => Moment::Ended { scene },
            At::Stuck(stuck) => Moment::Stuck(stuck),
        }
    }

    /// Does what the player chose, then carries on to the next thing that
    /// waits for them.
    pub fn act(&self, state: &State, action: Action) -> Result<State, NotPossible> {
        let possible = match (self.moment(state), action) {
            (Moment::Line { .. }, Action::Continue) => true,
            (Moment::Choice { options, .. }, Action::Pick(option)) => options.contains(&option),
            (Moment::Chance { outcomes, .. }, Action::Pick(outcome)) => outcome < outcomes,
            (Moment::Roaming { scenes }, Action::Enter(scene)) => scenes.contains(&scene),
            _ => false,
        };
        if !possible {
            return Err(NotPossible);
        }
        let mut next = state.clone();
        self.perform(&mut next, action, &mut |_, _| {});
        Ok(next)
    }

    /// Does an action that is known to be possible.
    pub(crate) fn perform(
        &self,
        state: &mut State,
        action: Action,
        passed: &mut impl FnMut(Passed, &State),
    ) {
        match (state.at, action) {
            (At::Block { scene, block }, Action::Continue) => {
                state.at = At::Block {
                    scene,
                    block: block + 1,
                };
            }
            (At::Block { scene, block }, Action::Pick(option)) => {
                let (Step::Choice(choices)
                | Step::Chance {
                    outcomes: choices, ..
                }) = &self.scenes[scene].steps[block]
                else {
                    unreachable!("nothing else has anything to pick");
                };
                self.apply(&choices[option].changes, state);
                let exit = Exit::Part {
                    block,
                    part: option,
                };
                self.go(choices[option].to, scene, exit, state, passed);
            }
            (At::Roaming, Action::Enter(scene)) => state.at = At::Block { scene, block: 0 },
            (at, action) => unreachable!("{action:?} at {at:?}"),
        }
        self.run(state, passed);
    }

    /// Whether the line being spoken is impossible for its speaker.
    pub fn speaker_problem(&self, state: &State) -> Option<SpeakerProblem> {
        let At::Block { scene, block } = state.at else {
            return None;
        };
        let Step::Line {
            speaker: Some(speaker),
            ..
        } = &self.scenes[scene].steps[block]
        else {
            return None;
        };
        let status = state.value(speaker.status);
        if status == npc_status_value(NpcStatus::Dead) {
            Some(SpeakerProblem::Dead)
        } else if status == npc_status_value(NpcStatus::Missing) {
            Some(SpeakerProblem::Missing)
        } else {
            speaker
                .area
                .is_some_and(|(area, needed)| state.value(area) != needed)
                .then_some(SpeakerProblem::Elsewhere)
        }
    }

    /// Runs blocks that need nothing from the player.
    fn run(&self, state: &mut State, passed: &mut impl FnMut(Passed, &State)) {
        for _ in 0..AUTOMATIC_LIMIT {
            let At::Block { scene, block } = state.at else {
                return;
            };
            passed(Passed::Scene(scene), state);
            let Some(step) = self.scenes[scene].steps.get(block) else {
                self.go(self.scenes[scene].next, scene, Exit::Next, state, passed);
                continue;
            };
            let on = Exit::Otherwise { block };
            let (to, exit) = match step {
                Step::Line { when, .. } | Step::Chance { when, .. }
                    if holds_or_none(when, state) =>
                {
                    passed(Passed::Step { scene, block }, state);
                    return;
                }
                Step::Choice(_) => return,
                Step::Visit { when, to } if holds_or_none(when, state) => {
                    passed(Passed::Step { scene, block }, state);
                    (*to, Exit::Visit { block })
                }
                Step::Line { .. } | Step::Chance { .. } | Step::Visit { .. } => (Go::Continue, on),
                Step::Trigger { when, changes } => {
                    if holds_or_none(when, state) {
                        passed(Passed::Step { scene, block }, state);
                        self.apply(changes, state);
                    }
                    (Go::Continue, on)
                }
                Step::Check {
                    branches,
                    otherwise,
                } => match branches.iter().position(|(when, _)| holds(when, state)) {
                    Some(part) => {
                        let branch = Some(part);
                        passed(
                            Passed::Branch {
                                scene,
                                block,
                                branch,
                            },
                            state,
                        );
                        (branches[part].1, Exit::Part { block, part })
                    }
                    None => {
                        let branch = None;
                        passed(
                            Passed::Branch {
                                scene,
                                block,
                                branch,
                            },
                            state,
                        );
                        (*otherwise, on)
                    }
                },
            };
            self.go(to, scene, exit, state, passed);
        }
        if let At::Block { scene, .. } = state.at {
            state.at = At::Stuck(Stuck::Loop { scene });
        }
    }

    /// Follows a link out of a block, or out of the end of a scene.
    fn go(
        &self,
        to: Go,
        scene: usize,
        exit: Exit,
        state: &mut State,
        passed: &mut impl FnMut(Passed, &State),
    ) {
        let block = match exit {
            Exit::Part { block, .. } | Exit::Otherwise { block } | Exit::Visit { block } => {
                Some(block)
            }
            Exit::Next => None,
        };
        let to = match to {
            Go::Return if state.waiting.is_empty() => Go::Leave,
            _ => to,
        };
        if !matches!(to, Go::Continue) {
            passed(Passed::Out { scene, exit, to }, state);
        }
        let at = match to {
            Go::Continue => {
                let block = block.map_or(0, |block| block + 1);
                state.at = At::Block { scene, block };
                return;
            }
            Go::Undecided => {
                state.at = At::Stuck(Stuck::Undecided { scene, block });
                return;
            }
            Go::Nowhere => {
                state.at = At::Stuck(Stuck::NoDestination { scene, block });
                return;
            }
            Go::Scene(scene) => At::Block { scene, block: 0 },
            Go::Return => {
                let (scene, block) = state.waiting.pop().expect("one is waiting");
                At::Block {
                    scene,
                    block: block + 1,
                }
            }
            Go::Leave => At::Roaming,
            Go::Ending => At::Ended { scene },
        };
        if let Exit::Visit { block } = exit {
            // A scene can be visited from itself. Waiting in the same place
            // twice would only play what follows it twice.
            state.waiting.retain(|&place| place != (scene, block));
            state.waiting.push((scene, block));
        } else {
            self.count(scene, state);
        }
        let returns = match at {
            At::Block { scene, .. } => self.scenes[scene].can_return,
            _ => false,
        };
        if !returns {
            // Nothing leads back to what was waiting, so that is left too.
            for (scene, _) in std::mem::take(&mut state.waiting) {
                self.count(scene, state);
            }
        }
        self.expire(state);
        state.at = at;
        if let (Go::Return, At::Block { scene, .. }) = (to, at) {
            passed(Passed::Back(scene), state);
        }
    }

    /// Counts a scene as played once more.
    fn count(&self, scene: usize, state: &mut State) {
        let var = self.scenes[scene].played;
        if state.values[var] < self.variables[var].max {
            state.values[var] += 1;
        }
    }

    fn apply(&self, changes: &[Change], state: &mut State) {
        for change in changes {
            match *change {
                Change::Set(var, value) => state.values[var] = value,
                Change::Add(var, by) => {
                    let Variable { min, max, .. } = self.variables[var];
                    state.values[var] = state.values[var].saturating_add(by).clamp(min, max);
                }
            }
        }
        self.expire(state);
    }

    /// Closes what has run out of time. One quest failing can end another, so
    /// this repeats until nothing changes. Each round looks at every `until`
    /// before closing anything, so the order of the lists never matters.
    pub(crate) fn expire(&self, state: &mut State) {
        let active = quest_status_value(QuestStatus::Active);
        loop {
            let closing: Vec<_> = self
                .expiries
                .iter()
                .filter(|e| state.value(e.expired) == 0 && holds(&e.until, state))
                .collect();
            for expiry in &closing {
                state.values[expiry.expired] = 1;
            }
            let mut failed = false;
            for expiry in &self.expiries {
                if let Some(status) = expiry.quest_status
                    && state.value(expiry.expired) == 1
                    && state.value(status) == active
                {
                    state.values[status] = quest_status_value(QuestStatus::Failed);
                    failed = true;
                }
            }
            if closing.is_empty() && !failed {
                return;
            }
        }
    }

    pub(crate) fn is_open(&self, scene: usize, state: &State) -> bool {
        let scene = &self.scenes[scene];
        let Some(open) = &scene.open else {
            return false;
        };
        let is_set = |var: Option<Var>| var.is_some_and(|var| state.value(var) == 1);
        (open.repeatable || state.value(scene.played) == 0)
            && !is_set(open.expired)
            && (open.area_unlocked.is_none() || is_set(open.area_unlocked))
            && holds_or_none(&open.when, state)
            && open.quest.is_none_or(|quest| {
                let quest = &self.quests[quest];
                let status = state.value(quest.status);
                if status == quest_status_value(QuestStatus::NotStarted) {
                    !is_set(quest.expired) && holds_or_none(&quest.when, state)
                } else {
                    status != quest_status_value(QuestStatus::Failed)
                }
            })
    }
}

impl Story {
    /// Which of its cases a wording says now, by their places. The place after
    /// the last is for when none of them holds.
    pub fn case_of(&self, wording: usize, state: &State) -> usize {
        let cases = &self.wordings[wording];
        let found = cases.iter().position(|when| holds(when, state));
        found.unwrap_or(cases.len())
    }
}

pub(crate) fn holds_or_none(condition: &Option<Cond>, state: &State) -> bool {
    condition.as_ref().is_none_or(|c| holds(c, state))
}

pub(crate) fn holds(condition: &Cond, state: &State) -> bool {
    match condition {
        Cond::Never => false,
        Cond::Test(var, compare, value) => compare.holds(state.value(*var), *value),
        Cond::All(of) => of.iter().all(|c| holds(c, state)),
        Cond::Any(of) => of.iter().any(|c| holds(c, state)),
        Cond::AtLeast(count, of) => {
            of.iter().filter(|c| holds(c, state)).count() >= *count as usize
        }
        Cond::Not(of) => !holds(of, state),
    }
}
