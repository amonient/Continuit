mod oracle;

use continuit_core::deep::{Limits, check};
use continuit_core::model::*;
use continuit_core::story::Story;
use fastrand::Rng;
use oracle::{Results, deep_checks, deep_findings};
use serde_json::{Value, json};
use std::sync::atomic::AtomicBool;
use std::time::Instant;

fn from<T: serde::de::DeserializeOwned>(json: Value) -> T {
    serde_json::from_value(json).unwrap()
}

fn project(world: Value, scenes: Value) -> Project {
    let mut project = Project::new("Test");
    project.settings.start = Some("scn_0".parse().unwrap());
    let list = |name: &str| world.get(name).cloned().unwrap_or(json!([]));
    project.world = World {
        chapters: vec![],
        quests: from(list("quests")),
        npcs: from(list("npcs")),
        items: from(list("items")),
        factions: from(list("factions")),
        stats: from(list("stats")),
        areas: from(list("areas")),
        flags: from(list("flags")),
    };
    project.scenes = from(scenes);
    project
}

fn at_most(states: usize) -> Limits<'static> {
    Limits {
        states_per_search: states,
        ..Limits::default()
    }
}

// ---- Random stories ----

fn pick<'a>(rng: &mut Rng, from: &[&'a str]) -> &'a str {
    from[rng.usize(..from.len())]
}

fn condition(rng: &mut Rng, scenes: usize, depth: u8) -> Value {
    if depth > 0 && rng.u8(..3) == 0 {
        let of: Vec<_> = (0..rng.u8(1..4))
            .map(|_| condition(rng, scenes, depth - 1))
            .collect();
        return match rng.u8(..4) {
            0 => json!({"type": "not", "of": of[0]}),
            1 => json!({"type": "atLeast", "count": rng.u8(1..3), "of": of}),
            2 => json!({"type": "any", "of": of}),
            _ => json!({"type": "all", "of": of}),
        };
    }
    let compare = pick(rng, &["==", "!=", "<", ">="]);
    let quest = pick(rng, &["qst_a", "qst_b"]);
    match rng.u8(..10) {
        0..3 => json!({"type": "flag", "flag": pick(rng, &["flg_x", "flg_y"]), "is": rng.bool()}),
        3 => json!({"type": "stat", "stat": "stt_n", "compare": compare, "value": rng.i32(-1..3)}),
        4 => json!({"type": "day", "compare": compare, "value": rng.u8(1..4)}),
        5 => json!({"type": "npcIn", "npc": "npc_m", "area": pick(rng, &["are_p", "are_q"])}),
        6 => json!({"type": "npcStatus", "npc": "npc_m", "is": pick(rng, &["alive", "dead"])}),
        7 => json!({"type": "questStatus", "quest": quest,
            "is": pick(rng, &["notStarted", "active", "completed", "failed"])}),
        8 => json!({"type": "questStage", "quest": "qst_a", "compare": compare,
            "stage": pick(rng, &["stg_1", "stg_2"])}),
        _ => json!({"type": "scenePlayed", "scene": format!("scn_{}", rng.usize(..scenes)),
            "is": rng.bool()}),
    }
}

fn effects(rng: &mut Rng) -> Value {
    let quest = pick(rng, &["qst_a", "qst_b"]);
    (0..rng.u8(0..3))
        .map(|_| match rng.u8(..10) {
            0..3 => json!({"type": "setFlag", "flag": pick(rng, &["flg_x", "flg_y"]),
                "value": rng.u8(..4) > 0}),
            3 => json!({"type": "adjustStat", "stat": "stt_n", "by": rng.i32(-2..3)}),
            4 => json!({"type": "advanceDay", "by": 1}),
            5 => json!({"type": "moveNpc", "npc": "npc_m", "to": pick(rng, &["are_p", "are_q"])}),
            6 => json!({"type": "setNpcStatus", "npc": "npc_m",
                "status": pick(rng, &["alive", "dead", "missing"])}),
            7 => json!({"type": "setQuestStatus", "quest": quest,
                "status": pick(rng, &["active", "completed", "completed", "failed"])}),
            8 => json!({"type": "setQuestStage", "quest": "qst_a",
                "stage": pick(rng, &["stg_1", "stg_2"])}),
            _ => json!({"type": "setAreaUnlocked", "area": "are_q", "unlocked": rng.u8(..4) > 0}),
        })
        .collect()
}

fn random_story(seed: u64) -> Project {
    let rng = &mut Rng::with_seed(seed);
    let scenes = rng.usize(2..8);
    // Fewer links make for more, smaller groups of scenes.
    let links = rng.u8(0..5);
    let to = |rng: &mut Rng, in_block: bool| match rng.u8(..8) {
        n if n < links => json!({"scene": format!("scn_{}", rng.usize(..scenes))}),
        4 | 5 if in_block => json!("continue"),
        6 if rng.bool() => json!("unset"),
        _ => json!("leave"),
    };
    let mut all = json!({});
    for index in 0..scenes {
        let blocks: Vec<_> = (0..rng.usize(0..4))
            .map(|b| {
                let id = format!("blk_{index}_{b}");
                match rng.u8(..4) {
                    0 => {
                        let mut line = json!({"type": "dialogue", "id": id, "text": "",
                            "speaker": {"npc": "npc_m"}});
                        if rng.bool() {
                            line["when"] = condition(rng, scenes, 1);
                        }
                        if rng.u8(..3) == 0 {
                            line["presence"] = json!(pick(rng, &["remote", "flashback"]));
                        }
                        line
                    }
                    1 => {
                        let mut trigger =
                            json!({"type": "trigger", "id": id, "effects": effects(rng)});
                        if rng.bool() {
                            trigger["when"] = condition(rng, scenes, 1);
                        }
                        trigger
                    }
                    2 => {
                        let options: Vec<_> = (0..rng.usize(1..4))
                            .map(|o| {
                                let mut option = json!({"id": format!("opt_{index}_{b}_{o}"),
                                    "text": "", "effects": effects(rng), "to": to(rng, true)});
                                if rng.bool() {
                                    option["when"] = condition(rng, scenes, 1);
                                }
                                option
                            })
                            .collect();
                        json!({"type": "choice", "id": id, "options": options})
                    }
                    _ => {
                        let branches: Vec<_> = (0..rng.usize(1..3))
                            .map(|o| {
                                json!({"id": format!("brn_{index}_{b}_{o}"),
                                    "when": condition(rng, scenes, 1), "to": to(rng, true)})
                            })
                            .collect();
                        json!({"type": "check", "id": id, "branches": branches,
                            "otherwise": to(rng, true)})
                    }
                }
            })
            .collect();
        let next = if index == scenes - 1 || rng.u8(..8) == 0 {
            json!("ending")
        } else {
            to(rng, false)
        };
        let mut scene = json!({"name": "", "blocks": blocks, "next": next,
            "repeatable": rng.bool()});
        // Most stories need an easy way to finish, or every one is hopeless.
        let last = index == scenes - 1;
        if last || rng.u8(..3) > 0 {
            let mut open = json!({});
            if rng.u8(..if last { 4 } else { 2 }) == 0 {
                open["when"] = condition(rng, scenes, 2);
            }
            if rng.u8(..5) == 0 {
                open["until"] = condition(rng, scenes, 1);
            }
            scene["open"] = open;
        }
        if rng.u8(..3) == 0 {
            scene["quest"] = json!(pick(rng, &["qst_a", "qst_b"]));
        }
        if rng.u8(..3) > 0 {
            scene["area"] = json!(pick(rng, &["are_p", "are_p", "are_q"]));
        }
        all[format!("scn_{index}")] = scene;
    }
    let availability = |rng: &mut Rng| {
        let mut availability = json!({});
        for field in ["when", "until"] {
            if rng.u8(..3) == 0 {
                availability[field] = condition(rng, scenes, 1);
            }
        }
        availability
    };
    let world = json!({
        "flags": [{"id": "flg_x", "name": ""}, {"id": "flg_y", "name": "", "start": rng.bool()}],
        "stats": [{"id": "stt_n", "name": "", "min": -1, "start": 0, "max": 2}],
        "areas": [{"id": "are_p", "name": "", "unlocked": true},
            {"id": "are_q", "name": "", "unlocked": rng.bool()}],
        "npcs": [{"id": "npc_m", "name": "", "area": "are_p"}],
        "quests": [
            {"id": "qst_a", "name": "", "availability": availability(rng),
             "stages": [{"id": "stg_1", "name": ""}, {"id": "stg_2", "name": ""}]},
            {"id": "qst_b", "name": "", "availability": availability(rng)}]
    });
    let mut project = project(world, all);
    project.settings.last_day = Some(3);
    project
}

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

/// A hub with side quests of three scenes each, and an ending.
fn hub(quests: usize, reputation: bool) -> Project {
    let mut scenes = json!({
        "scn_0": {"name": "", "next": "leave"},
        "scn_end": {"name": "", "open": {}, "next": "ending"}
    });
    let mut all = vec![];
    for q in 0..quests {
        let id = format!("qst_{q}");
        all.push(json!({"id": id, "name": "", "stages": [{"id": format!("stg_{q}"), "name": ""}]}));
        let is = |status: &str| json!({"type": "questStatus", "quest": id, "is": status});
        let set = |status: &str| json!({"type": "setQuestStatus", "quest": id, "status": status});
        let mut done = vec![set("completed")];
        if reputation {
            done.push(json!({"type": "adjustStat", "stat": "stt_n", "by": 1}));
        }
        scenes[format!("scn_{q}_ask")] = json!({"name": "", "quest": id, "repeatable": true,
            "open": {"when": is("notStarted")}, "blocks": [
                {"type": "choice", "id": format!("blk_{q}"), "options": [
                    {"id": format!("opt_{q}_yes"), "text": "", "effects": [set("active")], "to": "leave"},
                    {"id": format!("opt_{q}_no"), "text": "", "to": "leave"}]}]});
        scenes[format!("scn_{q}_do")] = json!({"name": "", "quest": id, "next": "leave",
            "open": {"when": is("active")}, "blocks": [
                {"type": "trigger", "id": format!("blk_{q}_do"), "effects": done}]});
        scenes[format!("scn_{q}_after")] = json!({"name": "", "quest": id, "next": "leave",
            "open": {"when": is("completed")}});
    }
    let mut world = json!({"quests": all});
    if reputation {
        world["stats"] = json!([{"id": "stt_n", "name": "", "min": 0, "start": 0, "max": quests}]);
        scenes["scn_end"]["open"]["when"] =
            json!({"type": "stat", "stat": "stt_n", "compare": ">=", "value": quests / 2});
    }
    project(world, scenes)
}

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
