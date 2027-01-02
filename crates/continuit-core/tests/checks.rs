use continuit_core::checks::{AlertKind, check};
use continuit_core::model::*;
use continuit_core::story::Story;
use serde_json::{Value, json};

fn from<T: serde::de::DeserializeOwned>(json: Value) -> T {
    serde_json::from_value(json).unwrap()
}

/// A finished story in one scene, with the given blocks.
fn project(blocks: Value) -> Project {
    let mut project = Project::new("Test");
    project.settings.start = Some("scn_a".parse().unwrap());
    project.settings.last_day = Some(5);
    project.world.stats = from(json!([
        {"id": "stt_n", "name": "", "min": 0, "start": 0, "max": 10}
    ]));
    let scene = json!({"name": "", "blocks": blocks, "next": "ending"});
    project.scenes.insert("scn_a".parse().unwrap(), from(scene));
    project
}

fn alerts(project: &Project) -> Vec<(String, AlertKind)> {
    check(project, &Story::new(project))
        .into_iter()
        .map(|alert| (alert.place.id().to_owned(), alert.kind))
        .collect()
}

fn n(compare: &str, value: i32) -> Value {
    json!({"type": "stat", "stat": "stt_n", "compare": compare, "value": value})
}

fn day(compare: &str, value: i32) -> Value {
    json!({"type": "day", "compare": compare, "value": value})
}

fn is_contradiction(condition: Value) -> bool {
    let found = alerts(&project(json!([
        {"type": "trigger", "id": "blk_1", "when": condition, "effects": []}
    ])));
    found.contains(&("blk_1".into(), AlertKind::Contradiction))
}

#[test]
fn contradictions_are_found_exactly() {
    let all = |of: Value| json!({"type": "all", "of": of});
    let any = |of: Value| json!({"type": "any", "of": of});
    let not = |of: Value| json!({"type": "not", "of": of});
    let two = |of: Value| json!({"type": "atLeast", "count": 2, "of": of});

    for impossible in [
        n(">", 10),
        n("<", 0),
        n("==", 11),
        day("<", 1),
        all(json!([n(">", 4), n("<", 5)])),
        all(json!([n("!=", 3), n(">", 2), n("<", 4)])),
        all(json!([any(json!([n("==", 1), n("==", 2)])), n(">", 5)])),
        two(json!([n("==", 1), n("==", 2), n("==", 3)])),
        two(json!([n("==", 1)])),
        not(n(">=", 0)),
        not(any(json!([n("<", 5), n(">=", 5)]))),
        any(json!([])),
        // The clash is between two different things.
        all(json!([
            any(json!([n("==", 1), day("==", 2)])),
            n("!=", 1),
            day("!=", 2)
        ])),
    ] {
        assert!(is_contradiction(impossible.clone()), "missed {impossible}");
    }
    for possible in [
        n(">=", 10),
        n("!=", 0),
        all(json!([n(">", 4), n("<", 6)])),
        all(json!([n("!=", 3), n(">", 2)])),
        two(json!([n("==", 1), n("<", 5), n(">", 5)])),
        not(n(">=", 10)),
        all(json!([])),
        // Cannot happen in this story, but not because of the condition itself.
        json!({"type": "scenePlayed", "scene": "scn_a", "is": true}),
        // Refers to something missing, which is its own alert.
        json!({"type": "flag", "flag": "flg_gone", "is": true}),
        not(json!({"type": "flag", "flag": "flg_gone", "is": true})),
    ] {
        assert!(
            !is_contradiction(possible.clone()),
            "false alarm {possible}"
        );
    }
}

/// Compares the answer with trying every value, for many random conditions.
#[test]
fn how_often_a_scene_was_played_can_contradict_itself() {
    let times = |compare: &str, value: u32| json!({"type": "timesPlayed", "scene": "scn_a", "compare": compare, "value": value});
    let both = |a: Value, b: Value| json!({"type": "all", "of": [a, b]});
    let never = json!({"type": "scenePlayed", "scene": "scn_a", "is": false});
    assert!(is_contradiction(times("<", 0)));
    assert!(is_contradiction(both(times(">=", 3), never.clone())));
    assert!(is_contradiction(both(times(">", 3), times("<", 4))));
    for possible in [times(">", 1000), times("!=", 0), both(times("<", 3), never)] {
        assert!(!is_contradiction(possible.clone()), "{possible}");
    }
}

#[test]
fn contradictions_agree_with_brute_force() {
    fn random(rng: &mut fastrand::Rng, depth: u8) -> Value {
        if depth == 0 || rng.u8(..3) == 0 {
            let compare = *rng.choice(&["==", "!=", "<", "<=", ">", ">="]).unwrap();
            return if rng.bool() {
                n(compare, rng.i32(-1..12))
            } else {
                day(compare, rng.i32(0..7))
            };
        }
        let of: Vec<_> = (0..rng.u8(1..4)).map(|_| random(rng, depth - 1)).collect();
        match rng.u8(..4) {
            0 => json!({"type": "not", "of": of[0]}),
            1 => json!({"type": "any", "of": of}),
            2 => json!({"type": "atLeast", "count": rng.u32(0..4), "of": of}),
            _ => json!({"type": "all", "of": of}),
        }
    }
    fn holds(condition: &Value, n: i64, today: i64) -> bool {
        let of = |i: usize| holds(&condition["of"][i], n, today);
        let true_count = || {
            let len = condition["of"].as_array().unwrap().len();
            (0..len).filter(|&i| of(i)).count()
        };
        match condition["type"].as_str().unwrap() {
            "not" => !holds(&condition["of"], n, today),
            "any" => true_count() > 0,
            "all" => true_count() == condition["of"].as_array().unwrap().len(),
            "atLeast" => true_count() as u64 >= condition["count"].as_u64().unwrap(),
            kind => {
                let actual = if kind == "day" { today } else { n };
                let value = condition["value"].as_i64().unwrap();
                match condition["compare"].as_str().unwrap() {
                    "==" => actual == value,
                    "!=" => actual != value,
                    "<" => actual < value,
                    "<=" => actual <= value,
                    ">" => actual > value,
                    _ => actual >= value,
                }
            }
        }
    }

    let mut rng = fastrand::Rng::with_seed(5);
    let mut impossible = 0;
    for _ in 0..3000 {
        let condition = random(&mut rng, 3);
        let ever = (0..=10).any(|n| (1..=5).any(|day| holds(&condition, n, day)));
        assert_eq!(is_contradiction(condition.clone()), !ever, "{condition}");
        impossible += usize::from(!ever);
    }
    assert!((200..2800).contains(&impossible), "{impossible}");
}

#[test]
fn a_tangled_condition_is_given_the_benefit_of_the_doubt() {
    let mut project = project(json!([]));
    let ids: Vec<_> = (0..40).map(|i| format!("flg_{i}")).collect();
    project.world.flags = ids
        .iter()
        .map(|id| from(json!({"id": id, "name": ""})))
        .collect();
    let on: Vec<_> = ids
        .iter()
        .map(|id| json!({"type": "flag", "flag": id, "is": true}))
        .collect();
    let at_least = |count: u32| json!({"type": "atLeast", "count": count, "of": on});
    // Both 21 or more and not 20 or more: impossible, but slow to rule out.
    let when = json!({"type": "all", "of": [at_least(21), {"type": "not", "of": at_least(20)}]});
    let scene = json!({"name": "", "next": "ending", "blocks": [
        {"type": "trigger", "id": "blk_1", "when": when, "effects": []}]});
    project.scenes.insert("scn_a".parse().unwrap(), from(scene));
    let kinds: Vec<_> = alerts(&project).into_iter().map(|(_, kind)| kind).collect();
    assert!(!kinds.contains(&AlertKind::Contradiction));
}

#[test]
fn unfinished_links_are_reported_only_where_play_can_get_to_them() {
    let unfinished = |blocks: Value, next: Value| {
        let mut project = project(json!([]));
        let mut scene = json!({"name": "", "blocks": blocks});
        if !next.is_null() {
            scene["next"] = next;
        }
        project.scenes.insert("scn_a".parse().unwrap(), from(scene));
        alerts(&project)
            .into_iter()
            .filter(|(_, kind)| *kind == AlertKind::Unfinished)
            .map(|(id, _)| id)
            .collect::<Vec<_>>()
    };
    let none = Value::Null;
    let choice = |to: Value| {
        json!([{"type": "choice", "id": "blk_1", "options": [
            {"id": "opt_1", "text": "", "to": "leave"},
            {"id": "opt_2", "text": "", "to": to}]}])
    };
    let check = |branches: Value| json!([{"type": "check", "id": "blk_1", "branches": branches}]);
    let branch = |id: &str, when: Value| json!({"id": id, "when": when, "to": "leave"});

    assert_eq!(unfinished(json!([]), none.clone()), ["scn_a"]);
    assert_eq!(unfinished(choice(json!("leave")), none.clone()), [""; 0]);
    assert_eq!(
        unfinished(choice(json!("continue")), none.clone()),
        ["scn_a"]
    );
    assert_eq!(unfinished(choice(json!("unset")), none.clone()), ["opt_2"]);
    let empty = json!([{"type": "choice", "id": "blk_1", "options": []}]);
    assert_eq!(unfinished(empty, json!("ending")), ["blk_1"]);
    // One branch leaves a gap. Two that cover everything do not.
    let low = branch("brn_1", n("<", 5));
    let high = branch("brn_2", n(">=", 5));
    assert_eq!(unfinished(check(json!([low])), none.clone()), ["blk_1"]);
    assert_eq!(unfinished(check(json!([low, high])), none), [""; 0]);
}

#[test]
fn an_empty_project_only_needs_a_start() {
    let expected = [("settings".to_owned(), AlertKind::Unfinished)];
    assert_eq!(alerts(&Project::new("Empty")), expected);
}

#[test]
fn never_set_looks_at_whether_a_change_can_do_anything() {
    let never_set = |effects: Value| {
        let mut project = project(json!([
            {"type": "trigger", "id": "blk_1", "when": n(">", 0), "effects": effects}
        ]));
        project.settings.last_day = None;
        alerts(&project) == [("stt_n".to_owned(), AlertKind::NeverSet)]
    };
    let adjust = |by: i32| json!([{"type": "adjustStat", "stat": "stt_n", "by": by}]);
    assert!(never_set(json!([])));
    assert!(never_set(adjust(-1)), "already at its lowest");
    assert!(!never_set(adjust(1)));
}

#[test]
fn quests_days_and_locked_areas_count_as_things_to_set() {
    let mut project = project(json!([
        {"type": "trigger", "id": "blk_1", "when": day(">", 1), "effects": []},
        {"type": "trigger", "id": "blk_2", "effects": [],
         "when": {"type": "questStatus", "quest": "qst_q", "is": "active"}},
        {"type": "trigger", "id": "blk_3", "effects": [],
         "when": {"type": "areaUnlocked", "area": "are_open", "is": true}}
    ]));
    project.world.stats.clear();
    project.world.quests = from(json!([{"id": "qst_q", "name": ""}]));
    project.world.areas = from(json!([
        {"id": "are_open", "name": "", "unlocked": true},
        {"id": "are_shut", "name": "", "unlocked": false},
        {"id": "are_unused", "name": "", "unlocked": false}
    ]));
    let walk_in = json!({"name": "", "area": "are_shut", "open": {}, "next": "leave"});
    project
        .scenes
        .insert("scn_b".parse().unwrap(), from(walk_in));
    assert_eq!(
        alerts(&project),
        ["are_shut", "qst_q", "settings"].map(|id| (id.to_owned(), AlertKind::NeverSet))
    );
}

#[test]
fn a_mistake_is_placed_on_its_option_or_branch_and_listed_once() {
    let mut project = project(json!([
        {"type": "choice", "id": "blk_1", "options": [
            {"id": "opt_1", "text": "", "to": "continue", "effects": [
                {"type": "setFlag", "flag": "flg_gone", "value": true},
                {"type": "setFlag", "flag": "flg_gone", "value": false}]}]},
        {"type": "check", "id": "blk_2", "otherwise": {"scene": "scn_gone"}, "branches": [
            {"id": "brn_1", "to": "leave",
             "when": {"type": "npcStatus", "npc": "npc_gone", "is": "dead"}}]}
    ]));
    project.world.stats.clear();
    let missing = |place: &str, id: &str| (place.to_owned(), AlertKind::Missing(id.into()));
    assert_eq!(
        alerts(&project),
        [
            missing("opt_1", "flg_gone"),
            missing("brn_1", "npc_gone"),
            missing("blk_2", "scn_gone"),
        ]
    );
}

/// Run with: cargo test --release -p continuit-core --test checks -- --ignored --nocapture
#[test]
#[ignore = "measures speed"]
fn speed_on_a_large_story() {
    let mut project = project(json!([]));
    project.world.flags = (0..1000)
        .map(|i| from(json!({"id": format!("flg_{i}"), "name": ""})))
        .collect();
    for i in 0..2000 {
        let flag = |offset: usize| format!("flg_{}", (i * 7 + offset) % 1000);
        let is = |offset: usize| json!({"type": "flag", "flag": flag(offset), "is": true});
        let when =
            json!({"type": "all", "of": [is(0), {"type": "any", "of": [is(1), is(2)]}, n(">", 2)]});
        let mut blocks: Vec<_> = (0..15)
            .map(|b| {
                json!({"type": "dialogue", "id": format!("blk_{i}_{b}"), "speaker": "player",
                "text": "Some words to say here.", "when": when})
            })
            .collect();
        blocks.push(
            json!({"type": "choice", "id": format!("blk_{i}_c"), "options": (0..3)
            .map(|o| json!({"id": format!("opt_{i}_{o}"), "text": "", "when": when,
                "effects": [{"type": "setFlag", "flag": flag(o), "value": true}],
                "to": {"scene": format!("scn_{}", (i + o + 1) % 2000)}}))
            .collect::<Vec<_>>()}),
        );
        let scene = json!({"name": "", "blocks": blocks});
        let id = format!("scn_{i}").parse().unwrap();
        project.scenes.insert(id, from(scene));
    }
    let started = std::time::Instant::now();
    let story = Story::new(&project);
    let compiled = started.elapsed();
    let alerts = check(&project, &story);
    println!(
        "2,000 scenes, 32,000 blocks: compile {compiled:?}, check {:?}, {} alerts",
        started.elapsed() - compiled,
        alerts.len()
    );
}

#[test]
fn a_value_in_a_text_is_used_and_has_to_exist() {
    let line = |text: &str| json!({"type": "dialogue", "id": "blk_1", "speaker": "narrator", "text": text});
    let change = json!({"type": "trigger", "id": "blk_2", "effects": [
        {"type": "adjustStat", "stat": "stt_n", "by": 1}, {"type": "advanceDay", "by": 1}
    ]});
    let found = |text| alerts(&project(json!([line(text), change])));
    assert_eq!(
        found("Nothing."),
        [("stt_n".into(), AlertKind::NeverChecked)]
    );
    assert_eq!(found("{stt_n}, {player}, {day} and \\{Coins}"), []);
    assert_eq!(
        found("{stt_n}{itm_gone}{Coins}"),
        [
            ("blk_1".into(), AlertKind::Missing("itm_gone".into())),
            ("blk_1".into(), AlertKind::UnknownValue("Coins".into())),
        ]
    );

    let mut story = project(json!([
        {"type": "choice", "id": "blk_1", "prompt": "{day}", "options": [
            {"id": "opt_1", "text": "{oops}{stt_n}", "to": "continue"}
        ]}
    ]));
    story.settings.last_day = None;
    let found = alerts(&story);
    assert!(found.contains(&("blk_1".into(), AlertKind::NoDayCounter)));
    assert!(found.contains(&("opt_1".into(), AlertKind::UnknownValue("oops".into()))));
}
