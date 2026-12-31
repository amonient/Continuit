//! The rules of play.
//!
//! The simulator and the checker both move through a story with these
//! functions, so what the checker reports is exactly what a player would meet.
//! `docs/story-rules.md` describes the same rules for authors.

use crate::model::{Compare, NpcStatus, QuestStatus};
use crate::story::*;

/// How many blocks may run without the player doing anything. Reaching this
/// means scenes are linked in a circle with nothing to stop on.
const AUTOMATIC_LIMIT: usize = 10_000;

/// Everything about one moment of a playthrough. Equal states have equal
/// futures.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct State {
    values: Box<[i32]>,
    at: At,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum At {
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
    /// A link was never decided or leads to a missing scene. `block` is `None`
    /// when it is what follows the scene's last block.
    NoDestination { scene: usize, block: Option<usize> },
    /// Every option in a choice is ruled out by its condition.
    NoOption { scene: usize, block: usize },
    /// Free roam, with no scene open.
    NothingOpen,
    /// Scenes lead to each other for ever without stopping for the player.
    Loop { scene: usize },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Action {
    Continue,
    /// An option's position in its block.
    Pick(usize),
    /// A scene's position in the project.
    Enter(usize),
}

/// The action is not possible at this moment.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NotPossible;

/// Why the speaker of a line should not be able to say it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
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
        let mut state = State {
            values: self.variables.iter().map(|v| v.start).collect(),
            at: At::Stuck(Stuck::NoStart),
        };
        self.expire(&mut state);
        if let Some(scene) = self.start {
            state.at = At::Block { scene, block: 0 };
            self.run(&mut state);
        }
        state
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
        let mut next = state.clone();
        match (self.moment(state), action) {
            (Moment::Line { scene, block }, Action::Continue) => {
                next.at = At::Block {
                    scene,
                    block: block + 1,
                };
            }
            (
                Moment::Choice {
                    scene,
                    block,
                    options,
                },
                Action::Pick(option),
            ) if options.contains(&option) => {
                let Step::Choice(choices) = &self.scenes[scene].steps[block] else {
                    return Err(NotPossible);
                };
                self.apply(&choices[option].changes, &mut next);
                self.go(choices[option].to, scene, Some(block), &mut next);
            }
            (Moment::Roaming { scenes }, Action::Enter(scene)) if scenes.contains(&scene) => {
                next.at = At::Block { scene, block: 0 };
            }
            _ => return Err(NotPossible),
        }
        self.run(&mut next);
        Ok(next)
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
    fn run(&self, state: &mut State) {
        for _ in 0..AUTOMATIC_LIMIT {
            let At::Block { scene, block } = state.at else {
                return;
            };
            let Some(step) = self.scenes[scene].steps.get(block) else {
                self.go(self.scenes[scene].next, scene, None, state);
                continue;
            };
            let to = match step {
                Step::Line { when, .. } if holds_or_none(when, state) => return,
                Step::Choice(_) => return,
                Step::Line { .. } => Go::Continue,
                Step::Trigger { when, changes } => {
                    if holds_or_none(when, state) {
                        self.apply(changes, state);
                    }
                    Go::Continue
                }
                Step::Check {
                    branches,
                    otherwise,
                } => branches
                    .iter()
                    .find(|(when, _)| holds(when, state))
                    .map_or(*otherwise, |(_, to)| *to),
            };
            self.go(to, scene, Some(block), state);
        }
        if let At::Block { scene, .. } = state.at {
            state.at = At::Stuck(Stuck::Loop { scene });
        }
    }

    /// Follows a link out of a block, or out of the end of a scene.
    fn go(&self, to: Go, scene: usize, block: Option<usize>, state: &mut State) {
        let at = match to {
            Go::Continue => {
                let block = block.map_or(0, |block| block + 1);
                state.at = At::Block { scene, block };
                return;
            }
            Go::Nowhere => {
                state.at = At::Stuck(Stuck::NoDestination { scene, block });
                return;
            }
            Go::Scene(scene) => At::Block { scene, block: 0 },
            Go::Leave => At::Roaming,
            Go::Ending => At::Ended { scene },
        };
        self.apply(&[Change::Set(self.scenes[scene].played, 1)], state);
        state.at = at;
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
    fn expire(&self, state: &mut State) {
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

    fn is_open(&self, scene: usize, state: &State) -> bool {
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

fn holds_or_none(condition: &Option<Cond>, state: &State) -> bool {
    condition.as_ref().is_none_or(|c| holds(c, state))
}

fn holds(condition: &Cond, state: &State) -> bool {
    match condition {
        Cond::Never => false,
        Cond::Test(var, compare, value) => {
            let actual = state.value(*var);
            match compare {
                Compare::Equal => actual == *value,
                Compare::NotEqual => actual != *value,
                Compare::Less => actual < *value,
                Compare::AtMost => actual <= *value,
                Compare::Greater => actual > *value,
                Compare::AtLeast => actual >= *value,
            }
        }
        Cond::All(of) => of.iter().all(|c| holds(c, state)),
        Cond::Any(of) => of.iter().any(|c| holds(c, state)),
        Cond::AtLeast(count, of) => {
            of.iter().filter(|c| holds(c, state)).count() >= *count as usize
        }
        Cond::Not(of) => !holds(of, state),
    }
}
