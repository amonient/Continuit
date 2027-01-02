//! Checks that the simulator plays by the rules, and what the author can do on
//! top of them.

use continuit_core::model::*;
use continuit_core::play::{Action, Moment, SpeakerProblem, State};
use continuit_core::simulator::*;
use continuit_core::store::Store;
use continuit_core::story::Story;
use serde_json::{Value, json};
use std::path::Path;

fn sample(name: &str) -> Project {
    let samples = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../samples");
    Store::open(samples.join(name)).unwrap().1
}

fn played(project: &Project, playthrough: Value) -> Played {
    let mut full = json!({"scene": null, "setup": [], "moves": []});
    for (key, value) in playthrough.as_object().unwrap() {
        full[key] = value.clone();
    }
    let playthrough = serde_json::from_value(full).unwrap();
    play(project, &Story::new(project), &playthrough)
}

fn json(value: impl serde::Serialize) -> Value {
    serde_json::to_value(value).unwrap()
}

#[test]
fn it_plays_exactly_like_the_checker() {
    let mut rng = fastrand::Rng::with_seed(1);
    for name in ["linear", "hub", "open", "days"] {
        let project = sample(name);
        let story = Story::new(&project);
        let fresh: Vec<i32> = story.variables().iter().map(|v| v.start).collect();
        for _ in 0..30 {
            let mut state = story.start();
            let mut playthrough = Playthrough::default();
            for _ in 0..60 {
                let result = play(&project, &story, &playthrough);
                assert_eq!(result.moves, playthrough.moves.len());
                assert_eq!(result.facts.len(), changed(&state, &fresh));
                let (action, step) = match (story.moment(&state), result.now) {
                    (Moment::Line { .. }, Now::Line { problem, .. }) => {
                        assert_eq!(problem, story.speaker_problem(&state));
                        (Action::Continue, Move::Continue)
                    }
                    (Moment::Choice { options, .. }, Now::Choice { options: ids, .. }) => {
                        assert_eq!(options.len(), ids.len());
                        let i = rng.usize(..ids.len());
                        let option = ids[i].clone();
                        (
                            Action::Pick(options[i]),
                            Move::Pick {
                                option,
                                typed: None,
                            },
                        )
                    }
                    (Moment::Roaming { scenes }, Now::Roaming { scenes: ids }) => {
                        assert_eq!(scenes.len(), ids.len());
                        let i = rng.usize(..ids.len());
                        let scene = ids[i].clone();
                        (Action::Enter(scenes[i]), Move::Enter { scene })
                    }
                    (Moment::Ended { .. }, Now::Ended { .. }) => break,
                    other => panic!("{name}: {other:?}"),
                };
                state = story.act(&state, action).unwrap();
                playthrough.moves.push(step);
            }
        }
    }
}

fn changed(state: &State, fresh: &[i32]) -> usize {
    (0..fresh.len())
        .filter(|&i| state.value(i) != fresh[i])
        .count()
}

#[test]
fn it_tells_what_happened() {
    let result = played(
        &sample("linear"),
        json!({"moves": [
            {"type": "skip"},
            {"type": "pick", "option": "opt_take"},
            {"type": "skip"},
            {"type": "pick", "option": "opt_lie"},
            {"type": "continue"},
        ]}),
    );
    assert_eq!(result.moves, 5);
    let line =
        |scene, block| json!({"type": "line", "scene": scene, "block": block, "problem": null});
    let changed = |facts| json!({"type": "changed", "facts": facts});
    assert_eq!(
        json(&result.events),
        json!([
            {"type": "scene", "scene": "scn_platform"},
            line("scn_platform", "blk_platform_rain"),
            line("scn_platform", "blk_platform_ines"),
            {"type": "picked", "scene": "scn_platform", "block": "blk_platform_letter", "option": "opt_take"},
            changed(json!([{"type": "item", "id": "itm_letter", "value": 1}])),
            changed(json!([{"type": "npcArea", "id": "npc_ines", "value": "are_train"}])),
            {"type": "scene", "scene": "scn_carriage"},
            line("scn_carriage", "blk_carriage_ask"),
            {"type": "picked", "scene": "scn_carriage", "block": "blk_carriage_answer", "option": "opt_lie"},
            {"type": "scene", "scene": "scn_guard"},
            line("scn_guard", "blk_guard_ask"),
            {"type": "checked", "scene": "scn_guard", "block": "blk_guard_letter", "branch": "brn_letter"},
            {"type": "scene", "scene": "scn_search"},
            line("scn_search", "blk_search_look"),
        ])
    );
    assert_eq!(
        json(&result.now),
        json!({"type": "line", "scene": "scn_search", "block": "blk_search_look", "problem": null})
    );
    assert_eq!(
        json(&result.facts),
        json!([
            {"type": "item", "id": "itm_letter", "value": 1},
            {"type": "npcArea", "id": "npc_ines", "value": "are_train"},
            {"type": "scenePlayed", "id": "scn_carriage", "value": 1},
            {"type": "scenePlayed", "id": "scn_guard", "value": 1},
            {"type": "scenePlayed", "id": "scn_platform", "value": 1},
        ])
    );
}

#[test]
fn changes_made_before_play_come_before_the_first_block() {
    // The scene checks for the letter after one line.
    let project = sample("linear");
    let from_guard = |setup: Value| {
        let moves = json!([{"type": "continue"}]);
        let result = played(
            &project,
            json!({"scene": "scn_guard", "setup": setup, "moves": moves}),
        );
        let Now::Line { scene, .. } = result.now else {
            panic!("{:?}", result.now);
        };
        scene.to_string()
    };
    assert_eq!(from_guard(json!([])), "scn_quiet");
    let letter = json!([{"type": "item", "id": "itm_letter", "value": 1}]);
    assert_eq!(from_guard(letter), "scn_search");
}

#[test]
fn changes_made_during_play_take_effect_at_once() {
    let mut project = sample("linear");
    project.world.items[0].max = 1;
    let letter = |value: i32| json!({"type": "item", "id": "itm_letter", "value": value});
    let ines = |value: &str| json!({"type": "npcStatus", "id": "npc_ines", "value": value});
    let set = |fact: Value| json!({"type": "set", "fact": fact});

    // Dead while she is speaking.
    let result = played(
        &project,
        json!({"moves": [{"type": "continue"}, set(ines("dead"))]}),
    );
    assert!(
        matches!(
            result.now,
            Now::Line {
                problem: Some(SpeakerProblem::Dead),
                ..
            }
        ),
        "{:?}",
        result.now
    );
    let last = json(result.events.last().unwrap());
    assert_eq!(last, json!({"type": "set", "facts": [ines("dead")]}));

    // Numbers stop at their limits, and a change to nothing says nothing.
    let result = played(&project, json!({"moves": [set(letter(9)), set(letter(1))]}));
    assert_eq!(json(&result.facts), json!([letter(1)]));
    assert_eq!(result.events.len(), 3);
}

#[test]
fn jumping_keeps_the_story_as_it_is() {
    let result = played(
        &sample("linear"),
        json!({"moves": [
            {"type": "skip"},
            {"type": "pick", "option": "opt_take"},
            {"type": "jump", "scene": "scn_guard"},
            {"type": "continue"},
        ]}),
    );
    assert_eq!(result.moves, 4);
    assert!(matches!(&result.now, Now::Line { scene, .. } if scene.as_str() == "scn_search"));
}

#[test]
fn a_story_that_changed_plays_as_far_as_it_can() {
    let mut project = sample("linear");
    let playthrough = json!({"moves": [
        {"type": "skip"},
        {"type": "pick", "option": "opt_take"},
        {"type": "skip"},
        {"type": "pick", "option": "opt_lie"},
    ]});
    let scene = project
        .scenes
        .get_mut(&"scn_carriage".parse().unwrap())
        .unwrap();
    let Block::Choice { options, .. } = &mut scene.blocks[1] else {
        panic!("not a choice");
    };
    options.retain(|option| option.id.as_str() != "opt_lie");
    let result = played(&project, playthrough.clone());
    assert_eq!(result.moves, 3);
    assert!(matches!(result.now, Now::Choice { .. }));

    // Nothing to begin with, and things that are gone.
    project.settings.start = None;
    let result = played(&project, playthrough);
    assert_eq!((result.moves, result.now), (0, Now::NoStart));
    let result = played(
        &project,
        json!({"scene": "scn_guard", "moves": [
            {"type": "set", "fact": {"type": "flag", "id": "flg_gone", "value": true}},
        ]}),
    );
    assert_eq!(result.moves, 0);
}

#[test]
fn skipping_stops_at_a_speaker_who_cannot_be_there_and_never_hangs() {
    let mut project = sample("linear");
    let result = played(
        &project,
        json!({
            "setup": [{"type": "npcStatus", "id": "npc_ines", "value": "missing"}],
            "moves": [{"type": "skip"}],
        }),
    );
    assert!(matches!(
        result.now,
        Now::Line {
            problem: Some(_),
            ..
        }
    ));

    // A line that leads back to itself.
    let id = "scn_quiet".parse().unwrap();
    let scene = project.scenes.get_mut(&id).unwrap();
    scene.blocks.truncate(1);
    scene.next = Next::Scene(id);
    let skips = vec![json!({"type": "skip"}); 3];
    let result = played(&project, json!({"scene": "scn_quiet", "moves": skips}));
    assert_eq!(result.moves, 3);
    assert_eq!(result.events.len(), 300);
    assert!(result.events_left_out > 1000);
}

#[test]
fn time_runs_out_for_changes_by_hand_too() {
    let project = sample("days");
    let last = i32::try_from(project.settings.last_day.unwrap()).unwrap();
    let result = played(
        &project,
        json!({"moves": [{"type": "set", "fact": {"type": "day", "value": last}}]}),
    );
    let Some(Event::Set { facts }) = result.events.last() else {
        panic!("{:?}", result.events);
    };
    assert_eq!(
        facts
            .iter()
            .filter(|f| matches!(f, Fact::Day { .. }))
            .count(),
        1
    );
    assert!(facts.len() > 1, "nothing expired: {facts:?}");
}

#[test]
fn a_text_shows_what_the_player_typed() {
    let mut project = Project::new("Test");
    project.settings.start = Some("scn_a".parse().unwrap());
    project.world.answers =
        serde_json::from_value(json!([{"id": "ans_ship", "name": "Ship", "start": "boat"}]))
            .unwrap();
    project.world.wordings =
        serde_json::from_value(json!([{"id": "wrd_a", "name": "", "text": "on {ans_ship}"}]))
            .unwrap();
    project.scenes = serde_json::from_value(json!({"scn_a": {"name": "", "next": "ending", "blocks": [
        {"type": "choice", "id": "blk_a", "prompt": "Not {ans_ship}?", "typed": true, "keep": "ans_ship",
         "options": [{"id": "opt_a", "text": "", "anyOther": true, "to": "continue"}]},
        {"type": "dialogue", "id": "blk_b", "speaker": "narrator", "text": "{wrd_a}"}]}}))
    .unwrap();
    // Until then there is nothing to tell, and the same when the author picks for the player.
    assert!(
        json(&played(&project, json!({})).now)
            .get("values")
            .is_none()
    );
    let values = |pick: Value| {
        let events = json(&played(&project, json!({"moves": [pick]})).events);
        events.as_array().unwrap().last().unwrap()["values"].clone()
    };
    assert_eq!(
        values(json!({"type": "pick", "option": "opt_a", "typed": "Petrel"})),
        json!({"ans_ship": "Petrel", "wrd_a": 0})
    );
    assert_eq!(
        values(json!({"type": "pick", "option": "opt_a"})),
        json!({"wrd_a": 0})
    );
}

#[test]
fn texts_get_the_values_they_show() {
    let mut project = Project::new("Test");
    project.settings.start = Some("scn_a".parse().unwrap());
    project.settings.last_day = Some(3);
    project.world.items =
        serde_json::from_value(json!([{"id": "itm_coins", "name": "Coins", "start": 5, "max": 9}]))
            .unwrap();
    project.scenes = serde_json::from_value(json!({"scn_a": {"name": "", "next": "ending", "blocks": [
        {"type": "dialogue", "id": "blk_a", "speaker": "narrator", "text": "{itm_coins}, {player} {itm_gone}"},
        {"type": "choice", "id": "blk_b", "prompt": "Day {day}?", "options": [
            {"id": "opt_a", "text": "Pay 2 of {itm_coins}", "to": "continue",
             "effects": [{"type": "takeItem", "item": "itm_coins", "count": 2}]}]},
        {"type": "dialogue", "id": "blk_c", "speaker": "narrator", "text": "{itm_coins}"}]}}))
    .unwrap();
    let result = played(&project, json!({"moves": [{"type": "continue"}]}));
    assert_eq!(
        json(&result.now)["values"],
        json!({"day": 1, "itm_coins": 5})
    );

    let moves = json!({"moves": [{"type": "continue"}, {"type": "pick", "option": "opt_a"}]});
    let events = json(&played(&project, moves).events);
    let values = |i: usize| events[i]["values"].clone();
    assert_eq!(values(1), json!({"itm_coins": 5}));
    // What the option said is from before what it did.
    assert_eq!(values(2), json!({"day": 1, "itm_coins": 5}));
    assert_eq!(events[4]["block"], "blk_c");
    assert_eq!(values(4), json!({"itm_coins": 3}));
}

#[test]
fn says_which_options_have_gone_away() {
    let scene = json!({"name": "", "blocks": [{"type": "choice", "id": "blk_ask", "options": [
        {"id": "opt_name", "text": "", "once": true, "to": {"scene": "scn_a"}},
        {"id": "opt_bye", "text": "", "to": "leave"}]}]});
    let mut project = Project::new("x");
    project.settings.start = Some("scn_a".parse().unwrap());
    project.scenes.insert(
        "scn_a".parse().unwrap(),
        serde_json::from_value(scene).unwrap(),
    );
    let result = played(
        &project,
        json!({"moves": [{"type": "pick", "option": "opt_name"}]}),
    );
    assert_eq!(
        json(&result.now),
        json!({"type": "choice", "scene": "scn_a", "block": "blk_ask", "options": ["opt_bye"], "gone": ["opt_name"]})
    );
    // It is nothing that the author can set, so it is not among the facts.
    assert_eq!(
        json(&result.facts),
        json!([{"type": "scenePlayed", "id": "scn_a", "value": 1}])
    );
}
