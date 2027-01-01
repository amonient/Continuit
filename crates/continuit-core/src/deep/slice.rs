//! Working out which parts of a story can affect each other.
//!
//! Scenes joined by links form a group. A player only gets from one group to
//! another through free roam, so a group matters to another only if it changes
//! something the other reads. Searching one group together with everything that
//! can affect it, and nothing else, gives exactly the answers a search of the
//! whole story would.

use crate::checks::visit_tests;
use crate::story::*;
use std::collections::VecDeque;

#[derive(Clone, PartialEq, Eq)]
pub(super) struct BitSet(Vec<u64>);

impl BitSet {
    pub fn new(len: usize) -> Self {
        Self(vec![0; len.div_ceil(64)])
    }

    /// Returns whether it was new.
    pub fn insert(&mut self, i: usize) -> bool {
        let (word, bit) = (&mut self.0[i / 64], 1 << (i % 64));
        let new = *word & bit == 0;
        *word |= bit;
        new
    }

    pub fn contains(&self, i: usize) -> bool {
        self.0[i / 64] & (1 << (i % 64)) != 0
    }

    /// Returns whether anything was added.
    fn add_all(&mut self, other: &Self) -> bool {
        let mut added = false;
        for (word, more) in self.0.iter_mut().zip(&other.0) {
            added |= *more & !*word != 0;
            *word |= more;
        }
        added
    }
}

/// What one scene reads and where it leads.
pub(super) struct SceneFacts {
    /// Read while the scene plays.
    reads: Vec<Var>,
    /// The part of `reads` that decides more than whether a line is shown.
    pub steers: Vec<Var>,
    /// Read to decide whether the player can walk in.
    pub gate: Vec<Var>,
    pub writes: Vec<Var>,
    links: Vec<usize>,
    leaves: bool,
    ends: bool,
}

pub(super) struct Group {
    pub scenes: Vec<usize>,
    /// Whether play can get here other than by a link from inside.
    pub enterable: bool,
    pub ends: bool,
}

pub(super) struct Structure {
    pub groups: Vec<Group>,
    pub group_of: Vec<usize>,
    pub scenes: Vec<SceneFacts>,
    /// Variables that decide another through expiry.
    pub depends_on: Vec<Vec<Var>>,
    /// Groups that change each variable.
    pub changed_by: Vec<Vec<usize>>,
    pub start: usize,
}

/// Part of a story that can be searched by itself.
pub(super) struct Slice {
    pub groups: BitSet,
    /// Scenes the player can walk into.
    pub open: Vec<usize>,
    /// The variables that matter, and how each is packed.
    pub fields: Vec<Field>,
    pub words: usize,
    /// For each scene, the fields that can still be read once play is there.
    pub live_in: Vec<BitSet>,
    pub live_roaming: BitSet,
    pub size: usize,
}

#[derive(Clone, Copy)]
pub(super) struct Field {
    pub var: Var,
    pub min: i32,
    pub word: usize,
    pub shift: u32,
    pub mask: u64,
}

impl Structure {
    /// `start` is the scene a new game opens with.
    pub fn new(story: &Story, start: usize) -> Self {
        let scenes: Vec<_> = (0..story.scenes.len())
            .map(|scene| facts(story, scene))
            .collect();

        let mut group_of = vec![usize::MAX; scenes.len()];
        let mut neighbours = vec![Vec::new(); scenes.len()];
        for (from, scene) in scenes.iter().enumerate() {
            for &to in &scene.links {
                neighbours[from].push(to);
                neighbours[to].push(from);
            }
        }
        let mut groups: Vec<Group> = Vec::new();
        for first in 0..scenes.len() {
            if group_of[first] != usize::MAX {
                continue;
            }
            let group = groups.len();
            group_of[first] = group;
            let mut members = vec![first];
            let mut next = 0;
            while let Some(&scene) = members.get(next) {
                next += 1;
                for &other in &neighbours[scene] {
                    if group_of[other] == usize::MAX {
                        group_of[other] = group;
                        members.push(other);
                    }
                }
            }
            groups.push(Group {
                enterable: members
                    .iter()
                    .any(|&s| s == start || story.scenes[s].open.is_some()),
                ends: members.iter().any(|&s| scenes[s].ends),
                scenes: members,
            });
        }

        let mut depends_on = vec![Vec::new(); story.variables.len()];
        for expiry in &story.expiries {
            visit_tests(&expiry.until, &mut |var, _, _| {
                depends_on[expiry.expired].push(var);
            });
            if let Some(status) = expiry.quest_status {
                depends_on[status].push(expiry.expired);
            }
        }
        let mut changed_by = vec![Vec::new(); story.variables.len()];
        for (index, group) in groups.iter().enumerate().filter(|(_, g)| g.enterable) {
            for &var in group.scenes.iter().flat_map(|&s| &scenes[s].writes) {
                if changed_by[var].last() != Some(&index) {
                    changed_by[var].push(index);
                }
            }
        }
        Self {
            groups,
            group_of,
            scenes,
            depends_on,
            changed_by,
            start,
        }
    }

    /// The given groups, the opening, and everything that can affect them.
    pub fn slice(&self, story: &Story, groups: impl IntoIterator<Item = usize>) -> Slice {
        let mut included = BitSet::new(self.groups.len());
        let mut read = BitSet::new(story.variables.len());
        let mut waiting = Vec::new();
        for group in groups.into_iter().chain([self.group_of[self.start]]) {
            if included.insert(group) {
                waiting.push(group);
            }
        }
        while let Some(group) = waiting.pop() {
            let scenes = self.groups[group].scenes.iter().map(|&s| &self.scenes[s]);
            let mut vars: Vec<Var> = scenes
                .flat_map(|s| s.reads.iter().chain(&s.gate).copied())
                .collect();
            while let Some(var) = vars.pop() {
                if read.insert(var) {
                    vars.extend(&self.depends_on[var]);
                    for &group in &self.changed_by[var] {
                        if included.insert(group) {
                            waiting.push(group);
                        }
                    }
                }
            }
        }

        let (mut word, mut shift) = (0, 0);
        let mut fields = Vec::new();
        for var in (0..story.variables.len()).filter(|&var| read.contains(var)) {
            let Variable { min, max, .. } = story.variables[var];
            let range = (i64::from(max) - i64::from(min)) as u64;
            let bits = u64::BITS - range.leading_zeros();
            if shift + bits > u64::BITS {
                (word, shift) = (word + 1, 0);
            }
            fields.push(Field {
                var,
                min,
                word,
                shift,
                mask: (1 << bits) - 1,
            });
            shift += bits;
        }

        let scenes: Vec<usize> = (0..self.scenes.len())
            .filter(|&s| included.contains(self.group_of[s]))
            .collect();
        let open: Vec<usize> = scenes
            .iter()
            .copied()
            .filter(|&s| story.scenes[s].open.is_some())
            .collect();
        let (live_in, live_roaming) = self.live(story, &scenes, &open, &fields);
        Slice {
            groups: included,
            open,
            words: word + 1,
            size: fields.len() + scenes.len(),
            fields,
            live_in,
            live_roaming,
        }
    }

    /// Which fields can still make a difference, scene by scene.
    fn live(
        &self,
        story: &Story,
        scenes: &[usize],
        open: &[usize],
        fields: &[Field],
    ) -> (Vec<BitSet>, BitSet) {
        let mut field_of = vec![usize::MAX; story.variables.len()];
        for (i, field) in fields.iter().enumerate() {
            field_of[field.var] = i;
        }
        let with_dependencies = |vars: &[Var]| {
            let mut set = BitSet::new(fields.len());
            let mut waiting = vars.to_vec();
            while let Some(var) = waiting.pop() {
                if set.insert(field_of[var]) {
                    waiting.extend(&self.depends_on[var]);
                }
            }
            set
        };

        // Free roam is treated as one more place, which leads to every open
        // scene and is led to by every scene that can be left.
        let roaming = self.scenes.len();
        let mut live = vec![BitSet::new(0); roaming + 1];
        let mut led_from = vec![Vec::new(); roaming + 1];
        for &scene in scenes {
            let facts = &self.scenes[scene];
            live[scene] = with_dependencies(&facts.reads);
            for &to in &facts.links {
                led_from[to].push(scene);
            }
            if facts.leaves {
                led_from[roaming].push(scene);
            }
        }
        live[roaming] = BitSet::new(fields.len());
        for &scene in open {
            live[roaming].add_all(&with_dependencies(&self.scenes[scene].gate));
            led_from[scene].push(roaming);
        }

        let mut waiting: VecDeque<usize> = scenes.iter().copied().chain([roaming]).collect();
        let mut queued = vec![false; roaming + 1];
        waiting.iter().for_each(|&place| queued[place] = true);
        while let Some(place) = waiting.pop_front() {
            queued[place] = false;
            let ahead = live[place].clone();
            for &from in &led_from[place] {
                if live[from].add_all(&ahead) && !queued[from] {
                    queued[from] = true;
                    waiting.push_back(from);
                }
            }
        }
        let live_roaming = live.pop().expect("roaming was added");
        (live, live_roaming)
    }
}

fn facts(story: &Story, index: usize) -> SceneFacts {
    let scene = &story.scenes[index];
    let mut facts = SceneFacts {
        reads: Vec::new(),
        steers: Vec::new(),
        gate: Vec::new(),
        writes: vec![scene.played],
        links: Vec::new(),
        leaves: false,
        ends: false,
    };
    let read = |into: &mut Vec<Var>, condition: &Option<Cond>| {
        if let Some(condition) = condition {
            visit_tests(condition, &mut |var, _, _| into.push(var));
        }
    };

    if let Some(open) = &scene.open {
        read(&mut facts.gate, &open.when);
        facts.gate.extend(open.expired);
        facts.gate.extend(open.area_unlocked);
        if !open.repeatable {
            facts.gate.push(scene.played);
        }
        if let Some(quest) = open.quest {
            let quest = &story.quests[quest];
            facts.gate.push(quest.status);
            facts.gate.extend(quest.expired);
            read(&mut facts.gate, &quest.when);
        }
    }

    let mut destinations = vec![scene.next];
    let mut write = |changes: &[Change]| {
        for Change::Set(var, _) | Change::Add(var, _) in changes {
            facts.writes.push(*var);
        }
    };
    for step in &scene.steps {
        match step {
            Step::Line { when, speaker } => {
                read(&mut facts.reads, when);
                if let Some(speaker) = speaker {
                    facts.reads.push(speaker.status);
                    facts.reads.extend(speaker.area.map(|(var, _)| var));
                }
            }
            Step::Choice(choices)
            | Step::Chance {
                outcomes: choices, ..
            } => {
                if let Step::Chance { when, .. } = step {
                    read(&mut facts.steers, when);
                }
                for choice in choices {
                    read(&mut facts.steers, &choice.when);
                    write(&choice.changes);
                    destinations.push(choice.to);
                }
            }
            Step::Trigger { when, changes } => {
                read(&mut facts.steers, when);
                write(changes);
            }
            Step::Check {
                branches,
                otherwise,
            } => {
                for (when, to) in branches {
                    visit_tests(when, &mut |var, _, _| facts.steers.push(var));
                    destinations.push(*to);
                }
                destinations.push(*otherwise);
            }
        }
    }
    for to in destinations {
        match to {
            Go::Scene(scene) => facts.links.push(scene),
            Go::Leave => facts.leaves = true,
            Go::Ending => facts.ends = true,
            Go::Continue | Go::Undecided | Go::Nowhere => {}
        }
    }
    facts.reads.extend(&facts.steers);
    facts
}
