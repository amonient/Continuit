mod random;

use continuit_core::model::*;
use continuit_core::numbers::{Limits, Numbers, numbers};
use continuit_core::store::Store;
use continuit_core::text::words;
use random::random_story;
use serde_json::{Value, json};
use std::path::Path;
use std::time::Duration;

fn count(project: &Project) -> Numbers {
    let time = Duration::from_secs(60);
    let limits = Limits {
        time,
        ..Limits::default()
    };
    numbers(project, limits)
}

fn story(scenes: Value) -> Project {
    let mut project = Project::new("x");
    project.scenes = serde_json::from_value(scenes).unwrap();
    project.settings.start = Some("scn_a".parse().unwrap());
    project
}

fn say(id: &str, text: &str) -> Value {
    json!({ "type": "dialogue", "id": id, "speaker": "narrator", "text": text })
}

fn shares(numbers: &Numbers) -> Vec<(&str, usize)> {
    let endings = numbers.endings.iter();
    endings.map(|e| (e.scene.as_str(), e.players)).collect()
}

#[test]
fn words_are_counted_in_any_script() {
    for (text, expected) in [
        ("", 0),
        ("One, two — *three*!", 3),
        ("Don't wait, {player}.", 3),
        ("東京へ行く。", 5),
        ("집에 가자", 2),
        ("Tokyo東京 now", 4),
    ] {
        assert_eq!(words(text), expected, "{text}");
    }
}

#[test]
fn players_are_spread_by_what_they_pick_and_by_chance() {
    let numbers = count(&story(json!({
        "scn_a": { "name": "", "blocks": [
            say("blk_a", "Two words"),
            { "type": "choice", "id": "blk_b", "prompt": "Well?", "options": [
                { "id": "opt_a", "text": "Left", "to": { "scene": "scn_b" } },
                { "id": "opt_b", "text": "Right", "to": { "scene": "scn_c" } },
            ] },
        ] },
        "scn_b": { "name": "", "blocks": [say("blk_c", "One two three four")], "next": "ending" },
        "scn_c": { "name": "", "blocks": [
            { "type": "chance", "id": "blk_d", "outcomes": [
                { "id": "out_a", "weight": 9, "to": "continue" },
                { "id": "out_b", "weight": 1, "to": "unset" },
            ] },
        ], "next": "ending" },
        "scn_d": { "name": "", "blocks": [], "next": "ending" },
    })));
    assert_eq!((numbers.words, numbers.players), (9, 1000));
    assert_eq!(numbers.speakers.len(), 1);
    assert_eq!(
        (numbers.speakers[0].lines, numbers.speakers[0].words),
        (2, 6)
    );
    let [(_, most), (_, second), last] = shares(&numbers)[..] else {
        panic!("{numbers:?}");
    };
    assert!((450..550).contains(&most), "{most}");
    assert!((400..500).contains(&second), "{second}");
    assert_eq!(last, ("scn_d", 0));
    assert!((30..75).contains(&numbers.stuck[0].players), "{numbers:?}");
    assert_eq!(numbers.stuck[0].scene.as_ref().unwrap().as_str(), "scn_c");
    assert_eq!((numbers.read.few, numbers.read.many), (5, 9));
    assert_eq!(numbers.choices.middle, 1);
    assert_eq!(numbers.scenes.middle, 2);
    assert_eq!(numbers.seen[0].players, 0);
    assert_eq!(numbers.seen[3].players, 1000);
}

#[test]
fn players_who_go_in_circles_stop_at_some_point() {
    // Looking around again and again is not counted as reading more.
    let numbers = count(&story(json!({
        "scn_a": { "name": "", "blocks": [
            say("blk_a", "Two words"),
            { "type": "choice", "id": "blk_b", "options": [
                { "id": "opt_a", "text": "", "to": { "scene": "scn_a" } },
                { "id": "opt_b", "text": "", "to": { "scene": "scn_a" } },
            ] },
        ] },
    })));
    assert_eq!(numbers.wandering, 1000);
    assert!(numbers.read.many <= 20, "{:?}", numbers.read);
    assert!(numbers.choices.many <= 10, "{:?}", numbers.choices);

    let mut nowhere = story(json!({}));
    assert_eq!(count(&nowhere).players, 0);
    nowhere.settings.start = None;
    assert_eq!(count(&nowhere).players, 0);
}

#[test]
fn every_player_ends_up_somewhere() {
    let samples = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../samples");
    let mut projects: Vec<_> = ["linear", "hub", "open", "days"]
        .map(|name| Store::open(samples.join(name)).unwrap().1)
        .into();
    for project in &projects {
        let numbers = count(project);
        assert!(numbers.endings.iter().all(|e| e.players > 0), "{numbers:?}");
        assert!(numbers.stuck.is_empty(), "{numbers:?}");
    }
    projects.extend((0..60).map(random_story));
    for project in &projects {
        let limits = Limits {
            players: 50,
            time: Duration::from_secs(60),
            cancel: None,
        };
        let first = numbers(project, limits);
        let ended: usize = first.endings.iter().map(|e| e.players).sum();
        let stuck: usize = first.stuck.iter().map(|s| s.players).sum();
        assert_eq!(ended + stuck + first.wandering, first.players);
        assert_eq!(numbers(project, limits), first);
    }
}
