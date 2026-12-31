//! Trying every route through one slice of a story.

use super::Limits;
use super::slice::{BitSet, Slice};
use crate::play::*;
use crate::story::*;
use indexmap::IndexSet;
use indexmap::map::Entry;
use std::collections::VecDeque;

/// Numbers every scene, block, option and branch, to mark what play has met.
pub(super) struct Items {
    /// The first item of each block. Item 0 of a block is the block itself, and
    /// its options or branches follow.
    blocks: Vec<Vec<usize>>,
    /// The scene and block of each block number.
    places: Vec<(usize, usize)>,
    /// The number of each scene's first block.
    first_block: Vec<usize>,
    count: usize,
}

impl Items {
    pub fn new(story: &Story) -> Self {
        let mut items = Self {
            blocks: Vec::new(),
            places: Vec::new(),
            first_block: Vec::new(),
            count: story.scenes.len(),
        };
        for (scene, compiled) in story.scenes.iter().enumerate() {
            items.first_block.push(items.places.len());
            let mut firsts = Vec::new();
            for (block, step) in compiled.steps.iter().enumerate() {
                items.places.push((scene, block));
                firsts.push(items.count);
                items.count += 1 + match step {
                    Step::Choice(choices) => choices.len(),
                    Step::Check { branches, .. } => branches.len(),
                    _ => 0,
                };
            }
            items.blocks.push(firsts);
        }
        items
    }

    pub fn block(&self, scene: usize, block: usize) -> usize {
        self.blocks[scene][block]
    }

    /// An option or branch.
    pub fn part(&self, scene: usize, block: usize, part: usize) -> usize {
        self.blocks[scene][block] + 1 + part
    }
}

/// What play has met so far, over every search.
pub(super) struct Met {
    /// Scenes first, then [`Items`].
    pub items: BitSet,
    pub quests_completed: BitSet,
}

impl Met {
    pub fn new(story: &Story, items: &Items) -> Self {
        Self {
            items: BitSet::new(items.count),
            quests_completed: BitSet::new(story.quests.len()),
        }
    }
}

/// Where in the player's moves something happened.
#[derive(Clone, Copy)]
struct Moment {
    /// How many decisions it took.
    decisions: u32,
    /// The state acted on. `None` for the opening.
    from: Option<u32>,
    action: Action,
}

pub(super) struct Ghost {
    pub scene: usize,
    pub block: usize,
    pub problem: SpeakerProblem,
    pub path: Vec<Action>,
}

/// A move after which something can never happen.
pub(super) struct Doom {
    /// `None` when it was never possible at all.
    pub at: Option<DoomedBy>,
    pub path: Vec<Action>,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(super) enum DoomedBy {
    Option {
        scene: usize,
        block: usize,
        option: usize,
    },
    Enter(usize),
}

/// What a player is still hoping to do.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Goal {
    Finish,
    /// Get out of the current scenes, to free roam or an ending.
    GetOut,
}

const NO_MOVE: u32 = u32::MAX;

struct Edge {
    from: u32,
    to: u32,
    /// The option or scene, or [`NO_MOVE`] for carrying on after a line.
    action: u32,
}

pub(super) struct Search<'a> {
    story: &'a Story,
    items: &'a Items,
    slice: &'a Slice,
    states: IndexSet<Box<[u64]>>,
    decisions: Vec<u32>,
    parents: Vec<Option<(u32, u32)>>,
    explored: Vec<bool>,
    edges: Vec<Edge>,
    ghosts: indexmap::IndexMap<(usize, usize, SpeakerProblem), Moment>,
    /// Whether every route was tried.
    pub complete: bool,
}

impl<'a> Search<'a> {
    /// Tries routes, fewest decisions first, until there are no more or a
    /// limit is reached. Takes what it uses from `budget`.
    pub fn run(
        story: &'a Story,
        items: &'a Items,
        slice: &'a Slice,
        limits: &Limits,
        budget: &mut usize,
        met: &mut Met,
    ) -> Self {
        let mut search = Self {
            story,
            items,
            slice,
            states: IndexSet::new(),
            decisions: Vec::new(),
            parents: Vec::new(),
            explored: Vec::new(),
            edges: Vec::new(),
            ghosts: Default::default(),
            complete: false,
        };
        let most = limits.states_per_search.min(*budget);

        let mut state = story.start_watched(&mut |passed| met_on_the_way(passed, items, met));
        let opening = Moment {
            decisions: 0,
            from: None,
            action: Action::Continue,
        };
        search.advance(&mut state, opening, met);
        let mut waiting = VecDeque::new();
        search.add(&state, None, 0, &mut waiting);

        // A line needs no decision, so what follows it goes to the front of the
        // queue. That keeps the queue in order of decisions.
        let mut count = 0_usize;
        search.complete = loop {
            let Some(from) = waiting.pop_front() else {
                break true;
            };
            if std::mem::replace(&mut search.explored[from as usize], true) {
                continue;
            }
            if search.states.len() > most || (count.is_multiple_of(256) && limits.cancelled()) {
                search.explored[from as usize] = false;
                break false;
            }
            count += 1;
            search.explore(from, &mut waiting, met);
        };
        *budget = budget.saturating_sub(search.states.len());
        search
    }

    fn explore(&mut self, from: u32, waiting: &mut VecDeque<u32>, met: &mut Met) {
        let state = self.unpack(from);
        let story = self.story;
        let decisions = self.decisions[from as usize];
        match state.at {
            At::Block { scene, block } => match &story.scenes[scene].steps[block] {
                Step::Choice(choices) => {
                    for (option, choice) in choices.iter().enumerate() {
                        if holds_or_none(&choice.when, &state) {
                            met.items.insert(self.items.part(scene, block, option));
                            let action = Action::Pick(option);
                            self.take(from, &state, action, decisions + 1, waiting, met);
                        }
                    }
                }
                _ => {
                    let mut next = state;
                    let moment = Moment {
                        decisions,
                        from: Some(from),
                        action: Action::Continue,
                    };
                    self.advance(&mut next, moment, met);
                    self.add(&next, Some((from, NO_MOVE)), decisions, waiting);
                }
            },
            At::Roaming => {
                for &scene in &self.slice.open {
                    if story.is_open(scene, &state) {
                        let action = Action::Enter(scene);
                        self.take(from, &state, action, decisions + 1, waiting, met);
                    }
                }
            }
            At::Ended { .. } | At::Stuck(_) => {}
        }
    }

    fn take(
        &mut self,
        from: u32,
        state: &State,
        action: Action,
        decisions: u32,
        waiting: &mut VecDeque<u32>,
        met: &mut Met,
    ) {
        let mut next = state.clone();
        let items = self.items;
        self.story.perform(&mut next, action, &mut |passed| {
            met_on_the_way(passed, items, met);
        });
        let moment = Moment {
            decisions,
            from: Some(from),
            action,
        };
        self.advance(&mut next, moment, met);
        let (Action::Pick(index) | Action::Enter(index)) = action else {
            unreachable!("carrying on is not a decision");
        };
        self.add(&next, Some((from, index as u32)), decisions, waiting);
    }

    /// Reads on through the lines of one scene. Stopping at the next scene
    /// means a circle of scenes cannot trap the search here.
    fn advance(&mut self, state: &mut State, moment: Moment, met: &mut Met) {
        let items = self.items;
        loop {
            self.look(state, moment, met);
            let At::Block { scene, block } = state.at else {
                return;
            };
            if !matches!(self.story.scenes[scene].steps[block], Step::Line { .. }) {
                return;
            }
            self.story.perform(state, Action::Continue, &mut |passed| {
                met_on_the_way(passed, items, met);
            });
            if !matches!(state.at, At::Block { scene: s, block: b } if s == scene && b > block) {
                self.look(state, moment, met);
                return;
            }
        }
    }

    /// Notes what can be seen while play waits for the player.
    fn look(&mut self, state: &State, moment: Moment, met: &mut Met) {
        for (index, quest) in self.story.quests.iter().enumerate() {
            if state.value(quest.status) == quest_status_value(crate::model::QuestStatus::Completed)
            {
                met.quests_completed.insert(index);
            }
        }
        if let Some(problem) = self.story.speaker_problem(state)
            && let At::Block { scene, block } = state.at
        {
            match self.ghosts.entry((scene, block, problem)) {
                Entry::Vacant(entry) => {
                    entry.insert(moment);
                }
                Entry::Occupied(mut entry) => {
                    if moment.decisions < entry.get().decisions {
                        entry.insert(moment);
                    }
                }
            }
        }
    }

    fn add(
        &mut self,
        state: &State,
        parent: Option<(u32, u32)>,
        decisions: u32,
        waiting: &mut VecDeque<u32>,
    ) {
        let (index, new) = self.states.insert_full(self.pack(state));
        let id = u32::try_from(index).expect("limits keep the number of states small");
        if new {
            self.decisions.push(u32::MAX);
            self.parents.push(None);
            self.explored.push(false);
        }
        if let Some((from, action)) = parent {
            self.edges.push(Edge {
                from,
                to: id,
                action,
            });
        }
        if decisions < self.decisions[index] {
            self.decisions[index] = decisions;
            self.parents[index] = parent;
            match parent {
                Some((_, NO_MOVE)) => waiting.push_front(id),
                _ => waiting.push_back(id),
            }
        }
    }

    // ---- Packing ----

    /// Packs a state into a few words, leaving out whatever can no longer make
    /// a difference. States that only differ in that become one.
    fn pack(&self, state: &State) -> Box<[u64]> {
        let mut words = vec![0; self.slice.words + 1].into_boxed_slice();
        let blocks = self.items.places.len() as u64;
        let (place, live) = match state.at {
            At::Roaming => (0, &self.slice.live_roaming),
            At::Block { scene, block } => (
                1 + (self.items.first_block[scene] + block) as u64,
                &self.slice.live_in[scene],
            ),
            At::Ended { .. } => {
                words[0] = blocks + 1;
                return words;
            }
            At::Stuck(_) => {
                words[0] = blocks + 2;
                return words;
            }
        };
        words[0] = place;
        for (i, field) in self.slice.fields.iter().enumerate() {
            if live.contains(i) {
                let value = i64::from(state.values[field.var]) - i64::from(field.min);
                words[1 + field.word] |= (value as u64) << field.shift;
            }
        }
        words
    }

    fn place(&self, state: u32) -> At {
        let place = self.states[state as usize][0] as usize;
        match place.checked_sub(1) {
            None => At::Roaming,
            Some(block) => match self.items.places.get(block) {
                Some(&(scene, block)) => At::Block { scene, block },
                // Which ending or problem no longer matters.
                None if block == self.items.places.len() => At::Ended { scene: 0 },
                None => At::Stuck(Stuck::NothingOpen),
            },
        }
    }

    fn unpack(&self, state: u32) -> State {
        let mut values: Box<[i32]> = self.story.variables.iter().map(|v| v.start).collect();
        let words = &self.states[state as usize];
        for field in &self.slice.fields {
            let value = (words[1 + field.word] >> field.shift) & field.mask;
            values[field.var] = (value as i64 + i64::from(field.min)) as i32;
        }
        State {
            values,
            at: self.place(state),
        }
    }

    // ---- Results ----

    pub fn ghosts(&self) -> Vec<Ghost> {
        self.ghosts
            .iter()
            .map(|(&(scene, block, problem), moment)| {
                let mut moves = Vec::new();
                if let Some(from) = moment.from {
                    moves = self.moves_to(from);
                    moves.push(moment.action);
                }
                let path = self.play(&moves, |state| {
                    state.at == At::Block { scene, block }
                        && self.story.speaker_problem(state) == Some(problem)
                });
                Ghost {
                    scene,
                    block,
                    problem,
                    path,
                }
            })
            .collect()
    }

    /// The moves after which the goal can never be met. When the search is not
    /// complete, only the ones that are certain.
    pub fn dooms(&self, goal: Goal) -> Vec<Doom> {
        let hopeful = self.can_reach(goal);
        if !hopeful[0] {
            return vec![Doom {
                at: None,
                path: Vec::new(),
            }];
        }
        let mut found = indexmap::IndexMap::<DoomedBy, &Edge>::new();
        for edge in &self.edges {
            if !hopeful[edge.from as usize] || hopeful[edge.to as usize] {
                continue;
            }
            let index = edge.action as usize;
            let by = match self.place(edge.from) {
                At::Block { scene, block } => DoomedBy::Option {
                    scene,
                    block,
                    option: index,
                },
                _ => DoomedBy::Enter(index),
            };
            let best = found.entry(by).or_insert(edge);
            if self.decisions[edge.from as usize] < self.decisions[best.from as usize] {
                *best = edge;
            }
        }
        found
            .into_iter()
            .map(|(by, edge)| {
                let mut path = self.play(&self.moves_to(edge.from), |_| false);
                path.push(match by {
                    DoomedBy::Option { option, .. } => Action::Pick(option),
                    DoomedBy::Enter(scene) => Action::Enter(scene),
                });
                Doom { at: Some(by), path }
            })
            .collect()
    }

    /// Which states can still meet the goal. States that were never explored
    /// are given the benefit of the doubt.
    fn can_reach(&self, goal: Goal) -> Vec<bool> {
        // Sorted by where they lead, so that each state's are together.
        let mut first = vec![0_usize; self.states.len() + 1];
        for edge in &self.edges {
            first[edge.to as usize + 1] += 1;
        }
        for i in 1..first.len() {
            first[i] += first[i - 1];
        }
        let mut next = first.clone();
        let mut led_from = vec![0_u32; self.edges.len()];
        for edge in &self.edges {
            let slot = &mut next[edge.to as usize];
            led_from[*slot] = edge.from;
            *slot += 1;
        }

        let mut can: Vec<bool> = (0..self.states.len())
            .map(|state| {
                !self.explored[state]
                    || match self.place(state as u32) {
                        At::Ended { .. } => true,
                        At::Roaming => goal == Goal::GetOut,
                        _ => false,
                    }
            })
            .collect();
        let mut waiting: Vec<usize> = (0..can.len()).filter(|&state| can[state]).collect();
        while let Some(state) = waiting.pop() {
            for &from in &led_from[first[state]..first[state + 1]] {
                if !std::mem::replace(&mut can[from as usize], true) {
                    waiting.push(from as usize);
                }
            }
        }
        can
    }

    fn moves_to(&self, mut state: u32) -> Vec<Action> {
        let mut moves = Vec::new();
        while let Some((from, index)) = self.parents[state as usize] {
            moves.push(match self.place(from) {
                _ if index == NO_MOVE => Action::Continue,
                At::Roaming => Action::Enter(index as usize),
                _ => Action::Pick(index as usize),
            });
            state = from;
        }
        moves.reverse();
        moves
    }

    /// Plays moves in the real story, adding a step for every line on the way,
    /// until they run out or `stop` says so.
    fn play(&self, moves: &[Action], stop: impl Fn(&State) -> bool) -> Vec<Action> {
        let mut state = self.story.start();
        let mut path = Vec::new();
        let mut act = |state: &mut State, action| {
            *state = self
                .story
                .act(state, action)
                .expect("the search only makes possible moves");
            path.push(action);
        };
        // The opening is read on through just like any other move.
        for (i, &action) in [Action::Continue].iter().chain(moves).enumerate() {
            if i > 0 && action != Action::Continue {
                act(&mut state, action);
            }
            loop {
                if stop(&state) {
                    return path;
                }
                let At::Block { scene, block } = state.at else {
                    break;
                };
                if !matches!(self.story.scenes[scene].steps[block], Step::Line { .. }) {
                    break;
                }
                act(&mut state, Action::Continue);
                if !matches!(state.at, At::Block { scene: s, block: b } if s == scene && b > block)
                {
                    break;
                }
            }
        }
        path
    }
}

fn met_on_the_way(passed: Passed, items: &Items, met: &mut Met) {
    met.items.insert(match passed {
        Passed::Scene(scene) => scene,
        Passed::Step { scene, block } => items.block(scene, block),
        Passed::Branch {
            scene,
            block,
            branch,
        } => items.part(scene, block, branch),
    });
}
