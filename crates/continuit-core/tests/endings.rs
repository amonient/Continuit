mod oracle;
mod random;

use continuit_core::deep::{Effect, Limits, QuestEffect, quest_effects};
use continuit_core::model::*;
use continuit_core::store::Store;
use continuit_core::story::Story;
use oracle::Comes;
use random::random_story;
use std::path::Path;

fn effects(project: &Project, limits: Limits) -> Vec<QuestEffect> {
    quest_effects(project, &Story::new(project), limits)
}

fn sample(name: &str) -> Project {
    let samples = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../samples");
    Store::open(samples.join(name)).unwrap().1
}

fn listed(project: &Project) -> Vec<String> {
    effects(project, Limits::default())
        .iter()
        .map(|e| format!("{} {:?} {}", e.quest, e.effect, e.ending))
        .collect()
}

#[test]
fn a_quest_can_be_needed_for_one_ending_and_only_affect_another() {
    assert_eq!(
        listed(&sample("days")),
        [
            "qst_bread Needed scn_full",
            "qst_bread Affects scn_plain",
            "qst_letter Needed scn_full",
            "qst_letter Affects scn_plain",
        ]
    );
    // Any two of the three open the tower, but the kite needs the oil first.
    // With the kite as well, the town is too fond of them for the dim ending.
    assert_eq!(
        listed(&sample("hub")),
        [
            "qst_oil Needed scn_bright",
            "qst_oil Needed scn_dim",
            "qst_song Affects scn_bright",
            "qst_song Needed scn_dim",
            "qst_kite Affects scn_bright",
            "qst_kite RulesOut scn_dim",
        ]
    );
    assert_eq!(listed(&sample("linear")), [""; 0]);
}

#[test]
fn a_quest_that_nothing_looks_at_has_no_effect() {
    let mut project = sample("days");
    let feast = project
        .scenes
        .get_mut(&"scn_feast".parse().unwrap())
        .unwrap();
    let Block::Check { branches, .. } = &mut feast.blocks[1] else {
        panic!("the feast ends with a check")
    };
    branches[0].when = Condition::QuestStatus {
        quest: "qst_bread".parse().unwrap(),
        is: QuestStatus::Completed,
    };
    assert_eq!(
        listed(&project),
        ["qst_bread Needed scn_full", "qst_bread RulesOut scn_plain"]
    );
}

/// Compares with playing every route, on many random stories.
#[test]
fn random_stories_get_the_same_answers_as_playing_everything() {
    let count = std::env::var("STORIES").map_or(6000, |n| n.parse().unwrap());
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get() as u64);
    let seen = std::sync::Mutex::new([0_u32; 5]);
    std::thread::scope(|scope| {
        for thread in 0..threads {
            let seen = &seen;
            scope.spawn(move || {
                for seed in (thread..count).step_by(threads as usize) {
                    let counts = compare(seed);
                    let mut seen = seen.lock().unwrap();
                    for (all, some) in seen.iter_mut().zip(counts) {
                        *all += some;
                    }
                }
            });
        }
    });
    let seen = seen.into_inner().unwrap();
    println!("needed, rules out, affects, nothing, without the quest: {seen:?}");
    // Guards against the stories becoming too dull to prove anything.
    assert!(seen.iter().all(|&n| u64::from(n) > count / 400), "{seen:?}");
}

fn compare(seed: u64) -> [u32; 5] {
    let project = random_story(seed);
    let mut counts = [0; 5];
    let Some((comes, completable)) = oracle::endings(&project) else {
        return counts;
    };
    let found = effects(&project, Limits::default());
    let known = |e: &QuestEffect| comes.contains_key(&(e.quest.clone(), e.ending.clone()));
    assert!(
        found.iter().all(known),
        "story {seed}: an ending nobody gets to"
    );
    for ((quest, ending), &comes) in &comes {
        let Comes {
            with_it_completed: with,
            without,
        } = comes;
        let effect = found
            .iter()
            .find(|e| (&e.quest, &e.ending) == (quest, ending));
        let effect = effect.map(|e| e.effect);
        let can_complete = completable.contains(quest);
        let (kind, is_right) = match effect {
            Some(Effect::Needed) => (0, with && !without),
            Some(Effect::RulesOut) => (1, !with && without && can_complete),
            Some(Effect::Affects) => (2, without && (with || !can_complete)),
            None => (3, true),
            Some(Effect::NotProven) => (4, false),
        };
        assert!(
            is_right,
            "story {seed}: {quest} {effect:?} {ending}, {comes:?}"
        );
        counts[kind] += 1;

        // Without a say in it, another quest's or no quest's ending must still come when the quest's
        // scenes are closed.
        let is_own = project.scenes[ending].quest.as_ref() == Some(quest);
        if effect.is_none() && !is_own && is_apart(&project, quest.as_str()) {
            let mut without_quest = project.clone();
            for scene in without_quest.scenes.values_mut() {
                if scene.quest.as_ref() == Some(quest) {
                    scene.open = None;
                }
            }
            let (still, _) =
                oracle::endings(&without_quest).expect("closing scenes makes it smaller");
            assert!(
                still.contains_key(&(quest.clone(), ending.clone())),
                "story {seed}: {quest} {ending}"
            );
            counts[4] += 1;
        }

        // Stopping early may leave it open, but never claims anything else.
        for states in [0, 3, 20] {
            let limits = Limits {
                states_per_search: states,
                ..Limits::default()
            };
            let quick = effects(&project, limits);
            let quick = quick
                .iter()
                .find(|e| (&e.quest, &e.ending) == (quest, ending));
            let quick = quick.map(|e| e.effect);
            assert!(
                quick == effect || quick == Some(Effect::NotProven),
                "story {seed}: {quest} {quick:?} {ending} within {states}, but {effect:?}"
            );
        }
    }
    counts
}

/// Whether a quest has scenes, all of which are only reached by walking in.
fn is_apart(project: &Project, quest: &str) -> bool {
    let is_own = |scene: &Scene| scene.quest.as_ref().is_some_and(|q| q.as_str() == quest);
    let own: Vec<&str> = project
        .scenes
        .iter()
        .filter(|(_, scene)| is_own(scene))
        .map(|(id, _)| id.as_str())
        .collect();
    let start = project.settings.start.as_ref().unwrap();
    !own.is_empty()
        && !own.contains(&start.as_str())
        && project.scenes.values().all(|scene| {
            let json = serde_json::to_value((&scene.blocks, &scene.next)).unwrap();
            let links = links(&json);
            links.is_empty() || !is_own(scene) && links.iter().all(|to| !own.contains(&to.as_str()))
        })
}

fn links(json: &serde_json::Value) -> Vec<String> {
    use serde_json::Value;
    match json {
        Value::Array(list) => list.iter().flat_map(links).collect(),
        // A condition or effect also names scenes, but never as an only field.
        Value::Object(map) => match map.get("scene") {
            Some(Value::String(id))
                if map.len() == 1 || map.get("type") == Some(&"visit".into()) =>
            {
                vec![id.clone()]
            }
            _ => map.values().flat_map(links).collect(),
        },
        _ => vec![],
    }
}

/// Run with: cargo test --release -p continuit-core --test endings -- --ignored --nocapture
#[test]
#[ignore = "measures speed"]
fn speed_on_large_stories() {
    for (quests, linked) in [(40, false), (600, false), (8, true), (12, true), (30, true)] {
        let project = random::hub(quests, linked);
        let story = Story::new(&project);
        let started = std::time::Instant::now();
        let found = quest_effects(&project, &story, Limits::default());
        let open = found
            .iter()
            .filter(|e| e.effect == Effect::NotProven)
            .count();
        println!(
            "{quests} quests, linked: {linked}: {:?}, {} effects, {open} not proven",
            started.elapsed(),
            found.len()
        );
    }
}
