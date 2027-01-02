//! A project prepared for playing and checking.
//!
//! Every fact a story can remember becomes one numbered variable, every
//! condition a test on variables, and every effect a change to one. That gives
//! the rules in [`crate::play`] very little to know about, and makes states
//! small and quick to compare.
//!
//! Drafts still compile. A condition about something that does not exist never
//! holds, an effect on it does nothing, and a link to it leads nowhere. Each of
//! these is listed in [`Story::faults`].

use crate::id::*;
use crate::model::*;
use crate::text::{self, Shown};
use std::collections::{HashMap, HashSet};

/// Position of a variable in a state.
pub(crate) type Var = usize;

/// What a variable remembers.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Subject {
    /// 0 or 1.
    Flag(FlagId),
    /// How many the player holds.
    Item(ItemId),
    Stat(StatId),
    Faction(FactionId),
    /// See [`npc_status_value`].
    NpcStatus(NpcId),
    /// Position in the project's area list, or -1 for nowhere.
    NpcArea(NpcId),
    /// 0 or 1.
    AreaUnlocked(AreaId),
    /// See [`quest_status_value`].
    QuestStatus(QuestId),
    /// Position in the quest's stage list.
    QuestStage(QuestId),
    /// 0 or 1. Set once a quest's `until` has held.
    QuestExpired(QuestId),
    Day,
    /// How often the player left the scene. Stops just past the highest number
    /// that the story asks about, which is mostly 1, since more makes no difference.
    ScenePlayed(SceneId),
    /// 0 or 1. Only for options that go away once they are picked.
    OptionPicked(OptionId),
    /// 0 or 1. Set once a scene's `until` has held.
    SceneExpired(SceneId),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Variable {
    pub subject: Subject,
    pub min: i32,
    pub start: i32,
    pub max: i32,
}

/// Something in the project that cannot mean what the author intended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Fault {
    pub place: Place,
    pub kind: FaultKind,
}

/// The part of a project that something is about.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Place {
    Settings,
    Quest(QuestId),
    Npc(NpcId),
    Item(ItemId),
    Faction(FactionId),
    Stat(StatId),
    Area(AreaId),
    Flag(FlagId),
    Rule(RuleId),
    Wording(WordingId),
    Case(WordingId, CaseId),
    Answer(AnswerId),
    Scene(SceneId),
    Block(SceneId, BlockId),
    Option(SceneId, BlockId, OptionId),
    Branch(SceneId, BlockId, BranchId),
    Outcome(SceneId, BlockId, OutcomeId),
}

impl Place {
    /// The ID of the thing itself, or `settings`.
    pub fn id(&self) -> &str {
        match self {
            Self::Settings => "settings",
            Self::Quest(id) => id.as_str(),
            Self::Npc(id) => id.as_str(),
            Self::Item(id) => id.as_str(),
            Self::Faction(id) => id.as_str(),
            Self::Stat(id) => id.as_str(),
            Self::Area(id) => id.as_str(),
            Self::Flag(id) => id.as_str(),
            Self::Rule(id) => id.as_str(),
            Self::Wording(id) => id.as_str(),
            Self::Case(_, id) => id.as_str(),
            Self::Answer(id) => id.as_str(),
            Self::Scene(id) => id.as_str(),
            Self::Block(_, id) => id.as_str(),
            Self::Option(_, _, id) => id.as_str(),
            Self::Branch(_, _, id) => id.as_str(),
            Self::Outcome(_, _, id) => id.as_str(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FaultKind {
    /// Refers to an ID that is not in the project.
    Missing(String),
    /// The start value is outside the limits, or the limits are crossed.
    Limits,
    /// Uses days, but the project has no day counter.
    NoDayCounter,
    /// A text has something in braces that a story cannot show.
    UnknownValue(String),
}

#[derive(Debug, Clone)]
pub(crate) enum Cond {
    Never,
    Test(Var, Compare, i32),
    All(Vec<Cond>),
    Any(Vec<Cond>),
    AtLeast(u32, Vec<Cond>),
    Not(Box<Cond>),
}

#[derive(Debug, Clone, Copy)]
pub(crate) enum Change {
    Set(Var, i32),
    /// Stops at the variable's limits.
    Add(Var, i32),
}

#[derive(Debug, Clone, Copy)]
pub(crate) enum Go {
    /// Not decided yet.
    Undecided,
    /// To a scene that does not exist.
    Nowhere,
    Scene(usize),
    Continue,
    Leave,
    /// Back to the scene that is waiting, or else to free roam.
    Return,
    Ending,
}

#[derive(Debug, Clone)]
pub(crate) struct Speaker {
    pub status: Var,
    /// The variable holding where they are, and where they need to be.
    pub area: Option<(Var, i32)>,
}

#[derive(Debug, Clone)]
pub(crate) struct Choice {
    pub when: Option<Cond>,
    pub changes: Vec<Change>,
    pub to: Go,
}

#[derive(Debug, Clone)]
pub(crate) enum Step {
    Line {
        when: Option<Cond>,
        /// Set when this line needs its speaker to be around.
        speaker: Option<Speaker>,
    },
    Choice(Vec<Choice>),
    Trigger {
        when: Option<Cond>,
        changes: Vec<Change>,
    },
    Check {
        branches: Vec<(Cond, Go)>,
        otherwise: Go,
    },
    /// Like a choice, but nobody gets to pick.
    Chance {
        when: Option<Cond>,
        /// How likely each is makes no difference to what can happen.
        outcomes: Vec<Choice>,
    },
    /// Plays another scene before going on.
    Visit {
        when: Option<Cond>,
        to: Go,
    },
}

#[derive(Debug, Clone)]
pub(crate) struct CompiledScene {
    pub played: Var,
    /// `None` when the scene is only reached by links.
    pub open: Option<Open>,
    pub steps: Vec<Step>,
    pub next: Go,
    /// Whether the links from here can get to one that returns.
    pub can_return: bool,
}

impl CompiledScene {
    /// Where play can go from here, other than to visit a scene.
    pub fn exits(&self) -> impl Iterator<Item = Go> {
        let in_steps = self.steps.iter().flat_map(|step| -> Vec<Go> {
            match step {
                Step::Choice(choices)
                | Step::Chance {
                    outcomes: choices, ..
                } => choices.iter().map(|c| c.to).collect(),
                Step::Check {
                    branches,
                    otherwise,
                } => (branches.iter().map(|b| b.1)).chain([*otherwise]).collect(),
                Step::Line { .. } | Step::Trigger { .. } | Step::Visit { .. } => Vec::new(),
            }
        });
        in_steps.chain([self.next])
    }
}

#[derive(Debug, Clone)]
pub(crate) struct Open {
    pub when: Option<Cond>,
    pub expired: Option<Var>,
    pub area_unlocked: Option<Var>,
    pub quest: Option<usize>,
    pub repeatable: bool,
}

#[derive(Debug, Clone)]
pub(crate) struct CompiledQuest {
    pub status: Var,
    pub when: Option<Cond>,
    pub expired: Option<Var>,
}

/// Sets `expired` for good once `until` holds.
#[derive(Debug, Clone)]
pub(crate) struct Expiry {
    pub until: Cond,
    pub expired: Var,
    /// The status of the quest that expires, if it is a quest.
    pub quest_status: Option<Var>,
}

#[derive(Debug, Clone)]
pub(crate) struct CompiledRule {
    pub id: RuleId,
    pub must: Must,
    pub at: Where,
    pub when: Cond,
}

/// Where a rule looks. An ending can be any of them.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Where {
    Anytime,
    Scene(usize),
    Ending(Option<usize>),
}

#[derive(Debug, Clone)]
pub struct Story {
    pub(crate) variables: Vec<Variable>,
    pub(crate) scene_ids: Vec<SceneId>,
    pub(crate) scenes: Vec<CompiledScene>,
    pub(crate) quests: Vec<CompiledQuest>,
    pub(crate) expiries: Vec<Expiry>,
    /// As many as the project has. `None` for one that refers to something
    /// that does not exist, since half a rule would say something else.
    pub(crate) rules: Vec<Option<CompiledRule>>,
    /// When each case of each wording is what it says. Empty for those that vary by
    /// themselves.
    pub(crate) wordings: Vec<Vec<Cond>>,
    pub(crate) start: Option<usize>,
    /// Variables that the player gets to see in a text.
    pub(crate) shown: HashSet<Var>,
    lookup: HashMap<Subject, Var>,
    faults: Vec<Fault>,
}

impl Story {
    pub fn new(project: &Project) -> Self {
        Compiler::new(project).compile()
    }

    /// Everything a state remembers, in the order of its values.
    pub fn variables(&self) -> &[Variable] {
        &self.variables
    }

    pub fn variable(&self, subject: &Subject) -> Option<usize> {
        self.lookup.get(subject).copied()
    }

    pub fn faults(&self) -> &[Fault] {
        &self.faults
    }

    pub fn scene_id(&self, scene: usize) -> &SceneId {
        &self.scene_ids[scene]
    }
}

pub fn npc_status_value(status: NpcStatus) -> i32 {
    match status {
        NpcStatus::Alive => 0,
        NpcStatus::Dead => 1,
        NpcStatus::Missing => 2,
    }
}

pub fn quest_status_value(status: QuestStatus) -> i32 {
    match status {
        QuestStatus::NotStarted => 0,
        QuestStatus::Active => 1,
        QuestStatus::Completed => 2,
        QuestStatus::Failed => 3,
    }
}

struct Compiler<'a> {
    project: &'a Project,
    variables: Vec<Variable>,
    lookup: HashMap<Subject, Var>,
    scene_index: HashMap<&'a SceneId, usize>,
    quest_index: HashMap<&'a QuestId, usize>,
    area_index: HashMap<&'a AreaId, usize>,
    shown: HashSet<Var>,
    faults: Vec<Fault>,
    /// What is being compiled, for reporting faults.
    place: Place,
}

impl<'a> Compiler<'a> {
    fn new(project: &'a Project) -> Self {
        let world = &project.world;
        Self {
            project,
            variables: Vec::new(),
            lookup: HashMap::new(),
            scene_index: index(project.scenes.keys()),
            quest_index: index(world.quests.iter().map(|q| &q.id)),
            area_index: index(world.areas.iter().map(|a| &a.id)),
            shown: HashSet::new(),
            faults: Vec::new(),
            place: Place::Settings,
        }
    }

    fn compile(mut self) -> Story {
        self.declare_variables();
        let project = self.project;

        self.place = Place::Settings;
        let start = project.settings.start.as_ref();
        let start = start.and_then(|id| self.scene(id));

        let mut expiries = Vec::new();
        let mut quests = Vec::new();
        for quest in &project.world.quests {
            self.place = Place::Quest(quest.id.clone());
            let status = self.lookup[&Subject::QuestStatus(quest.id.clone())];
            let expired = Subject::QuestExpired(quest.id.clone());
            quests.push(CompiledQuest {
                status,
                when: self.optional_condition(&quest.availability.when),
                expired: self.expiry(&quest.availability, expired, Some(status), &mut expiries),
            });
        }

        let mut scenes = Vec::new();
        for (id, scene) in &project.scenes {
            self.place = Place::Scene(id.clone());
            let area = scene.area.as_ref().and_then(|area| self.area(area));
            let quest = scene.quest.as_ref().and_then(|quest| self.quest(quest));
            if let Some(chapter) = &scene.chapter
                && !project.world.chapters.iter().any(|c| c.id == *chapter)
            {
                self.missing(chapter.as_str());
            }
            let open = scene.open.as_ref().map(|open| Open {
                when: self.optional_condition(&open.when),
                expired: self.expiry(open, Subject::SceneExpired(id.clone()), None, &mut expiries),
                area_unlocked: area.map(|area| {
                    let id = project.world.areas[area].id.clone();
                    self.lookup[&Subject::AreaUnlocked(id)]
                }),
                quest,
                repeatable: scene.repeatable,
            });
            let next = match &scene.next {
                Next::Unset => Go::Undecided,
                Next::Scene(id) => self.link(id),
                Next::Leave => Go::Leave,
                Next::Return => Go::Return,
                Next::Ending => Go::Ending,
            };
            let steps = scene
                .blocks
                .iter()
                .map(|block| self.block(id, scene, area, block))
                .collect();
            scenes.push(CompiledScene {
                played: self.lookup[&Subject::ScenePlayed(id.clone())],
                open,
                steps,
                next,
                can_return: false,
            });
        }
        find_returning(&mut scenes);
        let rules = project.world.rules.iter().map(|r| self.rule(r)).collect();
        let wordings = (project.world.wordings.iter())
            .map(|w| self.wording(w))
            .collect();

        Story {
            variables: self.variables,
            lookup: self.lookup,
            scene_ids: project.scenes.keys().cloned().collect(),
            scenes,
            quests,
            expiries,
            rules,
            wordings,
            start,
            shown: self.shown,
            faults: self.faults,
        }
    }

    fn rule(&mut self, rule: &Rule) -> Option<CompiledRule> {
        self.place = Place::Rule(rule.id.clone());
        let before = self.faults.len();
        let when = self.condition(&rule.when);
        let at = match &rule.at {
            RulePlace::Anytime => Where::Anytime,
            RulePlace::Scene(id) => Where::Scene(self.scene(id)?),
            RulePlace::Endings => Where::Ending(None),
            RulePlace::Ending(id) => Where::Ending(Some(self.scene(id)?)),
        };
        (self.faults.len() == before).then(|| CompiledRule {
            id: rule.id.clone(),
            must: rule.must,
            at,
            when,
        })
    }

    fn wording(&mut self, wording: &Wording) -> Vec<Cond> {
        self.place = Place::Wording(wording.id.clone());
        for text in wording.cases.iter().map(|c| &c.text).chain([&wording.text]) {
            self.text(text, false);
        }
        if wording.varies.is_some() {
            return Vec::new();
        }
        let whens = wording.cases.iter().map(|case| &case.when);
        whens
            .map(|when| match when {
                Some(when) => self.condition(when),
                None => Cond::All(Vec::new()),
            })
            .collect()
    }

    fn declare_variables(&mut self) {
        let project = self.project;
        let world = &project.world;
        for flag in &world.flags {
            self.declare_switch(Subject::Flag(flag.id.clone()), flag.start);
        }
        for item in &world.items {
            self.place = Place::Item(item.id.clone());
            self.declare(
                Subject::Item(item.id.clone()),
                0,
                whole(item.start),
                whole(item.max),
            );
        }
        for stat in &world.stats {
            self.place = Place::Stat(stat.id.clone());
            self.declare(
                Subject::Stat(stat.id.clone()),
                stat.min,
                stat.start,
                stat.max,
            );
        }
        for faction in &world.factions {
            self.place = Place::Faction(faction.id.clone());
            let subject = Subject::Faction(faction.id.clone());
            self.declare(subject, faction.min, faction.start, faction.max);
        }
        for area in &world.areas {
            self.declare_switch(Subject::AreaUnlocked(area.id.clone()), area.unlocked);
        }
        for npc in &world.npcs {
            self.place = Place::Npc(npc.id.clone());
            let area = npc.area.as_ref().and_then(|area| self.area(area));
            self.declare(
                Subject::NpcStatus(npc.id.clone()),
                0,
                npc_status_value(npc.status),
                2,
            );
            self.declare(
                Subject::NpcArea(npc.id.clone()),
                -1,
                area.map_or(-1, |area| area as i32),
                world.areas.len() as i32 - 1,
            );
        }
        for quest in &world.quests {
            self.declare(Subject::QuestStatus(quest.id.clone()), 0, 0, 3);
            let last_stage = quest.stages.len().saturating_sub(1) as i32;
            self.declare(Subject::QuestStage(quest.id.clone()), 0, 0, last_stage);
            if quest.availability.until.is_some() {
                self.declare_switch(Subject::QuestExpired(quest.id.clone()), false);
            }
        }
        self.place = Place::Settings;
        let last_day = project.settings.last_day.map_or(1, whole);
        self.declare(Subject::Day, 1, 1, last_day);
        for (id, scene) in &project.scenes {
            self.declare_switch(Subject::ScenePlayed(id.clone()), false);
            if scene.open.as_ref().is_some_and(|open| open.until.is_some()) {
                self.declare_switch(Subject::SceneExpired(id.clone()), false);
            }
            for block in &scene.blocks {
                if let Block::Choice { options, .. } = block {
                    for option in options.iter().filter(|option| option.once) {
                        self.declare_switch(Subject::OptionPicked(option.id.clone()), false);
                    }
                }
            }
        }
    }

    fn declare_switch(&mut self, subject: Subject, on: bool) {
        self.declare(subject, 0, on.into(), 1);
    }

    fn declare(&mut self, subject: Subject, min: i32, start: i32, max: i32) {
        if !(min..=max).contains(&start) {
            self.fault(FaultKind::Limits);
        }
        // Repair crossed limits so that the rest of the story still plays.
        let max = max.max(min);
        self.lookup.insert(subject.clone(), self.variables.len());
        self.variables.push(Variable {
            subject,
            min,
            start: start.clamp(min, max),
            max,
        });
    }

    fn block(
        &mut self,
        scene_id: &SceneId,
        scene: &Scene,
        area: Option<usize>,
        block: &Block,
    ) -> Step {
        let (Block::Dialogue { id, .. }
        | Block::Choice { id, .. }
        | Block::Trigger { id, .. }
        | Block::Check { id, .. }
        | Block::Chance { id, .. }
        | Block::Visit { id, .. }) = block;
        let here = Place::Block(scene_id.clone(), id.clone());
        self.place = here.clone();

        match block {
            Block::Dialogue {
                speaker,
                when,
                presence,
                text,
                ..
            } => {
                self.text(text, true);
                Step::Line {
                    when: self.optional_condition(when),
                    speaker: match speaker {
                        crate::model::Speaker::Npc(npc) => {
                            self.speaker(npc, presence.unwrap_or(scene.presence), area)
                        }
                        _ => None,
                    },
                }
            }
            Block::Choice {
                options,
                prompt,
                keep,
                time_limit,
                ..
            } => Step::Choice({
                self.text(prompt, true);
                if let Some(id) = keep {
                    self.answer(id);
                }
                if let Some(TimeLimit { option, .. }) = time_limit
                    && !options.iter().any(|o| o.id == *option)
                {
                    self.missing(option.as_str());
                }
                options
                    .iter()
                    .map(|option| {
                        self.place = Place::Option(scene_id.clone(), id.clone(), option.id.clone());
                        self.text(&option.text, true);
                        let mut when = self.optional_condition(&option.when);
                        let mut changes = self.effects(&option.effects);
                        if option.once {
                            let picked = self.lookup[&Subject::OptionPicked(option.id.clone())];
                            let is_left = Cond::Test(picked, Compare::Equal, 0);
                            when = Some(match when {
                                Some(when) => Cond::All(vec![is_left, when]),
                                None => is_left,
                            });
                            changes.insert(0, Change::Set(picked, 1));
                        }
                        Choice {
                            when,
                            changes,
                            to: self.destination(&option.to),
                        }
                    })
                    .collect()
            }),
            Block::Trigger { when, effects, .. } => Step::Trigger {
                when: self.optional_condition(when),
                changes: self.effects(effects),
            },
            Block::Check {
                branches,
                otherwise,
                ..
            } => Step::Check {
                branches: branches
                    .iter()
                    .map(|b| {
                        self.place = Place::Branch(scene_id.clone(), id.clone(), b.id.clone());
                        (self.condition(&b.when), self.destination(&b.to))
                    })
                    .collect(),
                otherwise: {
                    self.place = here;
                    self.destination(otherwise)
                },
            },
            Block::Chance { when, outcomes, .. } => Step::Chance {
                when: self.optional_condition(when),
                outcomes: outcomes
                    .iter()
                    .map(|o| {
                        self.place = Place::Outcome(scene_id.clone(), id.clone(), o.id.clone());
                        Choice {
                            when: None,
                            changes: self.effects(&o.effects),
                            to: self.destination(&o.to),
                        }
                    })
                    .collect(),
            },
            Block::Visit { when, scene, .. } => Step::Visit {
                when: self.optional_condition(when),
                to: scene.as_ref().map_or(Go::Undecided, |id| self.link(id)),
            },
        }
    }

    /// Finds the values that a text shows. Only the script can have wordings in
    /// it, so that none ever leads back to itself.
    fn text(&mut self, text: &str, is_script: bool) {
        for shown in text::shown(text) {
            let var = match shown {
                Shown::Player => continue,
                Shown::Day => self.day(),
                Shown::Item(id) => self.var(Subject::Item(id.clone()), id.as_str()),
                Shown::Stat(id) => self.var(Subject::Stat(id.clone()), id.as_str()),
                Shown::Faction(id) => self.var(Subject::Faction(id.clone()), id.as_str()),
                Shown::Wording(id) if is_script => {
                    if !self.project.world.wordings.iter().any(|w| w.id == id) {
                        self.missing(id.as_str());
                    }
                    continue;
                }
                Shown::Wording(id) => {
                    self.fault(FaultKind::UnknownValue(id.to_string()));
                    continue;
                }
                Shown::Answer(id) => {
                    self.answer(&id);
                    continue;
                }
                Shown::Unknown(name) => {
                    self.fault(FaultKind::UnknownValue(name));
                    continue;
                }
            };
            self.shown.extend(var);
        }
    }

    fn answer(&mut self, id: &AnswerId) {
        if !self.project.world.answers.iter().any(|a| a.id == *id) {
            self.missing(id.as_str());
        }
    }

    fn speaker(&mut self, npc: &NpcId, presence: Presence, area: Option<usize>) -> Option<Speaker> {
        let status = self.var(Subject::NpcStatus(npc.clone()), npc.as_str())?;
        let whereabouts = self.lookup[&Subject::NpcArea(npc.clone())];
        match presence {
            Presence::Here => Some(Speaker {
                status,
                area: area.map(|area| (whereabouts, area as i32)),
            }),
            Presence::Remote => Some(Speaker { status, area: None }),
            Presence::Flashback => None,
        }
    }

    fn expiry(
        &mut self,
        availability: &Availability,
        expired: Subject,
        quest_status: Option<Var>,
        expiries: &mut Vec<Expiry>,
    ) -> Option<Var> {
        let until = self.condition(availability.until.as_ref()?);
        let expired = self.lookup[&expired];
        expiries.push(Expiry {
            until,
            expired,
            quest_status,
        });
        Some(expired)
    }

    fn destination(&mut self, to: &Destination) -> Go {
        match to {
            Destination::Unset => Go::Undecided,
            Destination::Scene(id) => self.link(id),
            Destination::Continue => Go::Continue,
            Destination::Leave => Go::Leave,
            Destination::Return => Go::Return,
        }
    }

    fn link(&mut self, id: &SceneId) -> Go {
        self.scene(id).map_or(Go::Nowhere, Go::Scene)
    }

    fn effects(&mut self, effects: &[Effect]) -> Vec<Change> {
        let mut changes = Vec::new();
        for effect in effects {
            self.effect(effect, &mut changes);
        }
        changes
    }

    /// Adds nothing when the effect is on something that does not exist.
    fn effect(&mut self, effect: &Effect, changes: &mut Vec<Change>) -> Option<()> {
        let change = match effect {
            Effect::SetFlag { flag, value } => {
                let var = self.var(Subject::Flag(flag.clone()), flag.as_str())?;
                Change::Set(var, (*value).into())
            }
            Effect::GiveItem { item, count } => {
                let var = self.var(Subject::Item(item.clone()), item.as_str())?;
                Change::Add(var, whole(*count))
            }
            Effect::TakeItem { item, count } => {
                let var = self.var(Subject::Item(item.clone()), item.as_str())?;
                Change::Add(var, -whole(*count))
            }
            Effect::AdjustStat { stat, by } => {
                let var = self.var(Subject::Stat(stat.clone()), stat.as_str())?;
                Change::Add(var, *by)
            }
            Effect::AdjustFaction { faction, by } => {
                let var = self.var(Subject::Faction(faction.clone()), faction.as_str())?;
                Change::Add(var, *by)
            }
            Effect::MoveNpc { npc, to } => {
                let var = self.var(Subject::NpcArea(npc.clone()), npc.as_str())?;
                let area = match to {
                    Some(area) => self.area(area)? as i32,
                    None => -1,
                };
                Change::Set(var, area)
            }
            Effect::SetNpcStatus { npc, status } => {
                let var = self.var(Subject::NpcStatus(npc.clone()), npc.as_str())?;
                Change::Set(var, npc_status_value(*status))
            }
            Effect::SetAreaUnlocked { area, unlocked } => {
                let var = self.var(Subject::AreaUnlocked(area.clone()), area.as_str())?;
                Change::Set(var, (*unlocked).into())
            }
            Effect::SetQuestStatus { quest, status } => {
                let var = self.var(Subject::QuestStatus(quest.clone()), quest.as_str())?;
                Change::Set(var, quest_status_value(*status))
            }
            Effect::SetQuestStage { quest, stage } => {
                let (status, var, stage) = self.stage(quest, stage)?;
                let active = quest_status_value(QuestStatus::Active);
                changes.push(Change::Set(status, active));
                Change::Set(var, stage)
            }
            Effect::AdvanceDay { by } => Change::Add(self.day()?, whole(*by)),
        };
        changes.push(change);
        Some(())
    }

    fn optional_condition(&mut self, condition: &Option<Condition>) -> Option<Cond> {
        condition.as_ref().map(|c| self.condition(c))
    }

    fn condition(&mut self, condition: &Condition) -> Cond {
        self.try_condition(condition).unwrap_or(Cond::Never)
    }

    fn try_condition(&mut self, condition: &Condition) -> Option<Cond> {
        use Compare::Equal;
        let mut group = |of: &[Condition]| of.iter().map(|c| self.condition(c)).collect();
        Some(match condition {
            Condition::All { of } => Cond::All(group(of)),
            Condition::Any { of } => Cond::Any(group(of)),
            Condition::AtLeast { count, of } => Cond::AtLeast(*count, group(of)),
            Condition::Not { of } => Cond::Not(Box::new(self.condition(of))),
            Condition::Flag { flag, is } => {
                let var = self.var(Subject::Flag(flag.clone()), flag.as_str())?;
                Cond::Test(var, Equal, (*is).into())
            }
            Condition::Item {
                item,
                compare,
                value,
            } => {
                let var = self.var(Subject::Item(item.clone()), item.as_str())?;
                Cond::Test(var, *compare, whole(*value))
            }
            Condition::Stat {
                stat,
                compare,
                value,
            } => {
                let var = self.var(Subject::Stat(stat.clone()), stat.as_str())?;
                Cond::Test(var, *compare, *value)
            }
            Condition::Faction {
                faction,
                compare,
                value,
            } => {
                let var = self.var(Subject::Faction(faction.clone()), faction.as_str())?;
                Cond::Test(var, *compare, *value)
            }
            Condition::NpcStatus { npc, is } => {
                let var = self.var(Subject::NpcStatus(npc.clone()), npc.as_str())?;
                Cond::Test(var, Equal, npc_status_value(*is))
            }
            Condition::NpcIn { npc, area } => {
                let var = self.var(Subject::NpcArea(npc.clone()), npc.as_str())?;
                Cond::Test(var, Equal, self.area(area)? as i32)
            }
            Condition::AreaUnlocked { area, is } => {
                let var = self.var(Subject::AreaUnlocked(area.clone()), area.as_str())?;
                Cond::Test(var, Equal, (*is).into())
            }
            Condition::QuestStatus { quest, is } => {
                let var = self.var(Subject::QuestStatus(quest.clone()), quest.as_str())?;
                Cond::Test(var, Equal, quest_status_value(*is))
            }
            Condition::QuestStage {
                quest,
                compare,
                stage,
            } => {
                let (status, var, stage) = self.stage(quest, stage)?;
                let active = quest_status_value(QuestStatus::Active);
                Cond::All(vec![
                    Cond::Test(status, Equal, active),
                    Cond::Test(var, *compare, stage),
                ])
            }
            Condition::Day { compare, value } => Cond::Test(self.day()?, *compare, whole(*value)),
            Condition::ScenePlayed { scene, is } => {
                let var = self.var(Subject::ScenePlayed(scene.clone()), scene.as_str())?;
                let compare = if *is { Compare::NotEqual } else { Equal };
                Cond::Test(var, compare, 0)
            }
            Condition::TimesPlayed {
                scene,
                compare,
                value,
            } => {
                let var = self.var(Subject::ScenePlayed(scene.clone()), scene.as_str())?;
                let value = whole(*value);
                let max = &mut self.variables[var].max;
                *max = (*max).max(enough(*compare, value));
                Cond::Test(var, *compare, value)
            }
        })
    }

    fn fault(&mut self, kind: FaultKind) {
        self.faults.push(Fault {
            place: self.place.clone(),
            kind,
        });
    }

    fn missing(&mut self, id: &str) {
        self.fault(FaultKind::Missing(id.into()));
    }

    fn var(&mut self, subject: Subject, id: &str) -> Option<Var> {
        let var = self.lookup.get(&subject).copied();
        if var.is_none() {
            self.missing(id);
        }
        var
    }

    fn day(&mut self) -> Option<Var> {
        if self.project.settings.last_day.is_none() {
            self.fault(FaultKind::NoDayCounter);
            return None;
        }
        Some(self.lookup[&Subject::Day])
    }

    fn scene(&mut self, id: &SceneId) -> Option<usize> {
        let found = self.scene_index.get(id).copied();
        if found.is_none() {
            self.missing(id.as_str());
        }
        found
    }

    fn area(&mut self, id: &AreaId) -> Option<usize> {
        let found = self.area_index.get(id).copied();
        if found.is_none() {
            self.missing(id.as_str());
        }
        found
    }

    fn quest(&mut self, id: &QuestId) -> Option<usize> {
        let found = self.quest_index.get(id).copied();
        if found.is_none() {
            self.missing(id.as_str());
        }
        found
    }

    /// The quest's status and stage variables, and the stage's position.
    fn stage(&mut self, quest: &QuestId, stage: &StageId) -> Option<(Var, Var, i32)> {
        let index = self.quest(quest)?;
        let stages = &self.project.world.quests[index].stages;
        let Some(position) = stages.iter().position(|s| s.id == *stage) else {
            self.missing(stage.as_str());
            return None;
        };
        Some((
            self.lookup[&Subject::QuestStatus(quest.clone())],
            self.lookup[&Subject::QuestStage(quest.clone())],
            position as i32,
        ))
    }
}

fn find_returning(scenes: &mut [CompiledScene]) {
    let mut led_from = vec![Vec::new(); scenes.len()];
    let mut found = Vec::new();
    for (from, scene) in scenes.iter().enumerate() {
        for to in scene.exits() {
            match to {
                Go::Return => found.push(from),
                Go::Scene(to) => led_from[to].push(from),
                _ => {}
            }
        }
    }
    while let Some(scene) = found.pop() {
        if !std::mem::replace(&mut scenes[scene].can_return, true) {
            found.extend(&led_from[scene]);
        }
    }
}

fn index<'a, T: Eq + std::hash::Hash>(ids: impl Iterator<Item = &'a T>) -> HashMap<&'a T, usize> {
    ids.enumerate().map(|(i, id)| (id, i)).collect()
}

/// Counts beyond two billion are treated as two billion.
/// How far to count for a comparison to come out right. One further than the
/// number tells "as often" from "more often".
pub(crate) fn enough(compare: Compare, value: i32) -> i32 {
    match compare {
        Compare::AtLeast | Compare::Less => value,
        _ => value.saturating_add(1),
    }
}

fn whole(count: u32) -> i32 {
    i32::try_from(count).unwrap_or(i32::MAX)
}
