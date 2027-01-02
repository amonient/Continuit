//! Working out which parts of a story can affect each other.
//!
//! Scenes joined by links form a group. A player only gets from one group to
//! another by visiting a scene in it, or through free roam. Everything a group
//! visits is searched as a part of it. Any other group matters only if it
//! changes something that is read. Searching one group together with everything
//! that can affect it, and nothing else, gives exactly the answers a search of
//! the whole story would.
//!
//! Visits do not join groups, because many scenes can visit the same one
//! without having anything else to do with each other.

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
    /// Scenes that are played on the way.
    visits: Vec<usize>,
    /// How far each variable has to be counted for everything that is read here.
    counted: Vec<(Var, i32)>,
    leaves: bool,
    ends: bool,
}

pub(super) struct Group {
    pub scenes: Vec<usize>,
    /// Whether play can get here from free roam or a new game.
    pub enterable: bool,
    /// This group and all that it visits, or that those visit.
    pub with_visits: Vec<usize>,
    /// The enterable groups that have this one among their visits, or are it.
    pub entrances: Vec<usize>,
    /// Whether the story can end in it, or on a visit.
    pub ends: bool,
}

pub(super) struct Structure {
    pub groups: Vec<Group>,
    pub group_of: Vec<usize>,
    pub scenes: Vec<SceneFacts>,
    /// Variables that decide another through expiry.
    pub depends_on: Vec<Vec<Var>>,
    /// How far the conditions for expiry count.
    expiry_counted: Vec<(Var, i32)>,
    /// Enterable groups that change each variable, themselves or on a visit.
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
    /// Anything above this is the same to all that is searched.
    pub max: i32,
    pub word: usize,
    pub shift: u32,
    pub mask: u64,
}

/// What a search looks at besides what the story itself does.
pub(super) struct Extra {
    pub vars: Vec<Var>,
    /// How far each of them has to be counted.
    pub counted: Vec<(Var, i32)>,
    /// The scenes it is looked at in, or everywhere when this is `None`.
    pub scenes: Option<Vec<usize>>,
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
                with_visits: Vec::new(),
                entrances: Vec::new(),
                ends: false,
                scenes: members,
            });
        }
        for index in 0..groups.len() {
            let mut all = vec![index];
            let mut seen = BitSet::new(groups.len());
            seen.insert(index);
            let mut next = 0;
            while let Some(&group) = all.get(next) {
                next += 1;
                for &scene in &groups[group].scenes {
                    let visited = scenes[scene].visits.iter().map(|&s| group_of[s]);
                    all.extend(visited.filter(|&group| seen.insert(group)));
                }
            }
            let mut within = all.iter().flat_map(|&group| &groups[group].scenes);
            let ends = within.any(|&s| scenes[s].ends);
            if groups[index].enterable {
                for &group in &all {
                    groups[group].entrances.push(index);
                }
            }
            groups[index].ends = ends;
            groups[index].with_visits = all;
        }

        let mut expiry_counted = Vec::new();
        let mut depends_on = vec![Vec::new(); story.variables.len()];
        for expiry in &story.expiries {
            visit_tests(&expiry.until, &mut |var, compare, value| {
                depends_on[expiry.expired].push(var);
                expiry_counted.push((var, enough(compare, value)));
            });
            if let Some(status) = expiry.quest_status {
                depends_on[status].push(expiry.expired);
            }
        }
        let mut changed_by = vec![Vec::new(); story.variables.len()];
        for (index, group) in groups.iter().enumerate().filter(|(_, g)| g.enterable) {
            let within = group.with_visits.iter().flat_map(|&g| &groups[g].scenes);
            for &var in within.flat_map(|&s| &scenes[s].writes) {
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
            expiry_counted,
            changed_by,
            start,
        }
    }

    /// The given groups, the opening, what they visit, and everything that can
    /// affect them. The groups must be enterable.
    pub fn slice(&self, story: &Story, groups: impl IntoIterator<Item = usize>) -> Slice {
        self.slice_for(story, groups, &[])
    }

    /// The same, for a search that looks at more.
    pub fn slice_for(
        &self,
        story: &Story,
        groups: impl IntoIterator<Item = usize>,
        extras: &[&Extra],
    ) -> Slice {
        let mut included = BitSet::new(self.groups.len());
        let mut read = BitSet::new(story.variables.len());
        let mut waiting = Vec::new();
        let mut include = |group: usize, waiting: &mut Vec<usize>| {
            for &group in &self.groups[group].with_visits {
                if included.insert(group) {
                    waiting.push(group);
                }
            }
        };
        for group in groups.into_iter().chain([self.group_of[self.start]]) {
            include(group, &mut waiting);
        }
        let mut vars: Vec<Var> = extras.iter().flat_map(|e| &e.vars).copied().collect();
        loop {
            while let Some(var) = vars.pop() {
                if read.insert(var) {
                    vars.extend(&self.depends_on[var]);
                    for &group in &self.changed_by[var] {
                        include(group, &mut waiting);
                    }
                }
            }
            let Some(group) = waiting.pop() else {
                break;
            };
            for &scene in &self.groups[group].scenes {
                let facts = &self.scenes[scene];
                vars.extend(facts.reads.iter().chain(&facts.gate));
            }
        }

        // Only how often scenes were played is counted no further than needed. A
        // number that can go down again has to be remembered in full.
        let mut counted = vec![0; story.variables.len()];
        let in_scenes = (self.scenes.iter().enumerate())
            .filter(|(scene, _)| included.contains(self.group_of[*scene]))
            .flat_map(|(_, facts)| &facts.counted);
        let in_extras = extras.iter().flat_map(|extra| &extra.counted);
        for &(var, to) in in_scenes.chain(in_extras).chain(&self.expiry_counted) {
            counted[var] = to.max(counted[var]);
        }

        let (mut word, mut shift) = (0, 0);
        let mut fields = Vec::new();
        for var in (0..story.variables.len()).filter(|&var| read.contains(var)) {
            let Variable {
                min, max, subject, ..
            } = &story.variables[var];
            let (min, mut max) = (*min, *max);
            if matches!(subject, Subject::ScenePlayed(_)) {
                max = max.min(counted[var]);
            }
            let range = (i64::from(max) - i64::from(min)) as u64;
            let bits = u64::BITS - range.leading_zeros();
            if bits == 0 {
                // It never changes. After a full word there is no place to point at.
                fields.push(Field {
                    var,
                    min,
                    max,
                    word: 0,
                    shift: 0,
                    mask: 0,
                });
                continue;
            }
            if shift + bits > u64::BITS {
                (word, shift) = (word + 1, 0);
            }
            fields.push(Field {
                var,
                min,
                max,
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
        let (live_in, live_roaming) = self.live(story, &scenes, &open, &fields, extras);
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

    /// Which fields can still make a difference, scene by scene. What is read
    /// after a visit is not in there for the scene that is visited.
    fn live(
        &self,
        story: &Story,
        scenes: &[usize],
        open: &[usize],
        fields: &[Field],
        extras: &[&Extra],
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
            for extra in extras {
                let scenes = extra.scenes.as_ref();
                if scenes.is_none_or(|scenes| scenes.contains(&scene)) {
                    live[scene].add_all(&with_dependencies(&extra.vars));
                }
            }
            for &to in facts.links.iter().chain(&facts.visits) {
                led_from[to].push(scene);
            }
            if facts.leaves {
                led_from[roaming].push(scene);
            }
        }
        live[roaming] = BitSet::new(fields.len());
        for extra in extras.iter().filter(|e| e.scenes.is_none()) {
            live[roaming].add_all(&with_dependencies(&extra.vars));
        }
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
        visits: Vec::new(),
        counted: Vec::new(),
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
                }
            }
            Step::Trigger { when, changes } => {
                read(&mut facts.steers, when);
                write(changes);
            }
            Step::Check { branches, .. } => {
                for (when, _) in branches {
                    visit_tests(when, &mut |var, _, _| facts.steers.push(var));
                }
            }
            Step::Visit { when, to } => {
                read(&mut facts.steers, when);
                if let Go::Scene(scene) = to {
                    facts.visits.push(*scene);
                }
            }
        }
    }
    for to in scene.exits() {
        match to {
            Go::Scene(scene) => facts.links.push(scene),
            Go::Leave | Go::Return => facts.leaves = true,
            Go::Ending => facts.ends = true,
            Go::Continue | Go::Undecided | Go::Nowhere => {}
        }
    }
    facts.reads.extend(&facts.steers);
    for condition in conditions(story, scene) {
        facts.counted.extend(counted(condition));
    }
    // One that is not repeatable looks at whether it was played.
    facts.counted.push((scene.played, 1));
    facts
}

/// Everything that is asked to walk into a scene and to play it.
fn conditions<'a>(story: &'a Story, scene: &'a CompiledScene) -> Vec<&'a Cond> {
    let mut all = Vec::new();
    if let Some(open) = &scene.open {
        all.extend(&open.when);
        all.extend(
            open.quest
                .and_then(|quest| story.quests[quest].when.as_ref()),
        );
    }
    for step in &scene.steps {
        match step {
            Step::Line { when, .. } | Step::Trigger { when, .. } | Step::Visit { when, .. } => {
                all.extend(when);
            }
            Step::Choice(choices) => all.extend(choices.iter().filter_map(|c| c.when.as_ref())),
            Step::Chance { when, .. } => all.extend(when),
            Step::Check { branches, .. } => all.extend(branches.iter().map(|(when, _)| when)),
        }
    }
    all
}

/// How far a condition needs each variable to be counted.
pub(super) fn counted(condition: &Cond) -> Vec<(Var, i32)> {
    let mut all = Vec::new();
    visit_tests(condition, &mut |var, compare, value| {
        all.push((var, enough(compare, value)));
    });
    all
}
