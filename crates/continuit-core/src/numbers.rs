//! How long a story is, and where players end up in it.
//!
//! The checks say what can happen. This says what usually does, by letting
//! made-up players loose on the story who pick at random.

use crate::id::{NpcId, SceneId};
use crate::model::{Block, Next, Project, Speaker};
use crate::play::{Action, Moment, Passed, State};
use crate::story::Story;
use crate::text::words;
use serde::Serialize;
use std::collections::{BTreeMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy)]
pub struct Limits<'a> {
    pub players: usize,
    /// Fewer players are sent when it takes longer than this.
    pub time: Duration,
    /// Set this from another thread to send no more players.
    pub cancel: Option<&'a AtomicBool>,
}

impl Default for Limits<'_> {
    fn default() -> Self {
        Self {
            players: 1000,
            time: Duration::from_secs(3),
            cancel: None,
        }
    }
}

/// A player who decides this often without seeing anything new stops playing.
const PATIENCE: usize = 200;
/// Nobody goes on for longer than this.
const MOST_MOVES: usize = 20_000;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Numbers {
    /// In the whole script.
    pub words: usize,
    pub speakers: Vec<Spoken>,
    /// How many players there were. None when the story has no start.
    pub players: usize,
    /// Of those who were not stuck, or of everyone when all were.
    pub read: Spread,
    /// How often there was more than one way to go.
    pub choices: Spread,
    /// How many different scenes they came through.
    pub scenes: Spread,
    /// Every scene that ends the story, and how many players ended there.
    pub endings: Vec<Reached>,
    /// Scenes in which players got stuck. Those who found nothing open have
    /// none.
    pub stuck: Vec<Stopped>,
    /// How many saw all there was for them without reaching an ending.
    pub wandering: usize,
    /// How many players came through each scene, rarest first.
    pub seen: Vec<Reached>,
}

/// What one speaker has to say.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Spoken {
    pub speaker: Speaker,
    pub lines: usize,
    pub words: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Reached {
    pub scene: SceneId,
    pub players: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Stopped {
    pub scene: Option<SceneId>,
    pub players: usize,
}

/// One in ten players had less than `few`, and one in ten more than `many`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Spread {
    pub few: usize,
    pub middle: usize,
    pub many: usize,
}

impl Spread {
    fn of(mut all: Vec<usize>) -> Self {
        all.sort_unstable();
        let at = |tenths: usize| {
            let last = all.len().checked_sub(1)?;
            Some(all[(last * tenths + 5) / 10])
        };
        Self {
            few: at(1).unwrap_or_default(),
            middle: at(5).unwrap_or_default(),
            many: at(9).unwrap_or_default(),
        }
    }
}

pub fn numbers(project: &Project, limits: Limits) -> Numbers {
    let story = Story::new(project);
    let (script, speakers) = script(project);
    let scenes: Vec<_> = project.scenes.values().collect();
    let mut seen = vec![0; scenes.len()];
    let mut ended = vec![0; scenes.len()];
    let mut stuck: BTreeMap<Option<usize>, usize> = BTreeMap::new();
    let mut wandering = 0;
    let mut players = 0;
    // What those did who got somewhere, and those who were stuck.
    let mut trips: [Vec<Trip>; 2] = Default::default();

    let begun = Instant::now();
    // Always the same players, so that the numbers only change with the story.
    let mut random = Random(0);
    while story.start.is_some()
        && players < limits.players
        && (players == 0 || begun.elapsed() < limits.time)
        && !(limits.cancel).is_some_and(|cancel| cancel.load(Ordering::Relaxed))
    {
        players += 1;
        let trip = travel(&story, &scenes, &script, &mut random);
        for &scene in &trip.scenes {
            seen[scene] += 1;
        }
        match trip.end {
            End::Ending(scene) => ended[scene] += 1,
            End::Stuck(scene) => *stuck.entry(scene).or_default() += 1,
            End::Wandering => wandering += 1,
        }
        trips[usize::from(matches!(trip.end, End::Stuck(_)))].push(trip);
    }

    let id = |scene: usize| story.scene_id(scene).clone();
    let [free, caught] = &trips;
    let trips = if free.is_empty() { caught } else { free };
    let spread = |of: fn(&Trip) -> usize| Spread::of(trips.iter().map(of).collect());
    let mut endings: Vec<_> = (0..scenes.len())
        .filter(|&scene| scenes[scene].next == Next::Ending)
        .map(|scene| Reached {
            scene: id(scene),
            players: ended[scene],
        })
        .collect();
    endings.sort_by_key(|ending| std::cmp::Reverse(ending.players));
    let mut stuck: Vec<_> = stuck
        .into_iter()
        .map(|(scene, players)| Stopped {
            scene: scene.map(id),
            players,
        })
        .collect();
    stuck.sort_by_key(|stop| std::cmp::Reverse(stop.players));
    let mut seen: Vec<_> = seen
        .into_iter()
        .enumerate()
        .map(|(scene, players)| Reached {
            scene: id(scene),
            players,
        })
        .collect();
    seen.sort_by_key(|scene| scene.players);
    Numbers {
        words: script.iter().flatten().sum(),
        speakers,
        players,
        read: spread(|trip| trip.words),
        choices: spread(|trip| trip.choices),
        scenes: spread(|trip| trip.scenes.len()),
        endings,
        stuck,
        wandering,
        seen,
    }
}

/// The words in every block of every scene, and who says how many of them.
fn script(project: &Project) -> (Vec<Vec<usize>>, Vec<Spoken>) {
    let mut by: Vec<Spoken> = Vec::new();
    // So that a long script does not look for its speakers over and over.
    let mut at: BTreeMap<(bool, Option<&NpcId>), usize> = BTreeMap::new();
    let mut script = Vec::new();
    for scene in project.scenes.values() {
        let mut counts = Vec::new();
        for block in &scene.blocks {
            counts.push(match block {
                Block::Dialogue { speaker, text, .. } => {
                    let key = match speaker {
                        Speaker::Narrator => (false, None),
                        Speaker::Player => (true, None),
                        Speaker::Npc(npc) => (true, Some(npc)),
                    };
                    let index = *at.entry(key).or_insert_with(|| {
                        by.push(Spoken {
                            speaker: speaker.clone(),
                            lines: 0,
                            words: 0,
                        });
                        by.len() - 1
                    });
                    let words = words(text);
                    by[index].lines += 1;
                    by[index].words += words;
                    words
                }
                // Only the author sees the answers that there are.
                Block::Choice {
                    prompt,
                    typed: true,
                    ..
                } => words(prompt),
                Block::Choice {
                    prompt, options, ..
                } => words(prompt) + options.iter().map(|o| words(&o.text)).sum::<usize>(),
                _ => 0,
            });
        }
        script.push(counts);
    }
    by.sort_by_key(|spoken| std::cmp::Reverse(spoken.words));
    (script, by)
}

/// What one player did.
struct Trip {
    words: usize,
    choices: usize,
    scenes: HashSet<usize>,
    end: End,
}

enum End {
    Ending(usize),
    Stuck(Option<usize>),
    Wandering,
}

/// Plays the story once. Some players try everything that is new to them first,
/// and others hardly look where they have been.
fn travel(
    story: &Story,
    scenes: &[&crate::model::Scene],
    script: &[Vec<usize>],
    random: &mut Random,
) -> Trip {
    let curiosity = random.below(101);
    let mut been = HashSet::new();
    let mut picked = HashSet::new();
    let mut pass = |passed: Passed, _: &State| {
        if let Passed::Scene(scene) = passed {
            been.insert(scene);
        }
    };
    let (mut words, mut choices) = (0, 0);
    // As they were when there was last something new.
    let mut noted = (0, 0);
    let mut bored = 0;
    let mut state = story.start_watched(&mut pass);
    let mut entered = HashSet::new();
    let mut end = End::Wandering;
    for _ in 0..MOST_MOVES {
        let (action, is_new) = match story.moment(&state) {
            Moment::Line { scene, block } => {
                words += script[scene][block];
                if bored == 0 {
                    noted = (words, choices);
                }
                story.perform(&mut state, Action::Continue, &mut pass);
                continue;
            }
            Moment::Choice {
                scene,
                block,
                options,
            } => {
                words += script[scene][block];
                choices += usize::from(options.len() > 1);
                let (option, is_new) =
                    random.one_of(&options, curiosity, |&o| picked.insert((scene, block, o)));
                (Action::Pick(option), is_new)
            }
            Moment::Chance { scene, block, .. } => {
                let Block::Chance { outcomes, .. } = &scenes[scene].blocks[block] else {
                    unreachable!("the story is made of the same blocks");
                };
                let weights = outcomes.iter().map(|o| u64::from(o.weight.get()));
                let action = Action::Pick(random.weighted(weights));
                story.perform(&mut state, action, &mut pass);
                continue;
            }
            Moment::Roaming { scenes } => {
                choices += usize::from(scenes.len() > 1);
                let (scene, is_new) =
                    random.one_of(&scenes, curiosity, |&scene| entered.insert(scene));
                (Action::Enter(scene), is_new)
            }
            Moment::Ended { scene } => {
                noted = (words, choices);
                end = End::Ending(scene);
                break;
            }
            Moment::Stuck(stuck) => {
                end = End::Stuck(stuck.scene());
                break;
            }
        };
        bored = if is_new { 0 } else { bored + 1 };
        if bored > PATIENCE {
            break;
        }
        story.perform(&mut state, action, &mut pass);
    }
    Trip {
        words: noted.0,
        choices: noted.1,
        scenes: been,
        end,
    }
}

/// SplitMix64, which is plenty for this and needs no crate.
struct Random(u64);

impl Random {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut mixed = self.0;
        mixed = (mixed ^ (mixed >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        mixed = (mixed ^ (mixed >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        mixed ^ (mixed >> 31)
    }

    fn below(&mut self, count: usize) -> usize {
        (self.next() % count as u64) as usize
    }

    /// Picks anything, or in `curiosity` out of a hundred times something that
    /// is new if there is any. `take` remembers a pick, and says if it was new.
    fn one_of(
        &mut self,
        all: &[usize],
        curiosity: usize,
        mut take: impl FnMut(&usize) -> bool,
    ) -> (usize, bool) {
        let pick = all[self.below(all.len())];
        if self.below(100) >= curiosity {
            return (pick, take(&pick));
        }
        let mut left: Vec<usize> = all.to_vec();
        while !left.is_empty() {
            let next = left.swap_remove(self.below(left.len()));
            if take(&next) {
                return (next, true);
            }
        }
        (pick, false)
    }

    /// Picks a position by its odds.
    fn weighted(&mut self, weights: impl Iterator<Item = u64> + Clone) -> usize {
        let all: u64 = weights.clone().sum();
        let mut left = self.next() % all;
        for (position, weight) in weights.enumerate() {
            if left < weight {
                return position;
            }
            left -= weight;
        }
        unreachable!("no outcome has a weight of nothing")
    }
}
