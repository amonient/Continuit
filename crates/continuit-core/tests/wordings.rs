//! Words that depend on what happened.

mod oracle;
mod random;

use continuit_core::checks::{self, AlertKind};
use continuit_core::model::*;
use continuit_core::play::{Action, Moment};
use continuit_core::report;
use continuit_core::simulator::{self, Playthrough};
use continuit_core::story::Story;
use serde_json::{Value, json};

fn from<T: serde::de::DeserializeOwned>(json: Value) -> T {
    serde_json::from_value(json).unwrap()
}

/// Mara says "{wrd_mood}", before and after the player gets a coin.
fn story(wordings: Value) -> Project {
    let world = json!({
        "flags": [{"id": "flg_met", "name": ""}],
        "items": [{"id": "itm_coin", "name": "", "max": 9}],
        "wordings": wordings,
    });
    let say =
        |id| json!({"type": "dialogue", "id": id, "speaker": "narrator", "text": "{wrd_mood}"});
    let coin = json!({"type": "giveItem", "item": "itm_coin", "count": 2});
    random::project(
        world,
        json!({"scn_0": {"name": "", "next": "ending", "blocks": [
            say("blk_1"), {"type": "trigger", "id": "blk_2", "effects": [coin]}, say("blk_3")]}}),
    )
}

fn has_coins(least: u32) -> Value {
    json!({"type": "item", "item": "itm_coin", "compare": ">=", "value": least})
}

#[test]
fn the_first_case_that_holds_is_shown_with_its_own_values() {
    let project = story(
        json!([{"id": "wrd_mood", "name": "", "text": "no {wrd_mood}", "cases": [
        {"id": "cas_1", "when": has_coins(5), "text": "rich"},
        {"id": "cas_2", "when": has_coins(1), "text": "has {itm_coin}"},
        {"id": "cas_3", "when": has_coins(1), "text": "never"}]}]),
    );
    let compiled = Story::new(&project);
    let values = |moves: Value| {
        let playthrough: Playthrough = from(json!({"scene": null, "setup": [], "moves": moves}));
        let played = simulator::play(&project, &compiled, &playthrough);
        let events = serde_json::to_value(played.events).unwrap();
        events.as_array().unwrap().last().unwrap()["values"].clone()
    };
    assert_eq!(values(json!([])), json!({"wrd_mood": 3}));
    assert_eq!(
        values(json!([{"type": "continue"}])),
        json!({"wrd_mood": 1, "itm_coin": 2})
    );
}

#[test]
fn mistakes_in_them_are_found() {
    let found = |project: &Project| -> Vec<_> {
        checks::check(project, &Story::new(project))
            .into_iter()
            .map(|alert| (alert.place.id().to_owned(), alert.kind))
            .collect()
    };
    let met = |is| json!({"type": "flag", "flag": "flg_met", "is": is});
    let mut project = story(json!([
        {"id": "wrd_mood", "name": "", "text": "{wrd_mood}{itm_gone}", "cases": [
            {"id": "cas_1", "when": {"type": "flag", "flag": "flg_unset", "is": true}},
            {"id": "cas_2", "when": {"type": "all", "of": [met(true), met(false)]}}]}]));
    let wording = |kind| ("wrd_mood".to_owned(), kind);
    assert_eq!(
        found(&project),
        [
            wording(AlertKind::UnknownValue("wrd_mood".into())),
            wording(AlertKind::Missing("itm_gone".into())),
            wording(AlertKind::Missing("flg_unset".into())),
            // It is checked here, so it is not unused.
            ("flg_met".into(), AlertKind::NeverSet),
            ("itm_coin".into(), AlertKind::NeverChecked),
            ("cas_2".into(), AlertKind::Contradiction),
        ]
        .into_iter()
        .collect::<Vec<_>>()
    );
    project.world.wordings.clear();
    assert!(found(&project).contains(&("blk_1".into(), AlertKind::Missing("wrd_mood".into()))));

    let spot = report::Spot::from(&continuit_core::story::Place::Case(
        "wrd_a".parse().unwrap(),
        "cas_b".parse().unwrap(),
    ));
    assert_eq!(
        serde_json::to_value(spot).unwrap(),
        json!({"kind": "wordings", "id": "wrd_a", "part": "cas_b"})
    );
}

#[test]
fn only_their_conditions_and_values_matter_to_the_checks() {
    let wordings = |text: &str, least| {
        story(
            json!([{"id": "wrd_mood", "name": "A", "notes": "B", "text": text,
            "cases": [{"id": "cas_1", "when": has_coins(least), "text": text}]}]),
        )
    };
    let one = report::without_words(wordings("so {itm_coin}", 1));
    assert_eq!(one, report::without_words(wordings("{itm_coin} now", 1)));
    assert_ne!(one, report::without_words(wordings("so", 1)));
    assert_ne!(one, report::without_words(wordings("so {itm_coin}", 2)));
}

/// What "{wrd_mood}" is at each of the first lines of a scene that repeats it.
fn in_turn(varies: &str, count: usize, seed: u32) -> Vec<i64> {
    let cases: Vec<_> = (0..count)
        .map(|i| json!({"id": format!("cas_{i}"), "text": format!("{i}")}))
        .collect();
    let mut project = story(json!([
        {"id": "wrd_mood", "name": "", "varies": varies, "cases": cases}]));
    let scene = project.scenes.values_mut().next().unwrap();
    scene.next = from(json!({"scene": "scn_0"}));
    let moves = vec![json!({"type": "continue"}); 60];
    let playthrough: Playthrough =
        from(json!({"scene": null, "setup": [], "moves": moves, "seed": seed}));
    let played = simulator::play(&project, &Story::new(&project), &playthrough);
    let events = serde_json::to_value(played.events).unwrap();
    let lines = events.as_array().unwrap().iter();
    let found = lines.filter(|event| event["type"] == "line");
    found
        .map(|event| event["values"]["wrd_mood"].as_i64().unwrap())
        .collect()
}

#[test]
fn some_go_on_each_time_they_are_shown() {
    assert_eq!(in_turn("inOrder", 3, 0)[..5], [0, 1, 2, 2, 2]);
    assert_eq!(in_turn("around", 3, 0)[..5], [0, 1, 2, 0, 1]);
    for varies in ["inOrder", "around", "random"] {
        assert!(in_turn(varies, 1, 7).iter().all(|&at| at == 0));
        assert!(in_turn(varies, 0, 7).iter().all(|&at| at == 0));
    }
    let mut times = [[0; 4]; 2];
    for seed in 0..500u32 {
        let seed = seed.wrapping_mul(2_654_435_761);
        let of_four = in_turn("random", 4, seed);
        assert_eq!(of_four, in_turn("random", 4, seed));
        assert!(of_four.windows(2).all(|two| two[0] != two[1]));
        of_four.iter().for_each(|&at| times[0][at as usize] += 1);
        let of_two = in_turn("random", 2, seed);
        of_two.iter().for_each(|&at| times[1][at as usize] += 1);
    }
    // 30500 each, in equal parts.
    assert!(
        times[0].iter().all(|n| (7000..8250).contains(n)),
        "{times:?}"
    );
    assert!(
        times[1][..2].iter().all(|n| (14500..16000).contains(n)),
        "{times:?}"
    );
}

#[test]
fn a_choice_goes_on_when_it_is_made_and_conditions_no_longer_count() {
    let mut project = story(
        json!([{"id": "wrd_mood", "name": "", "varies": "around", "cases": [
        {"id": "cas_1", "when": {"type": "flag", "flag": "flg_gone", "is": true}, "text": "a {itm_coin}"},
        {"id": "cas_2", "text": "b"}]}]),
    );
    let scene = project.scenes.values_mut().next().unwrap();
    scene.blocks = from(json!([{"type": "choice", "id": "blk_1", "options": [
        {"id": "opt_1", "text": "{wrd_mood} {wrd_mood}", "to": {"scene": "scn_0"}}]}]));
    let compiled = Story::new(&project);
    let played = |moves: usize| {
        let moves = vec![json!({"type": "pick", "option": "opt_1"}); moves];
        let playthrough: Playthrough = from(json!({"scene": null, "setup": [], "moves": moves}));
        serde_json::to_value(simulator::play(&project, &compiled, &playthrough)).unwrap()
    };
    assert_eq!(
        played(0)["now"]["values"],
        json!({"wrd_mood": 0, "itm_coin": 0})
    );
    assert_eq!(played(1)["now"]["values"], json!({"wrd_mood": 1}));
    // What was picked stays as it was.
    assert_eq!(
        played(1)["events"][1]["values"],
        json!({"wrd_mood": 0, "itm_coin": 0})
    );
    assert_eq!(
        played(2)["now"]["values"],
        json!({"wrd_mood": 0, "itm_coin": 0})
    );
    let alerts = checks::check(&project, &compiled);
    assert!(
        !alerts
            .iter()
            .any(|a| matches!(a.kind, AlertKind::Missing(_)))
    );
}

/// Random conditions, in every situation that some route gets to.
#[test]
fn random_cases_hold_when_they_should() {
    let mut met = [0; 4];
    for seed in 0..2000 {
        let mut project = random::random_story(seed);
        let rng = &mut fastrand::Rng::with_seed(seed);
        let scenes = project.scenes.len();
        let cases: Vec<_> = (0..3)
            .map(|i| json!({"id": format!("cas_{i}"), "when": random::condition(rng, scenes, 2)}))
            .collect();
        project.world.wordings = from(json!([{"id": "wrd_a", "name": "", "cases": cases}]));
        let story = Story::new(&project);
        let cases = &project.world.wordings[0].cases;
        let mut state = story.start();
        for _ in 0..20 {
            let holds = |c: &WordingCase| {
                oracle::is_true(&project, &story, &state, c.when.as_ref().unwrap())
            };
            let expected = cases.iter().position(holds).unwrap_or(3);
            assert_eq!(story.case_of(0, &state), expected, "story {seed}");
            met[expected] += 1;
            let action = match story.moment(&state) {
                Moment::Line { .. } => Action::Continue,
                Moment::Choice { options, .. } => Action::Pick(options[rng.usize(..options.len())]),
                Moment::Chance { outcomes, .. } if outcomes > 0 => {
                    Action::Pick(rng.usize(..outcomes))
                }
                Moment::Roaming { scenes } => Action::Enter(scenes[rng.usize(..scenes.len())]),
                _ => break,
            };
            state = story.act(&state, action).unwrap();
        }
    }
    assert!(met.iter().all(|&times| times > 500), "{met:?}");
}
