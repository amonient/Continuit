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
            let holds = |c: &WordingCase| oracle::is_true(&project, &story, &state, &c.when);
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
