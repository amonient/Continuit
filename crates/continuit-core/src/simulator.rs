//! Playing a story in the editor, by the same rules as everything else.
//!
//! A [`Playthrough`] is only a list of what the player and the author did. It
//! is played from the top each time. That makes a step back a shorter list,
//! and lets play go on in a story that was edited meanwhile.

use crate::id::*;
use crate::model::*;
use crate::play::*;
use crate::story::*;
use crate::text::{self, Shown};
use crate::variety::Variety;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Playthrough {
    /// Where to begin. `None` is the start of a new game.
    pub scene: Option<SceneId>,
    /// What the author changed before play began.
    pub setup: Vec<Fact>,
    pub moves: Vec<Move>,
    /// What the words that vary at random depend on.
    #[serde(default)]
    pub seed: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum Move {
    /// Goes on from a line.
    Continue,
    /// Goes on to the next thing that is not a line, or to a line that its
    /// speaker should not be able to say.
    Skip,
    Pick {
        option: OptionId,
        /// What the player typed, where that is how they answer. Whoever shows
        /// the story has looked up the option for it.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        typed: Option<String>,
    },
    /// What comes of something that is left to chance.
    Chance { outcome: OutcomeId },
    /// Walks into a scene from free roam.
    Enter { scene: SceneId },
    /// Goes to any scene, whatever the rules say, with the story as it is.
    Jump { scene: SceneId },
    /// Changes the story's state by hand.
    Set { fact: Fact },
}

/// One thing a story remembers, and what it is now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum Fact {
    Flag {
        id: FlagId,
        value: bool,
    },
    Item {
        id: ItemId,
        value: i32,
    },
    Stat {
        id: StatId,
        value: i32,
    },
    Faction {
        id: FactionId,
        value: i32,
    },
    NpcStatus {
        id: NpcId,
        value: NpcStatus,
    },
    /// `None` is nowhere.
    NpcArea {
        id: NpcId,
        value: Option<AreaId>,
    },
    AreaUnlocked {
        id: AreaId,
        value: bool,
    },
    QuestStatus {
        id: QuestId,
        value: QuestStatus,
    },
    QuestStage {
        id: QuestId,
        value: StageId,
    },
    QuestExpired {
        id: QuestId,
        value: bool,
    },
    Day {
        value: i32,
    },
    /// How often, as far as the story asks about it.
    ScenePlayed {
        id: SceneId,
        value: i32,
    },
    SceneExpired {
        id: SceneId,
        value: bool,
    },
}

/// A playthrough up to now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Played {
    /// How many of the moves could be made. The story may have been edited so
    /// that the rest no longer can.
    pub moves: usize,
    /// What happened, without the beginning when it is very long.
    pub events: Vec<Event>,
    pub events_left_out: usize,
    pub now: Now,
    /// Everything that is not as in a new game.
    pub facts: Vec<Fact>,
}

/// The values that a text shows, by what it has in braces. For a wording it is
/// which of its cases holds, and its own values are there too. The player's name
/// is not among them, because the story does not know it, and neither is an
/// answer that the player has yet to give.
pub type Values = BTreeMap<String, Value>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum Value {
    Number(i32),
    /// What the player typed.
    Text(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Event {
    Scene {
        scene: SceneId,
    },
    /// Play is back in a scene that visited another.
    Back {
        scene: SceneId,
    },
    /// Play went to free roam.
    Roaming,
    Line {
        scene: SceneId,
        block: BlockId,
        problem: Option<SpeakerProblem>,
        #[serde(skip_serializing_if = "Values::is_empty")]
        values: Values,
    },
    Picked {
        scene: SceneId,
        block: BlockId,
        option: OptionId,
        #[serde(skip_serializing_if = "Option::is_none")]
        typed: Option<String>,
        #[serde(skip_serializing_if = "Values::is_empty")]
        values: Values,
    },
    /// A check took a branch, or `None` for "otherwise".
    Checked {
        scene: SceneId,
        block: BlockId,
        branch: Option<BranchId>,
    },
    /// Chance picked an outcome.
    Chanced {
        scene: SceneId,
        block: BlockId,
        outcome: OutcomeId,
    },
    /// The story changed something. Which scenes were played is left out.
    Changed {
        facts: Vec<Fact>,
    },
    /// The author changed something, with what followed from it.
    Set {
        facts: Vec<Fact>,
    },
    /// The author went to another scene.
    Jumped,
}

/// What the player is faced with.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Now {
    Line {
        scene: SceneId,
        block: BlockId,
        problem: Option<SpeakerProblem>,
    },
    Choice {
        scene: SceneId,
        block: BlockId,
        /// Those that are not ruled out.
        options: Vec<OptionId>,
        /// Those that were picked before, and went away for good.
        #[serde(skip_serializing_if = "Vec::is_empty")]
        gone: Vec<OptionId>,
        /// For the prompt and every option, ruled out or not.
        #[serde(skip_serializing_if = "Values::is_empty")]
        values: Values,
    },
    /// One of the outcomes has to be picked, by their odds or by the author.
    Chance {
        scene: SceneId,
        block: BlockId,
    },
    Roaming {
        scenes: Vec<SceneId>,
    },
    Ended {
        scene: SceneId,
    },
    /// The scene to begin in is not set, or gone.
    NoStart,
    /// A link in this scene is not decided.
    Undecided {
        scene: SceneId,
    },
    /// A link in this scene leads to a missing one.
    NoDestination {
        scene: SceneId,
    },
    NoOption {
        scene: SceneId,
        block: BlockId,
        #[serde(skip_serializing_if = "Vec::is_empty")]
        gone: Vec<OptionId>,
        #[serde(skip_serializing_if = "Values::is_empty")]
        values: Values,
    },
    NothingOpen,
    Loop {
        scene: SceneId,
    },
}

/// Longer than anyone reads back, and quick to show.
const MOST_EVENTS: usize = 300;
/// Lines can lead to each other for ever.
const MOST_SKIPPED: usize = 1000;

/// Plays a story. `story` must be compiled from `project`.
pub fn play(project: &Project, story: &Story, playthrough: &Playthrough) -> Played {
    let mut state = story.fresh();
    for fact in &playthrough.setup {
        story.set(project, &mut state, fact);
    }
    story.expire(&mut state);

    let mut log = Log {
        project,
        story,
        variety: Variety::new(project, playthrough.seed),
        events: Vec::new(),
        known: state.values.clone(),
    };
    let start = match &playthrough.scene {
        Some(id) => story.scene_index(id),
        None => story.start,
    };
    if let Some(scene) = start {
        log.scene(scene);
        story.begin_scene(&mut state, scene, &mut |passed, state| {
            log.passed(passed, state)
        });
        log.changes(&state);
    }

    let mut moves = 0;
    // Without a start there is nothing for the moves to follow from.
    if start.is_some() {
        for step in &playthrough.moves {
            if log.make(step, &mut state).is_none() {
                break;
            }
            moves += 1;
        }
    }

    let now = now(project, story, &log.variety, &state);
    let mut events = log.events;
    let events_left_out = events.len().saturating_sub(MOST_EVENTS);
    events.drain(..events_left_out);
    let changed = (0..state.values.len()).filter(|&v| state.values[v] != story.variables[v].start);
    Played {
        moves,
        events,
        events_left_out,
        now,
        facts: changed
            .filter_map(|v| story.fact(project, v, state.values[v]))
            .collect(),
    }
}

/// Puts a path from the checks into moves that outlast edits to the story.
pub(crate) fn to_moves(project: &Project, story: &Story, path: &[Action]) -> Vec<Move> {
    let mut state = story.start();
    path.iter()
        .map(|&action| {
            let step = to_move(project, story, &state, action);
            story.perform(&mut state, action, &mut |_, _| {});
            step
        })
        .collect()
}

pub(crate) fn to_move(project: &Project, story: &Story, state: &State, action: Action) -> Move {
    match (action, state.at) {
        (Action::Pick(option), At::Block { scene, block }) => {
            match &project.scenes[story.scene_id(scene)].blocks[block] {
                Block::Choice { options, .. } => Move::Pick {
                    option: options[option].id.clone(),
                    typed: None,
                },
                Block::Chance { outcomes, .. } => Move::Chance {
                    outcome: outcomes[option].id.clone(),
                },
                _ => unreachable!("nothing else has anything to pick"),
            }
        }
        (Action::Enter(scene), _) => Move::Enter {
            scene: story.scene_id(scene).clone(),
        },
        _ => Move::Continue,
    }
}

fn now(project: &Project, story: &Story, variety: &Variety, state: &State) -> Now {
    let id = |scene: usize| story.scene_id(scene).clone();
    let block_of =
        |scene: usize, block: usize| &project.scenes[story.scene_id(scene)].blocks[block];
    match story.moment(state) {
        Moment::Line { scene, block } => Now::Line {
            scene: id(scene),
            block: block_of(scene, block).id().clone(),
            problem: story.speaker_problem(state),
        },
        Moment::Choice {
            scene,
            block: index,
            options: open,
        } => match block_of(scene, index) {
            Block::Choice {
                id: block, options, ..
            } => Now::Choice {
                scene: id(scene),
                block: block.clone(),
                options: open.into_iter().map(|i| options[i].id.clone()).collect(),
                gone: story.gone(block_of(scene, index), state),
                values: story.values(project, variety, texts(block_of(scene, index)), state),
            },
            _ => unreachable!("only choices have options"),
        },
        Moment::Chance { scene, block, .. } => Now::Chance {
            scene: id(scene),
            block: block_of(scene, block).id().clone(),
        },
        Moment::Roaming { scenes } => Now::Roaming {
            scenes: scenes.into_iter().map(id).collect(),
        },
        Moment::Ended { scene } => Now::Ended { scene: id(scene) },
        Moment::Stuck(stuck) => match stuck {
            Stuck::NoStart => Now::NoStart,
            Stuck::Undecided { scene, .. } => Now::Undecided { scene: id(scene) },
            Stuck::NoDestination { scene, .. } => Now::NoDestination { scene: id(scene) },
            Stuck::NoOption { scene, block } => Now::NoOption {
                scene: id(scene),
                block: block_of(scene, block).id().clone(),
                gone: story.gone(block_of(scene, block), state),
                values: story.values(project, variety, texts(block_of(scene, block)), state),
            },
            Stuck::NothingOpen => Now::NothingOpen,
            Stuck::Loop { scene } => Now::Loop { scene: id(scene) },
        },
    }
}

/// What a line or choice says.
pub fn texts(block: &Block) -> Vec<&String> {
    match block {
        Block::Dialogue { text, .. } => vec![text],
        Block::Choice {
            prompt, options, ..
        } => {
            let options = options.iter().map(|option| &option.text);
            [prompt].into_iter().chain(options).collect()
        }
        _ => Vec::new(),
    }
}

/// Writes down what happens.
struct Log<'a> {
    project: &'a Project,
    story: &'a Story,
    variety: Variety,
    events: Vec<Event>,
    /// The values as they were last written down.
    known: Box<[i32]>,
}

impl Log<'_> {
    /// Returns nothing when the move is not possible now.
    fn make(&mut self, step: &Move, state: &mut State) -> Option<()> {
        let moment = self.story.moment(state);
        match step {
            Move::Continue => {
                let Moment::Line { .. } = moment else {
                    return None;
                };
                self.perform(Action::Continue, state);
            }
            Move::Skip => {
                let Moment::Line { .. } = moment else {
                    return None;
                };
                for _ in 0..MOST_SKIPPED {
                    self.perform(Action::Continue, state);
                    let is_line = matches!(self.story.moment(state), Moment::Line { .. });
                    if !is_line || self.story.speaker_problem(state).is_some() {
                        break;
                    }
                }
            }
            Move::Pick { option, typed } => {
                let Moment::Choice {
                    scene,
                    block,
                    options: open,
                } = moment
                else {
                    return None;
                };
                let id = self.story.scene_id(scene);
                let Block::Choice {
                    id: block,
                    options,
                    prompt,
                    keep,
                    ..
                } = &self.project.scenes[id].blocks[block]
                else {
                    unreachable!("only choices have options");
                };
                let index = options.iter().position(|o| o.id == *option)?;
                if !open.contains(&index) {
                    return None;
                }
                self.events.push(Event::Picked {
                    scene: id.clone(),
                    block: block.clone(),
                    option: option.clone(),
                    typed: typed.clone(),
                    values: self.story.values(
                        self.project,
                        &self.variety,
                        [prompt, &options[index].text],
                        state,
                    ),
                });
                if let (Some(id), Some(typed)) = (keep, typed) {
                    self.variety.answers.insert(id.clone(), typed.clone());
                }
                self.perform(Action::Pick(index), state);
            }
            Move::Chance { outcome } => {
                let Moment::Chance { scene, block, .. } = moment else {
                    return None;
                };
                let id = self.story.scene_id(scene);
                let Block::Chance {
                    id: block,
                    outcomes,
                    ..
                } = &self.project.scenes[id].blocks[block]
                else {
                    unreachable!("nothing else is left to chance");
                };
                let index = outcomes.iter().position(|o| o.id == *outcome)?;
                self.events.push(Event::Chanced {
                    scene: id.clone(),
                    block: block.clone(),
                    outcome: outcome.clone(),
                });
                self.perform(Action::Pick(index), state);
            }
            Move::Enter { scene } => {
                let index = self.story.scene_index(scene)?;
                let Moment::Roaming { scenes } = moment else {
                    return None;
                };
                if !scenes.contains(&index) {
                    return None;
                }
                self.scene(index);
                self.perform(Action::Enter(index), state);
            }
            Move::Jump { scene } => {
                let index = self.story.scene_index(scene)?;
                self.events.push(Event::Jumped);
                self.scene(index);
                let story = self.story;
                story.begin_scene(state, index, &mut |passed, state| {
                    self.passed(passed, state)
                });
                self.changes(state);
            }
            Move::Set { fact } => {
                self.story.set(self.project, state, fact)?;
                self.story.expire(state);
                let facts = self.differences(state);
                if !facts.is_empty() {
                    self.events.push(Event::Set { facts });
                }
            }
        }
        Some(())
    }

    fn perform(&mut self, action: Action, state: &mut State) {
        let story = self.story;
        if let At::Block { scene, block } = state.at {
            let left = &self.project.scenes[story.scene_id(scene)].blocks[block];
            self.variety.go_on(self.project, texts(left));
        }
        story.perform(state, action, &mut |passed, state| {
            self.passed(passed, state)
        });
        self.changes(state);
    }

    fn scene(&mut self, scene: usize) {
        let scene = self.story.scene_id(scene).clone();
        self.events.push(Event::Scene { scene });
    }

    fn passed(&mut self, passed: Passed, state: &State) {
        // Whatever has changed by now came from what happened before this.
        self.changes(state);
        let project = self.project;
        let id = |scene: usize| self.story.scene_id(scene).clone();
        match passed {
            Passed::Step { scene, block } => {
                let block = &project.scenes[self.story.scene_id(scene)].blocks[block];
                if let Block::Dialogue {
                    id: block, text, ..
                } = block
                {
                    self.events.push(Event::Line {
                        scene: id(scene),
                        block: block.clone(),
                        problem: self.story.speaker_problem(state),
                        values: self
                            .story
                            .values(self.project, &self.variety, [text], state),
                    });
                }
            }
            Passed::Branch {
                scene,
                block,
                branch,
            } => {
                let block = &project.scenes[self.story.scene_id(scene)].blocks[block];
                if let Block::Check {
                    id: block,
                    branches,
                    ..
                } = block
                {
                    self.events.push(Event::Checked {
                        scene: id(scene),
                        block: block.clone(),
                        branch: branch.map(|branch| branches[branch].id.clone()),
                    });
                }
            }
            Passed::Out { to, .. } => match to {
                Go::Scene(scene) => self.scene(scene),
                Go::Leave => self.events.push(Event::Roaming),
                _ => {}
            },
            Passed::Back(scene) => self.events.push(Event::Back { scene: id(scene) }),
            Passed::Scene(_) => {}
        }
    }

    fn changes(&mut self, state: &State) {
        let facts = self.differences(state);
        if !facts.is_empty() {
            self.events.push(Event::Changed { facts });
        }
    }

    /// What is different since the last time this was asked.
    fn differences(&mut self, state: &State) -> Vec<Fact> {
        if self.known == state.values {
            return Vec::new();
        }
        let facts = (0..self.known.len())
            .filter(|&v| self.known[v] != state.values[v])
            .filter_map(|v| self.story.fact(self.project, v, state.values[v]))
            // Leaving a scene always does this, so it goes without saying.
            .filter(|fact| !matches!(fact, Fact::ScenePlayed { .. }))
            .collect();
        self.known.copy_from_slice(&state.values);
        facts
    }
}

impl Story {
    /// The options of a choice that were picked and went away.
    fn gone(&self, block: &Block, state: &State) -> Vec<OptionId> {
        let Block::Choice { options, .. } = block else {
            return Vec::new();
        };
        let is_gone = |id: &OptionId| {
            let var = self.variable(&Subject::OptionPicked(id.clone()));
            var.is_some_and(|var| state.value(var) == 1)
        };
        let ids = options.iter().map(|option| &option.id);
        ids.filter(|id| is_gone(id)).cloned().collect()
    }

    fn scene_index(&self, id: &SceneId) -> Option<usize> {
        self.scene_ids.iter().position(|scene| scene == id)
    }

    fn values<'a>(
        &self,
        project: &Project,
        variety: &Variety,
        texts: impl IntoIterator<Item = &'a String>,
        state: &State,
    ) -> Values {
        let mut values = Values::new();
        let mut all: Vec<Shown> = (texts.into_iter())
            .flat_map(|text| text::shown(text))
            .collect();
        for id in all.clone() {
            let Shown::Wording(id) = id else { continue };
            let wordings = &project.world.wordings;
            if let Some(index) = wordings.iter().position(|w| w.id == id) {
                let case =
                    (variety.case_of(project, index)).unwrap_or_else(|| self.case_of(index, state));
                values.insert(id.to_string(), Value::Number(case as i32));
                all.extend(text::shown(wordings[index].says(case)));
            }
        }
        for shown in all {
            let (name, subject) = match shown {
                Shown::Player | Shown::Wording(_) | Shown::Unknown(_) => continue,
                Shown::Answer(id) => {
                    if let Some(typed) = variety.answers.get(&id) {
                        values.insert(id.to_string(), Value::Text(typed.clone()));
                    }
                    continue;
                }
                Shown::Day => ("day".into(), Subject::Day),
                Shown::Item(id) => (id.to_string(), Subject::Item(id)),
                Shown::Stat(id) => (id.to_string(), Subject::Stat(id)),
                Shown::Faction(id) => (id.to_string(), Subject::Faction(id)),
            };
            if let Some(var) = self.variable(&subject) {
                values.insert(name, Value::Number(state.value(var)));
            }
        }
        values
    }

    /// Returns nothing when it is about something the story does not have.
    /// Numbers stop at their limits.
    fn set(&self, project: &Project, state: &mut State, fact: &Fact) -> Option<()> {
        let world = &project.world;
        let (subject, value) = match fact.clone() {
            Fact::Flag { id, value } => (Subject::Flag(id), value.into()),
            Fact::Item { id, value } => (Subject::Item(id), value),
            Fact::Stat { id, value } => (Subject::Stat(id), value),
            Fact::Faction { id, value } => (Subject::Faction(id), value),
            Fact::NpcStatus { id, value } => (Subject::NpcStatus(id), npc_status_value(value)),
            Fact::NpcArea { id, value } => {
                let area = match value {
                    Some(area) => world.areas.iter().position(|a| a.id == area)? as i32,
                    None => -1,
                };
                (Subject::NpcArea(id), area)
            }
            Fact::AreaUnlocked { id, value } => (Subject::AreaUnlocked(id), value.into()),
            Fact::QuestStatus { id, value } => {
                (Subject::QuestStatus(id), quest_status_value(value))
            }
            Fact::QuestStage { id, value } => {
                let quest = world.quests.iter().find(|quest| quest.id == id)?;
                let stage = quest.stages.iter().position(|stage| stage.id == value)?;
                (Subject::QuestStage(id), stage as i32)
            }
            Fact::QuestExpired { id, value } => (Subject::QuestExpired(id), value.into()),
            Fact::Day { value } => (Subject::Day, value),
            Fact::ScenePlayed { id, value } => (Subject::ScenePlayed(id), value),
            Fact::SceneExpired { id, value } => (Subject::SceneExpired(id), value.into()),
        };
        let var = self.variable(&subject)?;
        let Variable { min, max, .. } = self.variables[var];
        state.values[var] = value.clamp(min, max);
        Some(())
    }

    /// Returns nothing for what an author cannot set.
    fn fact(&self, project: &Project, var: usize, value: i32) -> Option<Fact> {
        let world = &project.world;
        let is = value == 1;
        Some(match self.variables[var].subject.clone() {
            Subject::Flag(id) => Fact::Flag { id, value: is },
            Subject::Item(id) => Fact::Item { id, value },
            Subject::Stat(id) => Fact::Stat { id, value },
            Subject::Faction(id) => Fact::Faction { id, value },
            Subject::NpcStatus(id) => {
                let all = [NpcStatus::Alive, NpcStatus::Dead, NpcStatus::Missing];
                let value = all.into_iter().find(|&s| npc_status_value(s) == value);
                let value = value.expect("a status within its limits");
                Fact::NpcStatus { id, value }
            }
            Subject::NpcArea(id) => {
                let area = usize::try_from(value).ok();
                let value = area.map(|area| world.areas[area].id.clone());
                Fact::NpcArea { id, value }
            }
            Subject::AreaUnlocked(id) => Fact::AreaUnlocked { id, value: is },
            Subject::QuestStatus(id) => {
                let all = [
                    QuestStatus::NotStarted,
                    QuestStatus::Active,
                    QuestStatus::Completed,
                    QuestStatus::Failed,
                ];
                let value = all.into_iter().find(|&s| quest_status_value(s) == value);
                let value = value.expect("a status within its limits");
                Fact::QuestStatus { id, value }
            }
            Subject::QuestStage(id) => {
                let quest = world.quests.iter().find(|quest| quest.id == id);
                let stages = &quest.expect("a quest in the project").stages;
                let value = stages[value as usize].id.clone();
                Fact::QuestStage { id, value }
            }
            Subject::QuestExpired(id) => Fact::QuestExpired { id, value: is },
            Subject::Day => Fact::Day { value },
            Subject::ScenePlayed(id) => Fact::ScenePlayed { id, value },
            Subject::OptionPicked(_) => return None,
            Subject::SceneExpired(id) => Fact::SceneExpired { id, value: is },
        })
    }
}
