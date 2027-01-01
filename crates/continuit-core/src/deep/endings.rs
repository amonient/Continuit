//! What finishing each quest means for each ending.

use super::Limits;
use super::search::{Items, Met, Search};
use super::slice::{BitSet, Structure};
use crate::id::{QuestId, SceneId};
use crate::model::*;
use crate::story::*;
use serde::Serialize;

/// A quest that has a say in whether an ending comes. Quests that make no
/// difference to an ending are left out.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct QuestEffect {
    pub quest: QuestId,
    /// The scene that ends the story.
    pub ending: SceneId,
    pub effect: Effect,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Effect {
    /// The ending only comes with the quest completed.
    Needed,
    /// The ending never comes with the quest completed.
    RulesOut,
    /// The ending comes with the quest completed or without, but what the
    /// quest changes is looked at on the way there.
    Affects,
    /// There were too many routes to tell which of these it is.
    NotProven,
}

/// Finds what every quest means for every ending. `story` must be compiled
/// from `project`. The effects of one quest follow each other.
pub fn quest_effects(project: &Project, story: &Story, limits: Limits) -> Vec<QuestEffect> {
    let Some(start) = story.start else {
        return Vec::new();
    };
    let endings: Vec<usize> = (0..story.scenes.len())
        .filter(|&scene| matches!(story.scenes[scene].next, Go::Ending))
        .collect();
    let structure = Structure::new(story, start);
    // Endings that are linked together have the same scenes leading to them.
    let mut leading: Vec<(usize, BitSet)> = Vec::new();
    for group in endings.iter().map(|&scene| structure.group_of[scene]) {
        if !structure.groups[group].entrances.is_empty() && leading.iter().all(|(g, _)| *g != group)
        {
            leading.push((group, structure.leading_to(group)));
        }
    }

    let mut budget = limits.states_in_total;
    let mut found = Vec::new();
    for (index, quest) in project.world.quests.iter().enumerate() {
        let mut own = BitSet::new(story.scenes.len());
        for (scene, source) in project.scenes.values().enumerate() {
            if source.quest.as_ref() == Some(&quest.id) {
                own.insert(scene);
            }
        }
        let status = story.quests[index].status;
        let stage = story.variable(&Subject::QuestStage(quest.id.clone()));
        let changes = structure.changed_by_quest(
            &own,
            [status]
                .into_iter()
                .chain(stage)
                .chain(story.quests[index].expired),
        );
        let has_say: Vec<(usize, bool)> = leading
            .iter()
            .filter_map(|(group, scenes)| {
                let is_looked_at = structure.looks_at(scenes, &changes, &own);
                let is_on_the_way =
                    (0..story.scenes.len()).any(|s| scenes.contains(s) && own.contains(s));
                (is_looked_at || is_on_the_way).then_some((*group, is_looked_at))
            })
            .collect();
        if has_say.is_empty() {
            continue;
        }

        let asked = ask(story, &endings, status);
        let structure = Structure::new(&asked, start);
        let entrances = has_say
            .iter()
            .flat_map(|(group, _)| &structure.groups[*group].entrances);
        let slice = structure.slice(&asked, entrances.copied());
        let items = Items::new(&asked);
        let mut met = Met::new(&asked, &items);
        let search = Search::run(&asked, &items, &slice, &limits, &mut budget, &mut met, &[]);
        let is_complete = search.complete;
        let can_be_completed = met.quests_completed.contains(index);

        for &ending in &endings {
            let group = structure.group_of[ending];
            let Some(&(_, is_looked_at)) = has_say.iter().find(|(g, _)| *g == group) else {
                continue;
            };
            let block = asked.scenes[ending].steps.len() - 1;
            let [with, without] =
                [0, 1].map(|branch| met.items.contains(items.part(ending, block, branch)));
            let effect = match (with, without) {
                (true, true) => is_looked_at.then_some(Effect::Affects),
                _ if !is_complete => Some(Effect::NotProven),
                (false, false) => None,
                (true, false) => Some(Effect::Needed),
                (false, true) if can_be_completed => Some(Effect::RulesOut),
                (false, true) => is_looked_at.then_some(Effect::Affects),
            };
            found.extend(effect.map(|effect| QuestEffect {
                quest: quest.id.clone(),
                ending: story.scene_id(ending).clone(),
                effect,
            }));
        }
    }
    found
}

/// The same story, with a check just before each ending that tells whether a
/// quest was completed.
fn ask(story: &Story, endings: &[usize], status: Var) -> Story {
    let mut story = story.clone();
    let completed = quest_status_value(QuestStatus::Completed);
    for &ending in endings {
        let test = |compare| (Cond::Test(status, compare, completed), Go::Continue);
        story.scenes[ending].steps.push(Step::Check {
            branches: vec![test(Compare::Equal), test(Compare::NotEqual)],
            otherwise: Go::Continue,
        });
    }
    story
}

impl Structure {
    /// The scenes that have a say in whether play gets through a group: those
    /// in it, any that visit it, the opening, and any that change something these look at to
    /// decide where play goes or what else changes.
    fn leading_to(&self, group: usize) -> BitSet {
        let mut scenes = BitSet::new(self.scenes.len());
        let mut read = BitSet::new(self.depends_on.len());
        let mut waiting = self.groups[group].entrances.clone();
        waiting.push(self.group_of[self.start]);
        while let Some(group) = waiting.pop() {
            let within = self.groups[group].with_visits.iter();
            for &scene in within.flat_map(|&g| &self.groups[g].scenes) {
                if !scenes.insert(scene) {
                    continue;
                }
                self.each_steering(scene, &mut read, &mut |var| {
                    waiting.extend(&self.changed_by[var]);
                });
            }
        }
        scenes
    }

    /// Everything that a quest's own scenes change, and what is remembered
    /// about the quest itself.
    fn changed_by_quest(&self, own: &BitSet, about: impl Iterator<Item = Var>) -> BitSet {
        let mut changes = BitSet::new(self.depends_on.len());
        let written = (0..self.scenes.len())
            .filter(|&scene| own.contains(scene))
            .flat_map(|scene| self.scenes[scene].writes.iter().copied());
        for var in written.chain(about) {
            changes.insert(var);
        }
        changes
    }

    /// Whether any of these scenes, other than the quest's own, looks at
    /// something that the quest changes.
    fn looks_at(&self, scenes: &BitSet, changes: &BitSet, own: &BitSet) -> bool {
        let mut read = BitSet::new(self.depends_on.len());
        let mut found = false;
        for scene in 0..self.scenes.len() {
            if scenes.contains(scene) && !own.contains(scene) {
                self.each_steering(scene, &mut read, &mut |var| found |= changes.contains(var));
            }
        }
        found
    }

    /// Visits everything a scene looks at to decide where play goes, unless it
    /// was visited before.
    fn each_steering(&self, scene: usize, visited: &mut BitSet, visit: &mut impl FnMut(Var)) {
        let facts = &self.scenes[scene];
        let mut vars: Vec<Var> = facts.steers.iter().chain(&facts.gate).copied().collect();
        while let Some(var) = vars.pop() {
            if visited.insert(var) {
                visit(var);
                vars.extend(&self.depends_on[var]);
            }
        }
    }
}
