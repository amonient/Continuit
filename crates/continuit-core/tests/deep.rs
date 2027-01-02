mod oracle;
mod random;

use continuit_core::deep::{Limits, check};
use continuit_core::model::*;
use continuit_core::story::Story;
use oracle::{Results, deep_checks, deep_findings};
use random::{hub, project, random_story};
use serde_json::{Value, json};
use std::sync::atomic::AtomicBool;
use std::time::Instant;

fn at_most(states: usize) -> Limits<'static> {
    Limits {
        states_per_search: states,
        ..Limits::default()
    }
}

// ---- Random stories ----

/// Runs a check on many random stories, using every core.
fn on_random_stories(first: u64, count: u64, check: impl Fn(u64, &Project, Results) + Sync) {
    // Set STORIES to try many more than usual.
    let count = std::env::var("STORIES").map_or(count, |n| n.parse().unwrap());
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get() as u64);
    let found = std::sync::Mutex::new([0_u64; 4]);
    std::thread::scope(|scope| {
        for thread in 0..threads {
            let (check, found) = (&check, &found);
            scope.spawn(move || {
                for seed in (first + thread..first + count).step_by(threads as usize) {
                    let project = random_story(seed);
                    let Some(expected) = deep_findings(&project) else {
                        continue;
                    };
                    let mut found = found.lock().unwrap();
                    found[0] += 1;
                    for (i, kind) in ["softLock scn_0", "softLock opt", "ghost"]
                        .iter()
                        .enumerate()
                    {
                        found[i + 1] += u64::from(expected.keys().any(|e| e.starts_with(kind)));
                    }
                    drop(found);
                    check(seed, &project, expected);
                }
            });
        }
    });
    let found = found.into_inner().unwrap();
    println!("played, never finish, soft-lock on an option, ghost: {found:?}");
    // Guards against the stories becoming too dull to prove anything.
    assert!(found[0] > count / 2, "most were too big: {found:?}");
    assert!(found[1..].iter().all(|&n| n > count / 50), "{found:?}");
}

#[test]
fn random_stories_get_the_same_answers_as_playing_everything() {
    on_random_stories(0, 1500, |seed, project, expected| {
        let (found, not_proven) = deep_checks(project, Limits::default());
        assert_eq!(found, expected, "story {seed}");
        assert!(not_proven.is_empty(), "story {seed}");
    });
}

#[test]
fn the_shortest_path_has_the_fewest_decisions_not_the_fewest_scenes() {
    let line = |id: &str| json!({"type": "dialogue", "id": id, "speaker": "player", "text": ""});
    let choice = |id: &str, options: &[(&str, &str)]| {
        let options: Vec<_> = options
            .iter()
            .map(|(id, to)| json!({"id": id, "text": "", "to": {"scene": to}}))
            .collect();
        json!({"type": "choice", "id": id, "options": options})
    };
    let scene =
        |block: Value, next: &str| json!({"name": "", "blocks": [block], "next": {"scene": next}});
    let project = project(
        json!({"npcs": [{"id": "npc_m", "name": "", "status": "dead"}]}),
        json!({
            "scn_0": {"name": "", "blocks": [choice("blk_0", &[
                ("opt_quick", "scn_quick_1"), ("opt_other", "scn_other_1"), ("opt_talk", "scn_talk_1")])]},
            // Three decisions to the meeting, but only a few scenes.
            "scn_quick_1": {"name": "", "blocks": [choice("blk_q1", &[("opt_q1", "scn_quick_2")])]},
            "scn_quick_2": {"name": "", "blocks": [choice("blk_q2", &[("opt_q2", "scn_meet")])]},
            // Three decisions straight to the ghost.
            "scn_other_1": {"name": "", "blocks": [choice("blk_o1", &[("opt_o1", "scn_other_2")])]},
            "scn_other_2": {"name": "", "blocks": [choice("blk_o2", &[("opt_o2", "scn_ghost")])]},
            // One decision to the meeting, then a lot of listening.
            "scn_talk_1": scene(line("blk_1"), "scn_talk_2"),
            "scn_talk_2": scene(line("blk_2"), "scn_talk_3"),
            "scn_talk_3": scene(line("blk_3"), "scn_talk_4"),
            "scn_talk_4": scene(line("blk_4"), "scn_talk_5"),
            "scn_talk_5": scene(line("blk_5"), "scn_meet"),
            "scn_meet": {"name": "", "blocks": [choice("blk_m", &[("opt_in", "scn_ghost")])]},
            "scn_ghost": {"name": "", "next": "ending", "blocks": [
                {"type": "dialogue", "id": "blk_ghost", "speaker": {"npc": "npc_m"}, "text": ""}]}
        }),
    );
    let expected = Results::from([("ghostSpeaker blk_ghost dead".into(), Some(2))]);
    assert_eq!(deep_findings(&project).unwrap(), expected);
    assert_eq!(deep_checks(&project, Limits::default()).0, expected);
}

#[test]
fn running_out_of_time_never_leads_to_a_false_claim() {
    on_random_stories(1_000_000, 700, |seed, project, expected| {
        for states in [0, 1, 3, 10, 40] {
            // This also plays the path to every soft-lock and ghost.
            let (found, open) = deep_checks(project, at_most(states));
            // It may still doubt what a full search is sure is broken, but
            // not the other way round.
            let doubted = |result: &str| format!("{result} unfinished");
            let is_known = |e: &str| found.contains_key(e) || found.contains_key(&doubted(e));
            for (result, decisions) in &found {
                if !result.starts_with("softLock") {
                    let sure = result.trim_end_matches(" unfinished");
                    let fewest = expected.get(result).or_else(|| expected.get(sure));
                    assert!(fewest.is_some_and(|f| f <= decisions), "{seed}: {result}");
                }
            }
            for result in expected.keys().filter(|e| !is_known(e)) {
                let mut words = result.split(' ');
                let (kind, id) = (words.next().unwrap(), words.next().unwrap());
                let is_open = match kind {
                    "softLock" => open.soft_locks,
                    "ghostSpeaker" => {
                        let same_line = format!("ghostSpeaker {id} ");
                        open.speakers.iter().any(|p| p.id() == id)
                            || found.keys().any(|f| f.starts_with(&same_line))
                    }
                    _ => open.unreachable.iter().any(|p| {
                        // Nothing inside a scene is listed until it is reached.
                        let scene = p.id().strip_prefix("scn_");
                        p.id() == id || scene.is_some_and(|s| id.split('_').nth(1) == Some(s))
                    }),
                };
                assert!(is_open, "{seed}, {states} states: {result} was passed over");
            }
        }
    });
}

// ---- Large stories ----

fn timed(name: &str, project: &Project, limits: Limits) -> continuit_core::deep::Report {
    let story = Story::new(project);
    let started = Instant::now();
    let report = check(project, &story, limits);
    println!(
        "{name}: {:?}, {} findings, proven: {}",
        started.elapsed(),
        report.findings.len(),
        report.not_proven.is_empty()
    );
    report
}

#[test]
fn independent_side_quests_are_proven_however_many_there_are() {
    // Played in every combination, these would have more than 10^100 states.
    let report = timed("300 separate quests", &hub(300, false), at_most(1000));
    assert_eq!(report, Default::default());
}

#[test]
fn a_scene_that_every_quest_visits_does_not_tie_them_together() {
    let mut project = hub(300, false);
    let shared: Scene = serde_json::from_value(json!({"name": "", "next": "return",
        "blocks": [{"type": "choice", "id": "blk_shared", "options": [
            {"id": "opt_shared", "text": "", "to": "return"}]}]}))
    .unwrap();
    for (id, scene) in &mut project.scenes {
        if id.as_str().ends_with("_do") {
            let visit = json!({"type": "visit", "id": format!("blk_{id}"), "scene": "scn_shared"});
            scene
                .blocks
                .insert(0, serde_json::from_value(visit).unwrap());
        }
    }
    project.scenes.insert("scn_shared".parse().unwrap(), shared);
    let report = timed("300 quests with a shared scene", &project, at_most(1000));
    assert_eq!(report, Default::default());
}

#[test]
fn choices_that_no_longer_matter_are_forgotten() {
    // Each chapter sets a flag and checks it once: 2^200 combinations.
    let chapters = 200;
    let mut scenes = json!({"scn_end": {"name": "", "next": "ending"}});
    let mut flags = vec![];
    for i in 0..chapters {
        let flag = format!("flg_{i}");
        flags.push(json!({"id": flag, "name": ""}));
        let next = if i + 1 == chapters {
            "scn_end".into()
        } else {
            format!("scn_{}", i + 1)
        };
        let set = json!([{"type": "setFlag", "flag": flag, "value": true}]);
        scenes[format!("scn_{i}")] = json!({"name": "", "next": {"scene": next}, "blocks": [
            {"type": "choice", "id": format!("blk_{i}_a"), "options": [
                {"id": format!("opt_{i}_yes"), "text": "", "effects": set, "to": "continue"},
                {"id": format!("opt_{i}_no"), "text": "", "to": "continue"}]},
            {"type": "dialogue", "id": format!("blk_{i}_b"), "speaker": "player", "text": "",
             "when": {"type": "flag", "flag": flag, "is": true}},
            {"type": "choice", "id": format!("blk_{i}_c"), "options": [
                {"id": format!("opt_{i}_on"), "text": "", "to": "continue"}]}]});
    }
    let project = project(json!({"flags": flags}), scenes);
    let report = timed("200 chapters", &project, at_most(2000));
    assert_eq!(report, Default::default());
}

#[test]
fn a_tangled_story_is_not_proven_rather_than_guessed_at() {
    // Every quest adds to one reputation that the ending needs.
    let report = timed("40 linked quests", &hub(40, true), at_most(3000));
    assert_eq!(report.findings, []);
    assert!(report.not_proven.soft_locks);
}

#[test]
fn a_story_can_be_left_unchecked() {
    let cancel = AtomicBool::new(true);
    let limits = Limits {
        cancel: Some(&cancel),
        ..Limits::default()
    };
    for project in [hub(2, false), hub(12, true)] {
        let report = check(&project, &Story::new(&project), limits);
        assert_eq!(report.findings, []);
        assert!(report.not_proven.soft_locks && !report.not_proven.unreachable.is_empty());
    }

    let empty = Project::new("Empty");
    let report = check(&empty, &Story::new(&empty), Limits::default());
    assert!(report.findings.is_empty() && report.not_proven.soft_locks);
}

/// Run with: cargo test --release -p continuit-core --test deep -- --ignored --nocapture
#[test]
#[ignore = "measures speed"]
fn speed_on_large_stories() {
    timed(
        "600 separate quests (1,800 scenes)",
        &hub(600, false),
        Limits::default(),
    );
    for quests in [6, 8, 10, 12, 30] {
        let name = format!("{quests} linked quests");
        timed(&name, &hub(quests, true), Limits::default());
    }
}

#[test]
fn a_number_that_cannot_change_takes_no_room() {
    // The flags fill all 64 bits that go together, and the number comes after them.
    let flags: Vec<_> = (0..64)
        .map(|i| json!({"id": format!("flg_{i}"), "name": ""}))
        .collect();
    let mut all: Vec<_> = (0..64)
        .map(|i| json!({"type": "flag", "flag": format!("flg_{i}"), "is": false}))
        .collect();
    all.push(json!({"type": "stat", "stat": "stt_a", "compare": "==", "value": 7}));
    let stat = json!({"id": "stt_a", "name": "", "min": 7, "start": 7, "max": 7});
    let project = project(
        json!({"flags": flags, "stats": [stat]}),
        json!({
            "scn_0": {"name": "", "blocks": [{"type": "check", "id": "blk_a",
                "branches": [{"id": "brn_a", "when": {"type": "all", "of": all}, "to": {"scene": "scn_end"}}],
                "otherwise": "continue"}]},
            "scn_end": {"name": "", "next": "ending"}
        }),
    );
    let (found, not_proven) = deep_checks(&project, Limits::default());
    assert_eq!(found, deep_findings(&project).unwrap());
    assert!(not_proven.is_empty());
}
