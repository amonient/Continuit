//! Checks what the interface is told, on the samples and small stories.

use continuit_core::deep::Limits;
use continuit_core::model::*;
use continuit_core::report::{self, After, Alert, Problem, Route, Routes, Severity};
use continuit_core::store::Store;
use continuit_core::story::Story;
use serde_json::{Value, json};
use std::path::Path;

fn sample(name: &str) -> Project {
    let samples = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../samples");
    Store::open(samples.join(name)).unwrap().1
}

fn scenes(scenes: Value) -> Project {
    let mut project = Project::new("Test");
    project.scenes = serde_json::from_value(scenes).unwrap();
    project.settings.start = Some("scn_a".parse().unwrap());
    project
}

fn all(project: &Project) -> (Vec<Alert>, Routes) {
    let story = Story::new(project);
    let instant = report::instant(project, &story);
    let routes = report::routes(project, &story, &instant, Limits::default());
    (instant, routes)
}

fn route(project: &Project, routes: &Routes, problem: &Problem) -> Route {
    let alert = routes.alerts.iter().find(|a| a.problem == *problem);
    let index = alert.expect("no such alert").route.unwrap();
    routes.route(project, &Story::new(project), index).unwrap()
}

fn choice(options: Value) -> Value {
    json!([{"type": "choice", "id": "blk_c", "options": options}])
}

#[test]
fn a_sound_story_has_no_alerts() {
    for name in ["linear", "hub", "open", "days"] {
        let (instant, routes) = all(&sample(name));
        assert!(instant.is_empty() && routes.alerts.is_empty(), "{name}");
        assert_eq!(routes.not_proven, Default::default(), "{name}");
    }
}

#[test]
fn a_soft_lock_comes_with_every_link_on_the_way() {
    let mut project = sample("linear");
    let search = project
        .scenes
        .get_mut(&"scn_search".parse().unwrap())
        .unwrap();
    let Block::Choice { options, .. } = &mut search.blocks[1] else {
        panic!("not a choice");
    };
    let honest: Condition =
        serde_json::from_value(json!({"type": "flag", "flag": "flg_honest", "is": true})).unwrap();
    options
        .iter_mut()
        .for_each(|o| o.when = Some(honest.clone()));

    let (instant, routes) = all(&project);
    assert_eq!(instant, []);
    let [alert] = &routes.alerts[..] else {
        panic!("{:?}", routes.alerts);
    };
    assert_eq!(
        serde_json::to_value(alert).unwrap(),
        json!({
            "place": {"kind": "scenes", "id": "scn_carriage", "block": "blk_carriage_answer",
                "part": "opt_lie"},
            "severity": "broken",
            "problem": {"type": "softLock"},
            "route": 0
        })
    );
    let route = route(&project, &routes, &Problem::SoftLock);
    assert_eq!(
        serde_json::to_value(route).unwrap(),
        json!({
            "steps": [
                {"type": "start", "scene": "scn_platform"},
                {"type": "pick", "scene": "scn_platform", "block": "blk_platform_letter",
                    "option": "opt_take"},
                {"type": "out", "scene": "scn_platform", "exit": "next", "to": "scn_carriage"},
                {"type": "pick", "scene": "scn_carriage", "block": "blk_carriage_answer",
                    "option": "opt_lie"},
                {"type": "out", "scene": "scn_carriage", "exit": "opt_lie", "to": "scn_guard"}
            ],
            "after": {"type": "noOption", "scene": "scn_search"}
        })
    );
}

#[test]
fn the_way_there_can_lead_through_free_roam_and_checks() {
    let project = scenes(json!({
        "scn_a": {"name": "", "blocks": [{"type": "check", "id": "blk_k", "branches": []
            , "otherwise": "leave"}]},
        "scn_b": {"name": "", "open": {}, "blocks": choice(json!([
            {"id": "opt_end", "text": "", "to": {"scene": "scn_end"}},
            {"id": "opt_stay", "text": "", "to": "leave"}]))},
        "scn_end": {"name": "", "next": "ending"}
    }));
    let (_, routes) = all(&project);
    let route = route(&project, &routes, &Problem::SoftLock);
    assert_eq!(route.after, After::NothingOpen);
    assert_eq!(
        serde_json::to_value(route.steps).unwrap(),
        json!([
            {"type": "start", "scene": "scn_a"},
            {"type": "out", "scene": "scn_a", "exit": "blk_k:otherwise", "to": null},
            {"type": "enter", "scene": "scn_b"},
            {"type": "pick", "scene": "scn_b", "block": "blk_c", "option": "opt_stay"},
            {"type": "out", "scene": "scn_b", "exit": "opt_stay", "to": null}
        ])
    );
}

#[test]
fn a_new_project_is_unfinished_rather_than_broken() {
    let project = scenes(json!({
        "scn_a": {"name": ""},
        "scn_b": {"name": "", "next": "ending"}
    }));
    let (instant, routes) = all(&project);
    let alerts: Vec<_> = instant.iter().chain(&routes.alerts).collect();
    assert!(alerts.iter().all(|a| a.severity == Severity::Warning));
    let told: Vec<_> = alerts
        .iter()
        .map(|a| (a.place.id.as_str(), a.problem.clone()))
        .collect();
    assert_eq!(
        told,
        [
            ("scn_a", Problem::Unfinished),
            ("scn_b", Problem::Unreachable { unfinished: true })
        ]
    );
}

#[test]
fn a_story_that_cannot_end_is_broken_once_every_link_is_decided() {
    let project = scenes(json!({"scn_a": {"name": "", "next": "leave"}}));
    let (_, routes) = all(&project);
    assert_eq!(routes.alerts[0].problem, Problem::NeverEnds);
    assert_eq!(routes.alerts[0].severity, Severity::Broken);
    let route = route(&project, &routes, &Problem::NeverEnds);
    assert_eq!((route.steps.len(), route.after), (2, After::NothingOpen));
}

#[test]
fn what_time_picks_has_to_be_an_option() {
    let problems = |option: &str| {
        let mut blocks = choice(json!([{"id": "opt_1", "text": "", "to": {"scene": "scn_end"}}]));
        blocks[0]["timeLimit"] = json!({"seconds": 5, "option": option});
        let project = scenes(json!({
            "scn_a": {"name": "", "blocks": blocks},
            "scn_end": {"name": "", "next": "ending"}
        }));
        let (instant, routes) = all(&project);
        assert_eq!(routes.alerts, []);
        instant
            .iter()
            .map(|a| a.problem.clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(problems("opt_1"), []);
    assert_eq!(problems("opt_unset"), [Problem::NotChosen]);
    let id = "opt_gone".to_owned();
    assert_eq!(problems("opt_gone"), [Problem::Missing { id }]);
}

#[test]
fn a_typed_answer_needs_words() {
    let end = json!({"scene": "scn_end"});
    let problems = |typed: bool, text: &str| {
        let mut blocks = choice(json!([
            {"id": "opt_1", "text": text, "to": end},
            {"id": "opt_2", "text": "", "anyOther": typed, "to": end}]));
        blocks[0]["typed"] = json!(typed);
        let project = scenes(json!({
            "scn_a": {"name": "", "blocks": blocks},
            "scn_end": {"name": "", "next": "ending"}
        }));
        let (instant, routes) = all(&project);
        assert_eq!(routes.alerts, []);
        // What counts is the same once the words are taken out.
        let (again, _) = all(&report::without_words(project));
        assert_eq!(instant, again);
        instant.len()
    };
    assert_eq!(problems(false, ""), 0);
    assert_eq!(problems(true, "lantern"), 0);
    assert_eq!(problems(true, " "), 1);
}

#[test]
fn a_remembered_answer_is_asked_for_and_shown() {
    let problems = |keep: &str, prompt: &str| {
        let any =
            json!([{"id": "opt_1", "text": "", "anyOther": true, "to": {"scene": "scn_end"}}]);
        let mut blocks = choice(any);
        blocks[0]["typed"] = json!(true);
        blocks[0]["prompt"] = json!(prompt);
        if !keep.is_empty() {
            blocks[0]["keep"] = json!(keep);
        }
        let mut project = scenes(json!({
            "scn_a": {"name": "", "blocks": blocks},
            "scn_end": {"name": "", "next": "ending"}
        }));
        project.world.answers =
            serde_json::from_value(json!([{"id": "ans_a", "name": "A", "start": "x"}])).unwrap();
        let (instant, _) = all(&project);
        let (again, _) = all(&report::without_words(project));
        assert_eq!(instant, again);
        instant
            .iter()
            .map(|a| a.problem.clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(problems("ans_a", "{ans_a}"), []);
    assert_eq!(problems("", "{ans_a}"), [Problem::NeverSet]);
    assert_eq!(problems("ans_a", ""), [Problem::NeverChecked]);
    assert_eq!(problems("", ""), [Problem::Unused]);
    assert!(problems("ans_unset", "{ans_a}").contains(&Problem::NotChosen));
    let id = "ans_gone".to_owned();
    assert!(problems("ans_a", "{ans_a}{ans_gone}").contains(&Problem::Missing { id }));
}

#[test]
fn one_mistake_is_one_alert() {
    // The condition can never hold, so of course the option is out of reach.
    let never = json!({"type": "all", "of": [
        {"type": "scenePlayed", "scene": "scn_a", "is": true},
        {"type": "scenePlayed", "scene": "scn_a", "is": false}]});
    let project = scenes(json!({
        "scn_a": {"name": "", "blocks": choice(json!([
            {"id": "opt_1", "text": "", "to": {"scene": "scn_end"}},
            {"id": "opt_2", "text": "", "to": {"scene": "scn_end"}, "when": never},
            {"id": "opt_3", "text": "", "to": {"scene": "scn_end"},
                "when": {"type": "flag", "flag": "flg_unset", "is": true}}]))},
        "scn_end": {"name": "", "next": "ending"}
    }));
    let (instant, routes) = all(&project);
    assert_eq!(routes.alerts, []);
    let problems: Vec<_> = instant.iter().map(|a| a.problem.clone()).collect();
    assert_eq!(problems, [Problem::NotChosen, Problem::Contradiction]);
}

#[test]
fn words_and_places_on_the_map_make_no_difference() {
    let project = sample("days");
    let mut reworded = project.clone();
    reworded.settings.name = "Another name".into();
    reworded.settings.player_name = Some("Wren".into());
    reworded.settings.page.theme = Theme::Forest;
    reworded.layout = Layout::default();
    for scene in reworded.scenes.values_mut() {
        scene.name += "!";
        for block in &mut scene.blocks {
            if let Block::Dialogue { text, .. } = block {
                text.push('!');
            }
        }
    }
    let same = report::without_words(project.clone());
    assert_eq!(report::without_words(reworded), same);
    let mut untagged = project.clone();
    untagged.world.tags.clear();
    untagged.scenes.values_mut().for_each(|s| s.tags.clear());
    assert_eq!(report::without_words(untagged), same);

    let mut rewired = project;
    rewired.scenes.values_mut().next().unwrap().next = Next::Unset;
    assert_ne!(report::without_words(rewired), same);
}

#[test]
fn a_link_that_play_never_gets_to_excuses_nothing() {
    // Every option leaves, so what follows the last block does not matter.
    let leaves = choice(json!([{"id": "opt_a", "text": "", "to": "leave"}]));
    let project = scenes(json!({
        "scn_a": {"name": "", "blocks": leaves},
        "scn_b": {"name": "", "open": {}, "blocks": [], "next": "ending"},
        "scn_lost": {"name": "", "blocks": [], "next": "leave"},
    }));
    let story = Story::new(&project);
    let instant = report::instant(&project, &story);
    // Too little time to try everything.
    for states_per_search in [1, 2, 500] {
        let limits = Limits {
            states_per_search,
            ..Limits::default()
        };
        let routes = report::routes(&project, &story, &instant, limits);
        let unreachable = Problem::Unreachable { unfinished: false };
        assert!(routes.alerts.iter().any(|a| a.problem == unreachable));
        assert!(routes.alerts.iter().all(|a| a.severity == Severity::Broken));
    }
}

#[test]
fn each_use_of_a_visited_scene_is_looked_at_by_itself() {
    // Only the second road leaves the player with nowhere to go.
    let visit = |id: &str| json!({"type": "visit", "id": id, "scene": "scn_ambush"});
    let road = |id: &str, next: Value| json!({"name": "", "open": {}, "blocks": [visit(id)], "next": next});
    let project = scenes(json!({
        "scn_a": {"name": "", "next": "leave"},
        "scn_ambush": {"name": "", "blocks": [{"type": "choice", "id": "blk_c", "options": [
            {"id": "opt_fight", "text": "", "to": "return"}]}]},
        "scn_bridge": road("blk_bridge", json!({"scene": "scn_end"})),
        "scn_cliff": road("blk_cliff", json!({"scene": "scn_cliff_end"})),
        "scn_cliff_end": {"name": "", "blocks": [{"type": "choice", "id": "blk_dead", "options": [
            {"id": "opt_no", "text": "", "to": "leave", "when": {"type": "any", "of": []}}]}]},
        "scn_end": {"name": "", "next": "ending"}
    }));
    let (_, routes) = all(&project);
    let locks = routes
        .alerts
        .iter()
        .filter(|a| a.problem == Problem::SoftLock);
    let places: Vec<_> = locks.map(|a| a.place.id.as_str()).collect();
    assert_eq!(places, ["scn_cliff"]);
    assert_eq!(
        serde_json::to_value(route(&project, &routes, &Problem::SoftLock)).unwrap()["steps"],
        json!([
            {"type": "start", "scene": "scn_a"},
            {"type": "out", "scene": "scn_a", "exit": "next", "to": null},
            {"type": "enter", "scene": "scn_cliff"},
            {"type": "out", "scene": "scn_cliff", "exit": "blk_cliff", "to": "scn_ambush"}])
    );
}

#[test]
fn every_outcome_of_a_chance_is_tried() {
    let outcome = |id: &str, to: Value| json!({"id": id, "weight": 1, "to": to});
    let project = scenes(json!({
        "scn_a": {"name": "", "blocks": [{"type": "chance", "id": "blk_c", "outcomes": [
            {"id": "out_likely", "weight": 999_999, "to": {"scene": "scn_end"}},
            outcome("out_rare", json!("leave"))]}]},
        "scn_end": {"name": "", "next": "ending"}
    }));
    let (instant, routes) = all(&project);
    assert_eq!(instant, []);
    let [alert] = &routes.alerts[..] else {
        panic!("{:?}", routes.alerts);
    };
    assert_eq!(alert.problem, Problem::SoftLock);
    assert_eq!(alert.place.part.as_deref(), Some("out_rare"));
    assert_eq!(
        serde_json::to_value(route(&project, &routes, &Problem::SoftLock)).unwrap(),
        json!({"after": {"type": "nothingOpen"}, "steps": [
            {"type": "start", "scene": "scn_a"},
            {"type": "pick", "scene": "scn_a", "block": "blk_c", "option": "out_rare"},
            {"type": "out", "scene": "scn_a", "exit": "out_rare", "to": null}]})
    );
    let replay = routes.replay(&project, &Story::new(&project), 0).unwrap();
    assert_eq!(
        serde_json::to_value(replay.moves).unwrap(),
        json!([{"type": "chance", "outcome": "out_rare"}])
    );

    // What is not decided is said once for each, and nothing here can be reached.
    let project = scenes(json!({
        "scn_a": {"name": "", "next": "ending", "blocks": [
            {"type": "chance", "id": "blk_c", "outcomes": [{"id": "out_open", "weight": 1}],
             "when": {"type": "scenePlayed", "scene": "scn_a", "is": true}},
            {"type": "chance", "id": "blk_never", "outcomes": [],
             "when": {"type": "any", "of": []}}]}
    }));
    let (instant, routes) = all(&project);
    let found = |alerts: &[Alert]| -> Vec<_> {
        let place = |a: &Alert| (a.place.block.clone().unwrap(), a.problem.clone());
        alerts.iter().map(place).collect()
    };
    assert_eq!(
        found(&instant),
        [
            ("blk_c".into(), Problem::Unfinished),
            ("blk_never".into(), Problem::Unfinished),
            ("blk_never".into(), Problem::Contradiction),
        ]
    );
    assert_eq!(
        found(&routes.alerts),
        [("blk_c".into(), Problem::Unreachable { unfinished: false })]
    );
}
