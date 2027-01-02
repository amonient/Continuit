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
                    Step::Choice(choices)
                    | Step::Chance {
                        outcomes: choices, ..
                    } => choices.len(),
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

    /// An option, branch or outcome.
    pub fn part(&self, scene: usize, block: usize, part: usize) -> usize {
        self.blocks[scene][block] + 1 + part
    }
}

/// What play has met so far, over every search.
pub(super) struct Met {
    /// Scenes first, then [`Items`].
    pub items: BitSet,
    pub quests_completed: BitSet,
    /// A link that is not decided yet.
    pub undecided: bool,
}

impl Met {
    pub fn new(story: &Story, items: &Items) -> Self {
        Self {
            items: BitSet::new(items.count),
            quests_completed: BitSet::new(story.quests.len()),
            undecided: false,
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

/// Something to look out for while routes are tried.
pub(super) struct Watch {
    pub at: Where,
    pub when: Cond,
}

impl Watch {
    /// Whether this is a place to look. Scenes begin in `passing`, and
    /// everything else is for when play waits.
    fn is_place(&self, passing: Option<Passed>, state: &State) -> bool {
        match (self.at, passing) {
            (Where::Anytime, None) => true,
            (Where::Scene(wanted), Some(Passed::Scene(scene))) => {
                scene == wanted && matches!(state.at, At::Block { block: 0, .. })
            }
            (Where::Ending(wanted), None) => {
                matches!(state.at, At::Ended { scene } if wanted.is_none_or(|w| w == scene))
            }
            _ => false,
        }
    }

    fn is_seen(&self, passing: Option<Passed>, state: &State) -> bool {
        self.is_place(passing, state) && holds(&self.when, state)
    }
}

pub(super) struct Sighting {
    /// The moves that lead to it. `None` when it was not seen.
    pub path: Option<Vec<Action>>,
    /// Whether play got to where it could have been seen.
    pub was_there: bool,
}

/// What a [`Watch`] has come to so far.
struct Watched<'a> {
    watch: &'a Watch,
    seen: Option<Moment>,
    was_there: bool,
}

fn look_out(watched: &mut [Watched], passing: Option<Passed>, state: &State, moment: Moment) {
    for Watched {
        watch,
        seen,
        was_there,
    } in watched
    {
        if !watch.is_place(passing, state) {
            continue;
        }
        *was_there = true;
        let is_sooner = seen.is_none_or(|seen| moment.decisions < seen.decisions);
        if is_sooner && holds(&watch.when, state) {
            *seen = Some(moment);
        }
    }
}

/// A move after which something can never happen.
pub(super) struct Doom {
    /// `None` when it was never possible at all.
    pub at: Option<DoomedBy>,
    pub prospects: Prospects,
    pub path: Vec<Action>,
}

/// What is still possible after a [`Doom`], which says whether finishing the
/// draft could put it right.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(super) struct Prospects {
    /// Getting to a link that is not decided yet.
    pub undecided: bool,
    /// Getting out to free roam.
    pub roaming: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(super) enum DoomedBy {
    /// Or an outcome.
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
    /// The option, outcome or scene, or [`NO_MOVE`] for carrying on after a line.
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
    watched: Vec<Watched<'a>>,
    /// Whether every route was tried.
    pub complete: bool,
}

impl<'a> Search<'a> {
    /// Tries routes, fewest decisions first, until there are no more or a
    /// limit is reached. Takes what it uses from `budget`. Once all
    /// it looks out for was seen, there is no need to go on.
    pub fn run(
        story: &'a Story,
        items: &'a Items,
        slice: &'a Slice,
        limits: &Limits,
        budget: &mut usize,
        met: &mut Met,
        watches: &'a [Watch],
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
            watched: (watches.iter())
                .map(|watch| Watched {
                    watch,
                    seen: None,
                    was_there: false,
                })
                .collect(),
            complete: false,
        };
        let most = limits.states_per_search.min(*budget);

        let opening = Moment {
            decisions: 0,
            from: None,
            action: Action::Continue,
        };
        let watched = &mut search.watched;
        let mut state = story.start_watched(&mut |passed, state| {
            met_on_the_way(passed, items, met);
            look_out(watched, Some(passed), state, opening);
        });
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
            let decisions = search.decisions[from as usize];
            let is_settled = |w: &Watched| w.seen.is_some_and(|seen| seen.decisions <= decisions);
            if !search.watched.is_empty() && search.watched.iter().all(is_settled) {
                search.explored[from as usize] = false;
                break false;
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
        met.undecided |= self.is_undecided(from);
        let decisions = self.decisions[from as usize];
        match state.at {
            At::Block { scene, block } => match &story.scenes[scene].steps[block] {
                Step::Choice(choices)
                | Step::Chance {
                    outcomes: choices, ..
                } => {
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
        let moment = Moment {
            decisions,
            from: Some(from),
            action,
        };
        let watched = &mut self.watched;
        self.story.perform(&mut next, action, &mut |passed, state| {
            met_on_the_way(passed, items, met);
            look_out(watched, Some(passed), state, moment);
        });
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
            let watched = &mut self.watched;
            self.story
                .perform(state, Action::Continue, &mut |passed, state| {
                    met_on_the_way(passed, items, met);
                    look_out(watched, Some(passed), state, moment);
                });
            if !matches!(state.at, At::Block { scene: s, block: b } if s == scene && b > block) {
                self.look(state, moment, met);
                return;
            }
        }
    }

    /// Notes what can be seen while play waits for the player.
    fn look(&mut self, state: &State, moment: Moment, met: &mut Met) {
        look_out(&mut self.watched, None, state, moment);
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
            At::Stuck(Stuck::Undecided { .. }) => {
                words[0] = blocks + 2;
                return words;
            }
            At::Stuck(_) => {
                words[0] = blocks + 3;
                return words;
            }
        };
        words[0] = place;
        let waiting = state.waiting.iter();
        let waiting = waiting.map(|&(s, b)| (self.items.first_block[s] + b) as u64);
        for (i, field) in self.slice.fields.iter().enumerate() {
            let matters_later =
                |&(scene, _): &(usize, usize)| self.slice.live_in[scene].contains(i);
            if live.contains(i) || state.waiting.iter().any(matters_later) {
                let value =
                    i64::from(state.values[field.var].min(field.max)) - i64::from(field.min);
                words[1 + field.word] |= (value as u64) << field.shift;
            }
        }
        if state.waiting.is_empty() {
            return words;
        }
        words.iter().copied().chain(waiting).collect()
    }

    fn place(&self, state: u32) -> At {
        let place = self.states[state as usize][0] as usize;
        match place.checked_sub(1) {
            None => At::Roaming,
            Some(block) => match self.items.places.get(block) {
                Some(&(scene, block)) => At::Block { scene, block },
                // Which ending or problem no longer matters.
                None => match block - self.items.places.len() {
                    0 => At::Ended { scene: 0 },
                    1 => At::Stuck(Stuck::Undecided {
                        scene: 0,
                        block: None,
                    }),
                    _ => At::Stuck(Stuck::NothingOpen),
                },
            },
        }
    }

    /// Whether play waits here for a link or option that is still to be written.
    fn is_undecided(&self, state: u32) -> bool {
        match self.place(state) {
            At::Stuck(Stuck::Undecided { .. }) => true,
            At::Block { scene, block } => {
                matches!(
                    &self.story.scenes[scene].steps[block],
                    Step::Choice(c) | Step::Chance { outcomes: c, .. } if c.is_empty()
                )
            }
            _ => false,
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
            waiting: words[1 + self.slice.words..]
                .iter()
                .map(|&block| self.items.places[block as usize])
                .collect(),
        }
    }

    // ---- Results ----

    pub fn ghosts(&self) -> Vec<Ghost> {
        self.ghosts
            .iter()
            .map(|(&(scene, block, problem), moment)| {
                let path = self.play(&self.moves_of(moment), |passing, state| {
                    passing.is_none()
                        && state.at == At::Block { scene, block }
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

    /// What came of each thing it looked out for.
    pub fn sightings(&self) -> impl Iterator<Item = Sighting> {
        self.watched.iter().map(|watched| Sighting {
            path: watched.seen.as_ref().map(|moment| {
                self.play(&self.moves_of(moment), |passing, state| {
                    watched.watch.is_seen(passing, state)
                })
            }),
            was_there: watched.was_there,
        })
    }

    /// The moves after which the goal can never be met. When the search is not
    /// complete, only the ones that are certain.
    pub fn dooms(&self, goal: Goal) -> Vec<Doom> {
        let reach = Reach::new(self);
        let hopeful = reach.any(self, |state| match self.place(state) {
            At::Ended { .. } => true,
            At::Roaming => goal == Goal::GetOut,
            _ => false,
        });
        if hopeful.iter().all(|&h| h) {
            return Vec::new();
        }
        let undecided = reach.any(self, |state| self.is_undecided(state));
        let roaming = reach.any(self, |state| self.place(state) == At::Roaming);
        let prospects = |state: usize| Prospects {
            undecided: undecided[state],
            roaming: roaming[state],
        };
        if !hopeful[0] {
            return vec![Doom {
                at: None,
                prospects: prospects(0),
                path: Vec::new(),
            }];
        }
        let mut found = indexmap::IndexMap::<(DoomedBy, Prospects), &Edge>::new();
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
            let key = (by, prospects(edge.to as usize));
            let best = found.entry(key).or_insert(edge);
            if self.decisions[edge.from as usize] < self.decisions[best.from as usize] {
                *best = edge;
            }
        }
        found
            .into_iter()
            .map(|((by, prospects), edge)| {
                let mut path = self.play(&self.moves_to(edge.from), |_, _| false);
                path.push(match by {
                    DoomedBy::Option { option, .. } => Action::Pick(option),
                    DoomedBy::Enter(scene) => Action::Enter(scene),
                });
                Doom {
                    at: Some(by),
                    prospects,
                    path,
                }
            })
            .collect()
    }

    fn moves_of(&self, moment: &Moment) -> Vec<Action> {
        let Some(from) = moment.from else {
            return Vec::new();
        };
        let mut moves = self.moves_to(from);
        moves.push(moment.action);
        moves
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
    /// until they run out or `stop` says so. That is asked each time play
    /// waits, and after a move about everything passed on the way.
    fn play(&self, moves: &[Action], stop: impl Fn(Option<Passed>, &State) -> bool) -> Vec<Action> {
        let has_stopped = std::cell::Cell::new(false);
        let mut watch = |passed, state: &State| {
            has_stopped.set(has_stopped.get() || stop(Some(passed), state));
        };
        let mut state = self.story.start_watched(&mut watch);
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
                if has_stopped.get() || stop(None, &state) {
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

/// The moves of a search, sorted by where they lead.
struct Reach {
    /// Where each state's moves start in `led_from`.
    first: Vec<usize>,
    led_from: Vec<u32>,
}

impl Reach {
    fn new(search: &Search) -> Self {
        let mut first = vec![0_usize; search.states.len() + 1];
        for edge in &search.edges {
            first[edge.to as usize + 1] += 1;
        }
        for i in 1..first.len() {
            first[i] += first[i - 1];
        }
        let mut next = first.clone();
        let mut led_from = vec![0_u32; search.edges.len()];
        for edge in &search.edges {
            let slot = &mut next[edge.to as usize];
            led_from[*slot] = edge.from;
            *slot += 1;
        }
        Self { first, led_from }
    }

    /// Which states can still get to one that `is_goal`. States that were
    /// never explored are given the benefit of the doubt.
    fn any(&self, search: &Search, is_goal: impl Fn(u32) -> bool) -> Vec<bool> {
        let mut can: Vec<bool> = (0..search.states.len())
            .map(|state| !search.explored[state] || is_goal(state as u32))
            .collect();
        let mut waiting: Vec<usize> = (0..can.len()).filter(|&state| can[state]).collect();
        while let Some(state) = waiting.pop() {
            for &from in &self.led_from[self.first[state]..self.first[state + 1]] {
                if !std::mem::replace(&mut can[from as usize], true) {
                    waiting.push(from as usize);
                }
            }
        }
        can
    }
}

fn met_on_the_way(passed: Passed, items: &Items, met: &mut Met) {
    met.items.insert(match passed {
        Passed::Scene(scene) => scene,
        Passed::Step { scene, block } => items.block(scene, block),
        Passed::Branch {
            scene,
            block,
            branch: Some(branch),
        } => items.part(scene, block, branch),
        Passed::Branch { branch: None, .. } | Passed::Out { .. } | Passed::Back(_) => return,
    });
}
