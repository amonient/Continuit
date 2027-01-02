use continuit_core::model::*;
use continuit_core::play::{Action, Moment, NotPossible, SpeakerProblem, State, Stuck};
use continuit_core::store::Store;
use continuit_core::story::{Fault, FaultKind, Place, Story, Subject};
use serde_json::{Value, json};
use std::path::Path;

/// A story with one of most things, and the given scenes. `scn_a` starts.
fn project(scenes: Value) -> Project {
    fn list<T: serde::de::DeserializeOwned>(value: Value) -> T {
        serde_json::from_value(value).unwrap()
    }
    let mut project = Project::new("Test");
    project.settings.start = Some("scn_a".parse().unwrap());
    project.settings.last_day = Some(5);
    project.world = World {
        flags: list(json!([{"id": "flg_x", "name": ""}, {"id": "flg_y", "name": ""}])),
        items: list(json!([{"id": "itm_key", "name": "", "start": 1, "max": 3}])),
        stats: list(json!([{"id": "stt_nerve", "name": "", "min": -2, "start": 0, "max": 2}])),
        areas: list(json!([
            {"id": "are_town", "name": "", "unlocked": true},
            {"id": "are_cave", "name": "", "unlocked": false}
        ])),
        npcs: list(json!([{"id": "npc_mara", "name": "", "area": "are_town"}])),
        quests: list(json!([
            {"id": "qst_q", "name": "",
             "availability": {
                "when": {"type": "flag", "flag": "flg_x", "is": true},
                "until": {"type": "day", "compare": ">=", "value": 3}},
             "stages": [{"id": "stg_1", "name": ""}, {"id": "stg_2", "name": ""}]},
            // Ends when the first quest fails.
            {"id": "qst_after", "name": "",
             "availability": {
                "until": {"type": "questStatus", "quest": "qst_q", "is": "failed"}}}
        ])),
        ..World::default()
    };
    project.scenes = list(scenes);
    project
}

fn story(scenes: Value) -> Story {
    let story = Story::new(&project(scenes));
    assert_eq!(story.faults(), []);
    story
}

fn line(id: &str) -> Value {
    json!({"type": "dialogue", "id": id, "speaker": "narrator", "text": ""})
}

fn trigger(effects: Value) -> Value {
    json!({"type": "trigger", "id": "blk_t", "effects": effects})
}

fn value(story: &Story, state: &State, subject: Subject) -> i32 {
    state.value(story.variable(&subject).unwrap())
}

fn go(story: &Story, state: &State, action: Action) -> State {
    story.act(state, action).unwrap()
}

/// The names of the scenes the player can walk into.
fn open(story: &Story, state: &State) -> Vec<String> {
    match story.moment(state) {
        Moment::Roaming { scenes } => scenes
            .iter()
            .map(|&s| story.scene_id(s).to_string())
            .collect(),
        Moment::Stuck(Stuck::NothingOpen) => vec![],
        other => panic!("not roaming: {other:?}"),
    }
}

/// Applies effects in the first scene, then returns to free roam.
fn after(effects: Value, mut scenes: Value) -> (Story, State) {
    scenes["scn_a"] = json!({"name": "", "blocks": [trigger(effects)], "next": "leave"});
    let story = story(scenes);
    let state = story.start();
    (story, state)
}

/// Whether a condition holds in a new game.
fn holds(condition: Value) -> bool {
    let story = story(json!({
        "scn_a": {"name": "", "blocks": [{
            "type": "check", "id": "blk_c",
            "branches": [{"id": "brn_yes", "when": condition, "to": "leave"}],
            "otherwise": {"scene": "scn_no"}}]},
        "scn_no": {"name": "", "blocks": [], "next": "ending"}
    }));
    !matches!(story.moment(&story.start()), Moment::Ended { .. })
}

fn sample() -> Story {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/every-feature");
    let story = Story::new(&Store::open(path).unwrap().1);
    assert_eq!(story.faults(), []);
    story
}

#[test]
fn the_sample_story_plays_from_start_to_ending() {
    let story = sample();
    let mut state = story.start();
    let mut seen = Vec::new();
    // Dive straight into the vault with the key Mara gives you.
    loop {
        let action = match story.moment(&state) {
            Moment::Line { scene, block } => {
                seen.push(format!("{} line {block}", story.scene_id(scene)));
                Action::Continue
            }
            Moment::Choice { scene, options, .. } => {
                seen.push(format!("{} options {options:?}", story.scene_id(scene)));
                Action::Pick(options[0])
            }
            Moment::Chance {
                scene, outcomes, ..
            } => {
                seen.push(format!("{} chance {outcomes}", story.scene_id(scene)));
                Action::Pick(0)
            }
            Moment::Ended { scene } => {
                seen.push(format!("{} ends", story.scene_id(scene)));
                break;
            }
            other => panic!("stopped at {other:?}"),
        };
        state = go(&story, &state, action);
    }
    assert_eq!(
        seen,
        [
            "scn_harbour line 0",
            "scn_harbour line 1",
            "scn_harbour line 2",
            "scn_harbour options [0, 1]",
            "scn_harbour options [0, 1, 2, 3]",
            "scn_vault line 1",
            "scn_vault chance 2",
            // The flag is off now, so the echo is visited first.
            "scn_echo line 0",
            "scn_echo options [0]",
            "scn_end ends",
        ]
    );
    // The key was used up and the day moved on.
    assert_eq!(
        value(&story, &state, Subject::Item("itm_key".parse().unwrap())),
        0
    );
    assert_eq!(value(&story, &state, Subject::Day), 2);
}

#[test]
fn the_sample_story_can_also_be_finished_by_exploring() {
    let story = sample();
    let mut state = story.start();
    while let Moment::Line { .. } = story.moment(&state) {
        state = go(&story, &state, Action::Continue);
    }
    state = go(&story, &state, Action::Pick(1)); // A wrong answer.
    state = go(&story, &state, Action::Pick(2)); // Walk away.
    assert_eq!(open(&story, &state), ["scn_harbour", "scn_vault"]);
    let Moment::Roaming { scenes } = story.moment(&state) else {
        unreachable!()
    };
    state = go(&story, &state, Action::Enter(scenes[1]));
    state = go(&story, &state, Action::Continue);
    state = go(&story, &state, Action::Pick(0)); // By chance.
    state = go(&story, &state, Action::Continue);
    state = go(&story, &state, Action::Pick(0)); // Back from the echo.
    assert!(matches!(story.moment(&state), Moment::Ended { .. }));
}

#[test]
fn random_play_never_breaks_a_limit_and_only_offers_possible_actions() {
    let story = sample();
    let mut random = fastrand::Rng::with_seed(7);
    let mut endings = 0;
    for _ in 0..300 {
        let mut state = story.start();
        for _ in 0..60 {
            let action = match story.moment(&state) {
                Moment::Line { .. } => Action::Continue,
                Moment::Choice { options, .. } => Action::Pick(*random.choice(&options).unwrap()),
                Moment::Chance { outcomes, .. } => Action::Pick(random.usize(..outcomes)),
                Moment::Roaming { scenes } => Action::Enter(*random.choice(&scenes).unwrap()),
                Moment::Ended { .. } => {
                    endings += 1;
                    break;
                }
                Moment::Stuck(_) => break,
            };
            state = go(&story, &state, action);
            for (i, variable) in story.variables().iter().enumerate() {
                let range = variable.min..=variable.max;
                assert!(range.contains(&state.value(i)), "{:?}", variable.subject);
            }
        }
    }
    assert!(endings > 0);
}

#[test]
fn conditions_mean_what_they_say() {
    let yes = json!({"type": "day", "compare": "==", "value": 1});
    let no = json!({"type": "day", "compare": "!=", "value": 1});
    assert!(holds(yes.clone()));
    assert!(!holds(no.clone()));

    let group = |kind: &str, of: Value| holds(json!({"type": kind, "of": of}));
    assert!(group("all", json!([yes, yes])) && !group("all", json!([yes, no])));
    assert!(group("any", json!([no, yes])) && !group("any", json!([no, no])));
    assert!(group("not", no.clone()) && !group("not", yes.clone()));
    assert!(group("all", json!([])) && !group("any", json!([])));
    let two_of = |of: Value| holds(json!({"type": "atLeast", "count": 2, "of": of}));
    assert!(two_of(json!([yes, no, yes])) && !two_of(json!([yes, no, no])));

    let keys = |compare: &str, value: i32| {
        holds(json!({"type": "item", "item": "itm_key", "compare": compare, "value": value}))
    };
    assert!(keys("<", 2) && !keys("<", 1));
    assert!(keys("<=", 1) && !keys("<=", 0));
    assert!(keys(">", 0) && !keys(">", 1));
    assert!(keys(">=", 1) && !keys(">=", 2));

    let in_area = |area: &str| holds(json!({"type": "npcIn", "npc": "npc_mara", "area": area}));
    assert!(in_area("are_town") && !in_area("are_cave"));
    let stage = json!({"type": "questStage", "quest": "qst_q", "compare": "==", "stage": "stg_1"});
    assert!(!holds(stage), "a quest has no stage until it is active");
}

#[test]
fn amounts_stop_at_their_limits() {
    let (story, state) = after(
        json!([
            {"type": "giveItem", "item": "itm_key", "count": 4_000_000_000_u32},
            {"type": "adjustStat", "stat": "stt_nerve", "by": -9},
            {"type": "advanceDay", "by": 99}
        ]),
        json!({}),
    );
    let of = |subject| value(&story, &state, subject);
    assert_eq!(of(Subject::Item("itm_key".parse().unwrap())), 3);
    assert_eq!(of(Subject::Stat("stt_nerve".parse().unwrap())), -2);
    assert_eq!(of(Subject::Day), 5);
}

#[test]
fn walking_in_needs_an_open_unlocked_unplayed_scene() {
    let scenes = json!({
        "scn_linked": {"name": ""},
        "scn_once": {"name": "", "open": {}, "blocks": [line("blk_1")], "next": "leave"},
        "scn_again": {"name": "", "open": {}, "repeatable": true, "next": "leave"},
        "scn_cave": {"name": "", "open": {}, "area": "are_cave"},
        "scn_flag": {"name": "", "open": {"when": {"type": "flag", "flag": "flg_y", "is": true}}}
    });
    let (story, state) = after(json!([]), scenes.clone());
    assert_eq!(open(&story, &state), ["scn_again", "scn_once"]);

    let Moment::Roaming { scenes: list } = story.moment(&state) else {
        unreachable!()
    };
    assert!(story.act(&state, Action::Enter(list[1] + 1)).is_err());
    let state = go(&story, &state, Action::Enter(list[1]));
    let state = go(&story, &state, Action::Continue);
    assert_eq!(open(&story, &state), ["scn_again"]);

    let (story, state) = after(
        json!([
            {"type": "setAreaUnlocked", "area": "are_cave", "unlocked": true},
            {"type": "setFlag", "flag": "flg_y", "value": true}
        ]),
        scenes,
    );
    assert_eq!(
        open(&story, &state),
        ["scn_again", "scn_cave", "scn_flag", "scn_once"]
    );
}

#[test]
fn an_expired_scene_stays_closed_even_if_the_reason_passes() {
    let scenes = json!({"scn_b": {"name": "", "open": {
        "until": {"type": "flag", "flag": "flg_y", "is": true}}}});
    let flag = |value: bool| json!({"type": "setFlag", "flag": "flg_y", "value": value});
    let mut project = project(scenes);
    let two_triggers = json!({"name": "", "next": "leave", "blocks": [
        {"type": "trigger", "id": "blk_1", "effects": [flag(true)]},
        {"type": "trigger", "id": "blk_2", "effects": [flag(false)]}]});
    let a = "scn_a".parse().unwrap();
    project
        .scenes
        .insert(a, serde_json::from_value(two_triggers).unwrap());
    let story = Story::new(&project);
    assert_eq!(open(&story, &story.start()), Vec::<String>::new());
}

#[test]
fn quest_scenes_follow_the_life_of_the_quest() {
    let scenes = || json!({"scn_q": {"name": "", "quest": "qst_q", "open": {}}});
    let set = |status: &str| json!({"type": "setQuestStatus", "quest": "qst_q", "status": status});
    let flag = json!({"type": "setFlag", "flag": "flg_x", "value": true});
    let wait = json!({"type": "advanceDay", "by": 2});
    let is_open = |effects: Value| {
        let (story, state) = after(effects, scenes());
        !open(&story, &state).is_empty()
    };
    assert!(!is_open(json!([])), "cannot begin yet");
    assert!(is_open(json!([flag])), "can begin");
    assert!(!is_open(json!([flag, wait])), "missed");
    assert!(is_open(json!([set("active")])), "under way");
    assert!(!is_open(json!([set("active"), wait])), "ran out of time");
    assert!(is_open(json!([set("completed"), wait])), "done in time");
    assert!(!is_open(json!([set("failed")])), "failed");
}

#[test]
fn running_out_of_time_fails_active_quests_and_spreads() {
    let status = |quest: &str, effects: Value| {
        let (story, state) = after(effects, json!({}));
        value(&story, &state, Subject::QuestStatus(quest.parse().unwrap()))
    };
    let begin = |quest: &str| json!({"type": "setQuestStatus", "quest": quest, "status": "active"});
    let stage = json!({"type": "setQuestStage", "quest": "qst_q", "stage": "stg_2"});
    let wait = json!({"type": "advanceDay", "by": 2});
    let (not_started, active, failed) = (0, 1, 3);

    assert_eq!(status("qst_q", json!([stage])), active);
    assert_eq!(status("qst_q", json!([stage, wait])), failed);
    assert_eq!(status("qst_q", json!([wait])), not_started);
    let both = json!([begin("qst_q"), begin("qst_after"), wait]);
    assert_eq!(status("qst_after", both), failed);
}

#[test]
fn speakers_must_be_alive_and_present_unless_the_line_says_otherwise() {
    let problem = |effects: Value, presence: Value| {
        let mut speech = json!({"type": "dialogue", "id": "blk_1",
            "speaker": {"npc": "npc_mara"}, "text": ""});
        if !presence.is_null() {
            speech["presence"] = presence;
        }
        let story = story(json!({"scn_a": {"name": "", "area": "are_town",
            "blocks": [trigger(effects), speech]}}));
        story.speaker_problem(&story.start())
    };
    let status = |s: &str| json!([{"type": "setNpcStatus", "npc": "npc_mara", "status": s}]);
    let moved = json!([{"type": "moveNpc", "npc": "npc_mara", "to": "are_cave"}]);
    let gone = json!([{"type": "moveNpc", "npc": "npc_mara"}]);
    let here = Value::Null;

    assert_eq!(problem(json!([]), here.clone()), None);
    assert_eq!(
        problem(status("dead"), here.clone()),
        Some(SpeakerProblem::Dead)
    );
    assert_eq!(
        problem(status("missing"), here.clone()),
        Some(SpeakerProblem::Missing)
    );
    assert_eq!(
        problem(moved.clone(), here.clone()),
        Some(SpeakerProblem::Elsewhere)
    );
    assert_eq!(problem(gone, here), Some(SpeakerProblem::Elsewhere));
    assert_eq!(problem(moved, json!("remote")), None);
    assert_eq!(
        problem(status("dead"), json!("remote")),
        Some(SpeakerProblem::Dead)
    );
    assert_eq!(problem(status("dead"), json!("flashback")), None);
}

#[test]
fn every_way_of_getting_stuck_is_named() {
    let stuck = |scenes: Value| {
        let story = story(scenes);
        match story.moment(&story.start()) {
            Moment::Stuck(stuck) => stuck,
            other => panic!("not stuck: {other:?}"),
        }
    };
    let never = json!({"type": "flag", "flag": "flg_x", "is": true});
    assert_eq!(
        stuck(json!({"scn_a": {"name": ""}})),
        Stuck::Undecided {
            scene: 0,
            block: None
        }
    );
    assert_eq!(
        stuck(json!({"scn_a": {"name": "", "blocks": [
            {"type": "check", "id": "blk_1", "branches": []}]}})),
        Stuck::Undecided {
            scene: 0,
            block: Some(0)
        }
    );
    assert_eq!(
        stuck(
            json!({"scn_a": {"name": "", "blocks": [{"type": "choice", "id": "blk_1",
            "options": [{"id": "opt_1", "text": "", "when": never}]}]}})
        ),
        Stuck::NoOption { scene: 0, block: 0 }
    );
    assert_eq!(
        stuck(json!({"scn_a": {"name": "", "next": "leave"}})),
        Stuck::NothingOpen
    );
    assert!(matches!(
        stuck(json!({
            "scn_a": {"name": "", "next": {"scene": "scn_b"}},
            "scn_b": {"name": "", "next": {"scene": "scn_a"}}
        })),
        Stuck::Loop { .. }
    ));

    let empty = Story::new(&Project::new("Empty"));
    assert_eq!(empty.moment(&empty.start()), Moment::Stuck(Stuck::NoStart));
}

#[test]
fn a_chance_waits_for_an_outcome_and_can_be_passed_over() {
    let outcome = |id: &str, effects: Value, to: Value| json!({"id": id, "weight": 1, "effects": effects, "to": to});
    let on = json!([{"type": "setFlag", "flag": "flg_x", "value": true}]);
    let scenes = json!({"scn_a": {"name": "", "blocks": [
        {"type": "chance", "id": "blk_first", "outcomes": [
            outcome("out_on", on, json!("continue")),
            outcome("out_off", json!([]), json!("continue")),
            outcome("out_away", json!([]), json!({"scene": "scn_b"}))]},
        {"type": "chance", "id": "blk_second",
         "when": {"type": "flag", "flag": "flg_x", "is": true},
         "outcomes": [outcome("out_only", json!([]), json!("leave"))]},
        {"type": "chance", "id": "blk_empty", "outcomes": []}]},
        "scn_b": {"name": "", "next": "ending"}});
    let story = story(scenes);
    let start = story.start();
    let chance = |block, outcomes| Moment::Chance {
        scene: 0,
        block,
        outcomes,
    };
    assert_eq!(story.moment(&start), chance(0, 3));
    assert!(story.act(&start, Action::Pick(3)).is_err());
    assert!(story.act(&start, Action::Continue).is_err());

    let on = go(&story, &start, Action::Pick(0));
    assert_eq!(story.moment(&on), chance(1, 1));
    assert_eq!(
        value(&story, &on, Subject::Flag("flg_x".parse().unwrap())),
        1
    );
    let left = go(&story, &on, Action::Pick(0));
    assert_eq!(story.moment(&left), Moment::Stuck(Stuck::NothingOpen));

    // The second only happens with the flag on.
    let off = go(&story, &start, Action::Pick(1));
    let empty = Stuck::NoOption { scene: 0, block: 2 };
    assert_eq!(story.moment(&off), Moment::Stuck(empty));
    let away = go(&story, &start, Action::Pick(2));
    assert_eq!(story.moment(&away), Moment::Ended { scene: 1 });
}

/// A town where a shop can be walked into, or visited from two roads.
fn visits() -> Story {
    let visit = |id: &str, scene: &str| json!({"type": "visit", "id": id, "scene": scene});
    let option = |id: &str, to: Value| json!({"id": id, "text": "", "to": to});
    story(json!({
        "scn_a": {"name": "", "blocks": [visit("blk_a", "scn_shop"), line("blk_back")],
            "next": {"scene": "scn_b"}},
        "scn_b": {"name": "", "blocks": [visit("blk_b", "scn_shop"), visit("blk_b2", "scn_a")],
            "next": "leave"},
        "scn_jail": {"name": "", "blocks": [line("blk_jail")], "next": "leave"},
        "scn_shop": {"name": "", "open": {}, "repeatable": true, "blocks": [
            {"type": "choice", "id": "blk_shop", "options": [
                option("opt_buy", json!({"scene": "scn_shop"})),
                option("opt_steal", json!({"scene": "scn_jail"})),
                option("opt_done", json!("return"))]}],
            "next": "unset"}
    }))
}

#[test]
fn play_comes_back_from_a_visit() {
    let story = visits();
    let played = |state: &State, scene: &str| {
        value(&story, state, Subject::ScenePlayed(scene.parse().unwrap()))
    };
    let shop = Moment::Choice {
        scene: 3,
        block: 0,
        options: vec![0, 1, 2],
    };
    let start = story.start();
    assert_eq!(story.moment(&start), shop);

    // A scene that leads on to another is still on the way back.
    let bought = go(&story, &start, Action::Pick(0));
    assert_eq!(story.moment(&bought), shop);
    let back = go(&story, &bought, Action::Pick(2));
    assert_eq!(story.moment(&back), Moment::Line { scene: 0, block: 1 });
    assert_eq!((played(&back, "scn_shop"), played(&back, "scn_a")), (1, 0));

    // The same scene returns to another place the next time.
    let on = go(&story, &back, Action::Continue);
    assert_eq!(story.moment(&on), shop);
    assert_eq!(played(&on, "scn_a"), 1);
    let second = go(&story, &on, Action::Pick(2));
    assert_eq!(story.moment(&second), shop, "a visit in a visit");

    // Nothing leads back from jail, so what was waiting is over.
    let jail = go(&story, &start, Action::Pick(1));
    assert_eq!(story.moment(&jail), Moment::Line { scene: 2, block: 0 });
    assert_eq!(played(&jail, "scn_a"), 1);
    let free = go(&story, &jail, Action::Continue);
    assert_eq!(open(&story, &free), ["scn_shop"]);

    // Walked into, there is nowhere to return to but free roam.
    let inside = go(&story, &free, Action::Enter(3));
    let out = go(&story, &inside, Action::Pick(2));
    assert_eq!(out, free);
}

#[test]
fn scenes_that_visit_each_other_do_not_pile_up() {
    // Each place waits once at most, so there are only so many situations.
    let story = visits();
    let mut seen = std::collections::HashSet::new();
    let mut waiting = vec![story.start()];
    while let Some(state) = waiting.pop() {
        if !seen.insert(state.clone()) {
            continue;
        }
        let picks = (0..4).flat_map(|i| [Action::Pick(i), Action::Enter(i)]);
        let all = picks.chain([Action::Continue]);
        waiting.extend(all.filter_map(|action| story.act(&state, action).ok()));
        assert!(seen.len() < 1000);
    }

    let itself = story_of_visits(json!({"type": "visit", "id": "blk_v", "scene": "scn_a"}));
    let stuck = itself.moment(&itself.start());
    assert_eq!(stuck, Moment::Stuck(Stuck::Loop { scene: 0 }));
}

fn story_of_visits(visit: Value) -> Story {
    Story::new(&project(json!({
        "scn_a": {"name": "", "blocks": [visit], "next": "return"}
    })))
}

#[test]
fn a_visit_can_be_passed_over_or_lead_nowhere() {
    let never = json!({"type": "any", "of": []});
    let skipped = story_of_visits(json!({"type": "visit", "id": "blk_v", "when": never}));
    let moment = skipped.moment(&skipped.start());
    assert_eq!(moment, Moment::Stuck(Stuck::NothingOpen));
    let block = Some(0);
    let open = story_of_visits(json!({"type": "visit", "id": "blk_v"}));
    let moment = open.moment(&open.start());
    assert_eq!(moment, Moment::Stuck(Stuck::Undecided { scene: 0, block }));
    let gone = story_of_visits(json!({"type": "visit", "id": "blk_v", "scene": "scn_gone"}));
    let moment = gone.moment(&gone.start());
    assert_eq!(
        moment,
        Moment::Stuck(Stuck::NoDestination { scene: 0, block })
    );
}

#[test]
fn drafts_with_missing_things_still_play_and_list_every_fault() {
    let mut project = project(json!({"scn_a": {"name": "", "blocks": [
        trigger(json!([
            {"type": "setFlag", "flag": "flg_gone", "value": true},
            {"type": "setQuestStage", "quest": "qst_after", "stage": "stg_1"},
            {"type": "advanceDay", "by": 1}
        ])),
        line("blk_1")
    ], "next": {"scene": "scn_gone"}}}));
    project.settings.last_day = None;
    project.world.quests[0].availability = Availability::default();
    project.world.stats[0].max = -5;

    let story = Story::new(&project);
    let block = || Place::Block("scn_a".parse().unwrap(), "blk_t".parse().unwrap());
    let missing = |id: &str| FaultKind::Missing(id.into());
    let fault = |place, kind| Fault { place, kind };
    assert_eq!(
        story.faults(),
        [
            fault(Place::Stat("stt_nerve".parse().unwrap()), FaultKind::Limits),
            fault(Place::Scene("scn_a".parse().unwrap()), missing("scn_gone")),
            fault(block(), missing("flg_gone")),
            // Real, but it belongs to the other quest.
            fault(block(), missing("stg_1")),
            fault(block(), FaultKind::NoDayCounter),
        ]
    );
    let state = story.start();
    assert_eq!(story.moment(&state), Moment::Line { scene: 0, block: 1 });
    assert!(story.act(&state, Action::Pick(0)).is_err());
    let state = go(&story, &state, Action::Continue);
    let nowhere = Stuck::NoDestination {
        scene: 0,
        block: None,
    };
    assert_eq!(story.moment(&state), Moment::Stuck(nowhere));
}

/// A talk that can be had again, with things to ask once.
fn talk() -> Story {
    story(json!({
        "scn_a": {"name": "", "open": {}, "repeatable": true, "blocks": [
            {"type": "choice", "id": "blk_ask", "options": [
                {"id": "opt_name", "text": "", "once": true, "to": {"scene": "scn_a"}},
                {"id": "opt_key", "text": "", "once": true, "to": "leave",
                 "when": {"type": "flag", "flag": "flg_x", "is": false}},
                {"id": "opt_bye", "text": "", "to": "leave"}]}]}
    }))
}

#[test]
fn an_option_that_goes_away_is_offered_until_it_is_picked() {
    let story = talk();
    let options = |state: &State| match story.moment(state) {
        Moment::Choice { options, .. } => options,
        other => panic!("{other:?}"),
    };
    let start = story.start();
    assert_eq!(options(&start), [0, 1, 2]);
    let asked = go(&story, &start, Action::Pick(0));
    assert_eq!(options(&asked), [1, 2]);
    assert_eq!(story.act(&asked, Action::Pick(0)), Err(NotPossible));
    // It stays away when the scene is played again.
    let left = go(&story, &asked, Action::Pick(1));
    assert_eq!(options(&go(&story, &left, Action::Enter(0))), [2]);
}

#[test]
fn a_choice_can_run_out_of_options() {
    let story = story(json!({"scn_a": {"name": "", "blocks": [
        {"type": "choice", "id": "blk_ask", "options": [
            {"id": "opt_name", "text": "", "once": true, "to": {"scene": "scn_a"}}]}]}}));
    let asked = go(&story, &story.start(), Action::Pick(0));
    let stuck = Stuck::NoOption { scene: 0, block: 0 };
    assert_eq!(story.moment(&asked), Moment::Stuck(stuck));
}

#[test]
fn a_story_can_ask_how_often_a_scene_was_played() {
    let times = |compare: &str, value: u32| json!({"type": "timesPlayed", "scene": "scn_a", "compare": compare, "value": value});
    let story = story(json!({
        "scn_a": {"name": "", "open": {}, "repeatable": true, "next": "leave", "blocks": [line("blk_hi")]},
        "scn_exactly": {"name": "", "open": {"when": times("==", 2)}, "next": "leave"},
        "scn_late": {"name": "", "open": {"when": times(">=", 3)}, "next": "leave"},
        "scn_never": {"name": "", "open": {"when": times("==", 0)}, "next": "leave"}
    }));
    let mut state = story.start();
    let mut seen = Vec::new();
    for _ in 0..4 {
        state = go(&story, &state, Action::Continue);
        seen.push(open(&story, &state)[1..].join(" "));
        state = go(&story, &state, Action::Enter(0));
    }
    assert_eq!(seen, ["", "scn_exactly", "scn_late", "scn_late"]);
    // It counts no further than anything asks about, so there is an end to what can happen.
    let played = story.variable(&Subject::ScenePlayed("scn_a".parse().unwrap()));
    assert_eq!(story.variables()[played.unwrap()].max, 3);
    assert_eq!(state.value(played.unwrap()), 3);
}

#[test]
fn a_scene_counts_once_for_each_time_it_is_left() {
    let mut project = project(json!({
        "scn_a": {"name": "", "blocks": [
            {"type": "visit", "id": "blk_1", "scene": "scn_shop"},
            {"type": "visit", "id": "blk_2", "scene": "scn_shop"}, line("blk_end")], "next": "leave"},
        "scn_shop": {"name": "", "next": "return"}
    }));
    project.world.rules =
        serde_json::from_value(json!([{"id": "rul_r", "name": "", "must": "never",
        "when": {"type": "timesPlayed", "scene": "scn_shop", "compare": ">", "value": 5}}]))
        .unwrap();
    let story = Story::new(&project);
    assert_eq!(
        value(
            &story,
            &story.start(),
            Subject::ScenePlayed("scn_shop".parse().unwrap())
        ),
        2
    );
}
