//! Words that are different each time they are shown, and those that the player
//! typed.
//!
//! They decide nothing, so the checks never see them. Each playthrough has its
//! own, and the same seed and moves always give the same words.

use crate::id::{AnswerId, WordingId};
use crate::model::*;
use crate::text::{self, Shown};
use std::collections::BTreeMap;

#[derive(Clone)]
pub struct Variety {
    /// The place of the case that each wording is at. Always 0 for wordings that
    /// depend on conditions.
    at: Vec<usize>,
    dice: u32,
    /// What the player typed, where the story remembers it.
    pub answers: BTreeMap<AnswerId, String>,
}

impl Variety {
    pub fn new(project: &Project, seed: u32) -> Self {
        let mut made = Self {
            at: vec![0; project.world.wordings.len()],
            dice: seed,
            answers: BTreeMap::new(),
        };
        for (index, wording) in project.world.wordings.iter().enumerate() {
            if wording.varies == Some(Varies::Random) && wording.cases.len() > 1 {
                made.at[index] = made.roll(wording.cases.len());
            }
        }
        made
    }

    /// The case that a wording is at, unless that depends on conditions.
    pub fn case_of(&self, project: &Project, wording: usize) -> Option<usize> {
        project.world.wordings[wording]
            .varies
            .map(|_| self.at[wording])
    }

    /// Goes on with every wording in these texts, once the player has seen them.
    pub fn go_on<'a>(&mut self, project: &Project, texts: impl IntoIterator<Item = &'a String>) {
        let shown: Vec<WordingId> = (texts.into_iter())
            .flat_map(|text| text::shown(text))
            .filter_map(|shown| match shown {
                Shown::Wording(id) => Some(id),
                _ => None,
            })
            .collect();
        for (index, wording) in project.world.wordings.iter().enumerate() {
            let count = wording.cases.len();
            let Some(varies) = wording.varies else {
                continue;
            };
            if count < 2 || !shown.contains(&wording.id) {
                continue;
            }
            let at = self.at[index];
            self.at[index] = match varies {
                Varies::InOrder => (at + 1).min(count - 1),
                Varies::Around => (at + 1) % count,
                // With only two, never the same twice would be taking turns.
                Varies::Random if count == 2 => self.roll(2),
                Varies::Random => (at + 1 + self.roll(count - 1)) % count,
            };
        }
    }

    /// The players in `unity` and `godot` have to get the same numbers.
    fn roll(&mut self, among: usize) -> usize {
        self.dice = self
            .dice
            .wrapping_mul(1_664_525)
            .wrapping_add(1_013_904_223);
        // The lower bits repeat too soon.
        (self.dice >> 16) as usize % among
    }
}
