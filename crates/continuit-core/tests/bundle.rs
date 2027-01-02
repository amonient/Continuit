//! Checks the story bundle, and writes out how stories play for the tests of
//! the players to compare with.

mod planted;
mod random;

use continuit_core::bundle;
use continuit_core::id::*;
use continuit_core::model::*;
use continuit_core::play::{Action, Moment, State, Stuck};
use continuit_core::simulator;
use continuit_core::story::{Story, Subject};
use continuit_core::variety::Variety;
use planted::*;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

const SAMPLES: [&str; 4] = ["linear", "hub", "open", "days"];

/// The samples and the project that uses every feature.
fn projects() -> Vec<(String, Project)> {
    let features = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/every-feature");
    SAMPLES
        .map(|name| (name.to_owned(), open(&samples().join(name))))
        .into_iter()
        .chain([("every-feature".into(), open(&features))])
        .collect()
}

#[test]
fn a_bundle_holds_the_whole_story_and_nothing_private() {
    for (name, mut project) in projects() {
        project
            .world
            .quests
            .iter_mut()
            .for_each(|q| q.notes = "secret".into());
        project
            .scenes
            .values_mut()
            .for_each(|s| s.notes = "secret".into());
        let text = bundle::render(&project);
        assert!(!text.contains("secret"), "{name}");
        assert!(bundle::is_bundle(text.as_bytes()), "{name}");

        // Put back together, it is the same project.
        let back = bundle::read(text.as_bytes()).unwrap();
        project
            .world
            .quests
            .iter_mut()
            .for_each(|q| q.notes.clear());
        // A game has pictures and sounds of its own.
        project.settings.page = PageLook::default();
        for scene in project.scenes.values_mut() {
            scene.notes.clear();
            scene.tags.clear();
            scene.picture = None;
            scene.music = None;
            for block in &mut scene.blocks {
                if let Block::Dialogue { sound, .. } = block {
                    *sound = None;
                }
            }
        }
        for npc in &mut project.world.npcs {
            npc.notes.clear();
            npc.portrait = None;
            npc.moods.clear();
        }
        assert_eq!(back.world.quests, project.world.quests, "{name}");
        assert_eq!(back.world.npcs, project.world.npcs, "{name}");
        assert_eq!(back.scenes, project.scenes, "{name}");
        assert_eq!(back.settings, project.settings, "{name}");
    }
}

#[test]
fn a_bundle_has_the_translations_without_what_they_were_made_from() {
    let (_, project) = projects()
        .into_iter()
        .find(|(name, _)| name == "every-feature")
        .unwrap();
    let bundle: Value = serde_json::from_str(&bundle::render(&project)).unwrap();
    assert_eq!(bundle["language"], "en-GB");
    let french = bundle["translations"]["fr"].as_object().unwrap();
    assert_eq!(french["page:continue"], "Continuer");
    assert_eq!(french["blk_3"], "Ne la sonne *pas*. {itm_rope} cordes.");
    assert_eq!(french.len(), 4);
}

/// Players from before there was chance can go on with the stories they know.
#[test]
fn only_a_story_with_chance_or_visits_needs_a_newer_player() {
    for (name, project) in projects() {
        let bundle: Value = serde_json::from_str(&bundle::render(&project)).unwrap();
        let version = if name == "every-feature" { 6 } else { 2 };
        assert_eq!(bundle["continuit"], version, "{name}");
    }
    for scene in [
        json!({"name": "", "next": "return"}),
        json!({"name": "", "blocks": [{"type": "visit", "id": "blk_v", "scene": "scn_a"}]}),
        json!({"name": "", "blocks": [{"type": "check", "id": "blk_c", "branches": [],
            "otherwise": "return"}]}),
    ] {
        let mut project = Project::new("x");
        project.scenes.insert("scn_a".parse().unwrap(), from(scene));
        let bundle: Value = serde_json::from_str(&bundle::render(&project)).unwrap();
        assert_eq!(bundle["continuit"], 3);
    }
}

#[test]
fn a_story_that_counts_or_has_options_that_go_away_needs_a_newer_player() {
    let times = json!({"type": "timesPlayed", "scene": "scn_a", "compare": ">", "value": 1});
    let scenes = [
        json!({"name": "", "open": {"until": {"type": "not", "of": times}}}),
        json!({"name": "", "blocks": [{"type": "choice", "id": "blk_c",
            "options": [{"id": "opt_o", "text": "", "once": true}]}]}),
    ];
    for scene in scenes {
        let mut project = Project::new("x");
        project.scenes.insert("scn_a".parse().unwrap(), from(scene));
        let bundle: Value = serde_json::from_str(&bundle::render(&project)).unwrap();
        assert_eq!(bundle["continuit"], 6);
    }
    // A rule stays behind, whatever it asks.
    let mut project = Project::new("x");
    project.world.rules =
        from(json!([{"id": "rul_r", "name": "", "must": "never", "when": times}]));
    let bundle: Value = serde_json::from_str(&bundle::render(&project)).unwrap();
    assert_eq!(bundle["continuit"], 2);
}

#[test]
fn a_bundle_from_a_newer_version_is_not_guessed_at() {
    let text = bundle::render(&Project::new("x"));
    assert!(bundle::read(text.as_bytes()).is_some());
    // Some editors put a mark before the text.
    assert!(bundle::read(format!("\u{feff}{text}").as_bytes()).is_some());
    let newer = text.replace("\"continuit\": 2", "\"continuit\": 7");
    assert_ne!(newer, text);
    assert!(bundle::read(newer.as_bytes()).is_none());
}

#[test]
fn the_samples_of_the_players_are_up_to_date() {
    let text = bundle::render(&open(&samples().join("hub")));
    for folder in [
        "unity/org.continuit.player/Samples~/StoryPlayer",
        "godot/addons/continuit/sample",
    ] {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../..")
            .join(folder)
            .join("The Lantern Festival.json");
        if std::env::var_os("UPDATE").is_some() {
            fs::write(&path, &text).unwrap();
        }
        assert!(
            fs::read_to_string(&path).unwrap() == text,
            "run this test again with UPDATE set, to export the sample afresh"
        );
    }
}

#[test]
fn other_files_are_not_mistaken_for_a_bundle() {
    for other in [
        "",
        "[]",
        "{}",
        r#"{"name": "x"}"#,
        r#"{"format": 1, "name": "x"}"#,
    ] {
        assert!(!bundle::is_bundle(other.as_bytes()), "{other}");
    }
}

// ---- What players are compared with ----

/// Every situation play can get to, in the order they are found, with what each
/// action leads to: a place in the list, or null when that is past `most`. Words that
/// vary by themselves go on along the way that found each situation. Where another way
/// there has other words, those come third.
fn walk(project: &Project, most: usize) -> Value {
    let story = Story::new(project);
    let start = story.start();
    let mut known = HashMap::from([(start.clone(), 0)]);
    let seed = project.scenes.len() as u32 * 2_654_435;
    let mut states = vec![(start, Variety::new(project, seed))];
    let mut walked = Vec::new();
    while walked.len() < most.min(states.len()) {
        let (state, variety) = states[walked.len()].clone();
        let mut next = Vec::new();
        for (name, action) in actions(project, &story, &state) {
            let after = story.act(&state, action).unwrap();
            let mut varied = variety.clone();
            if let Moment::Line { scene, block } | Moment::Choice { scene, block, .. } =
                story.moment(&state)
            {
                let left = &project.scenes[story.scene_id(scene)].blocks[block];
                varied.go_on(project, simulator::texts(left));
            }
            let text = says(project, &story, &varied, &after);
            let index = *known.entry(after.clone()).or_insert_with(|| {
                states.push((after, varied));
                states.len() - 1
            });
            let (found, usual) = &states[index];
            if says(project, &story, usual, found) == text {
                next.push(json!([name, (index < most).then_some(index)]));
            } else {
                next.push(json!([name, (index < most).then_some(index), text]));
            }
        }
        let values = (0..story.variables().len())
            .filter(|&v| is_told(&story.variables()[v].subject))
            .map(|v| state.value(v));
        walked.push(json!({
            "now": describe(project, &story, &state),
            "says": says(project, &story, &variety, &state),
            "values": values.collect::<Vec<_>>(),
            "next": next,
        }));
    }
    // A game can count on, so it needs to know where Continuit stops.
    let told = story.variables().iter().filter(|v| is_told(&v.subject));
    let variables = told.map(|v| match &v.subject {
        Subject::ScenePlayed(_) if v.max > 1 => format!("{} {}", subject(&v.subject), v.max),
        other => subject(other),
    });
    json!({
        "story": bundle::render(project),
        "variables": variables.collect::<Vec<_>>(),
        "seed": seed,
        "isWhole": walked.len() == states.len(),
        "states": walked,
    })
}

fn actions(project: &Project, story: &Story, state: &State) -> Vec<(String, Action)> {
    match story.moment(state) {
        Moment::Line { .. } => vec![("continue".into(), Action::Continue)],
        Moment::Choice {
            scene,
            block,
            options,
        } => {
            let Block::Choice { options: all, .. } =
                &project.scenes[story.scene_id(scene)].blocks[block]
            else {
                unreachable!()
            };
            let name = |o: usize| (all[o].id.to_string(), Action::Pick(o));
            options.into_iter().map(name).collect()
        }
        Moment::Chance { scene, block, .. } => {
            let Block::Chance { outcomes, .. } =
                &project.scenes[story.scene_id(scene)].blocks[block]
            else {
                unreachable!()
            };
            let name = |(i, o): (usize, &Outcome)| (o.id.to_string(), Action::Pick(i));
            outcomes.iter().enumerate().map(name).collect()
        }
        Moment::Roaming { scenes } => {
            let name = |s: usize| (story.scene_id(s).to_string(), Action::Enter(s));
            scenes.into_iter().map(name).collect()
        }
        _ => vec![],
    }
}

/// What the player is faced with, in the words of `docs/story-bundle.md`.
fn describe(project: &Project, story: &Story, state: &State) -> String {
    let scene = |s: usize| story.scene_id(s).as_str();
    let block = |s: usize, b: usize| project.scenes[story.scene_id(s)].blocks[b].id().as_str();
    match story.moment(state) {
        Moment::Line { scene: s, block: b } => format!("line {} {}", scene(s), block(s, b)),
        Moment::Choice {
            scene: s, block: b, ..
        } => {
            format!("choice {} {}", scene(s), block(s, b))
        }
        Moment::Chance {
            scene: s, block: b, ..
        } => format!("chance {} {}", scene(s), block(s, b)),
        Moment::Roaming { .. } => "roaming".into(),
        Moment::Ended { scene: s } => format!("ended {}", scene(s)),
        Moment::Stuck(stuck) => match stuck {
            Stuck::NoStart => "stuck noStart".into(),
            Stuck::Undecided { scene: s, .. } => format!("stuck undecided {}", scene(s)),
            Stuck::NoDestination { scene: s, .. } => format!("stuck noDestination {}", scene(s)),
            Stuck::NoOption { scene: s, .. } => format!("stuck noOption {}", scene(s)),
            Stuck::NothingOpen => "stuck nothingOpen".into(),
            Stuck::Loop { scene: s } => format!("stuck loop {}", scene(s)),
        },
    }
}

/// What the player gets to read, with the values in it. The stars in these
/// stories are all for styling. Options are sorted by ID.
fn says(project: &Project, story: &Story, variety: &Variety, state: &State) -> Vec<String> {
    let texts = match story.moment(state) {
        Moment::Line { scene, block } | Moment::Choice { scene, block, .. } => {
            match &project.scenes[story.scene_id(scene)].blocks[block] {
                Block::Dialogue { text, .. } => vec![text],
                Block::Choice {
                    prompt, options, ..
                } => {
                    let is_left = |option: &&ChoiceOption| {
                        let picked = story.variable(&Subject::OptionPicked(option.id.clone()));
                        picked.is_none_or(|picked| state.value(picked) == 0)
                    };
                    let mut options: Vec<_> = options.iter().filter(is_left).collect();
                    options.sort_by(|a, b| a.id.cmp(&b.id));
                    let options = options.into_iter().map(|o| &o.text);
                    [prompt].into_iter().chain(options).collect()
                }
                _ => unreachable!("nothing else stops for the player"),
            }
        }
        _ => vec![],
    };
    let player = project.settings.player_name.as_deref().unwrap_or("Player");
    let fill = |text: &String| {
        let mut text = text.clone();
        for (index, wording) in project.world.wordings.iter().enumerate() {
            let case = variety.case_of(project, index);
            let words = wording.says(case.unwrap_or_else(|| story.case_of(index, state)));
            text = text.replace(&format!("{{{}}}", wording.id), words);
        }
        text = text.replace('*', "").replace("{player}", player);
        // Recorded moves say which option was picked, and nothing that was typed.
        for answer in &project.world.answers {
            text = text.replace(&format!("{{{}}}", answer.id), &answer.start);
        }
        for (index, variable) in story.variables().iter().enumerate() {
            let name = match &variable.subject {
                Subject::Item(id) => id.to_string(),
                Subject::Stat(id) => id.to_string(),
                Subject::Faction(id) => id.to_string(),
                Subject::Day if project.settings.last_day.is_some() => "day".into(),
                _ => continue,
            };
            text = text.replace(&format!("{{{name}}}"), &state.value(index).to_string());
        }
        text
    };
    texts.into_iter().map(fill).collect()
}

/// Whether a game can ask for it. What was picked before shows in the options.
fn is_told(subject: &Subject) -> bool {
    !matches!(subject, Subject::OptionPicked(_))
}

fn subject(subject: &Subject) -> String {
    match subject {
        Subject::Flag(id) => format!("flag {id}"),
        Subject::Item(id) => format!("item {id}"),
        Subject::Stat(id) => format!("stat {id}"),
        Subject::Faction(id) => format!("faction {id}"),
        Subject::NpcStatus(id) => format!("npcStatus {id}"),
        Subject::NpcArea(id) => format!("npcArea {id}"),
        Subject::AreaUnlocked(id) => format!("areaUnlocked {id}"),
        Subject::QuestStatus(id) => format!("questStatus {id}"),
        Subject::QuestStage(id) => format!("questStage {id}"),
        Subject::QuestExpired(id) => format!("expired {id}"),
        Subject::Day => "day".into(),
        Subject::ScenePlayed(id) => format!("played {id}"),
        Subject::OptionPicked(_) => unreachable!("a game is not told"),
        Subject::SceneExpired(id) => format!("expired {id}"),
    }
}

fn from<T: serde::de::DeserializeOwned>(json: Value) -> T {
    serde_json::from_value(json).unwrap()
}

/// Fills in what the random stories leave out: items, factions, stages gone by
/// their limits, very large numbers, and things that do not exist.
fn stretched(seed: u64) -> Project {
    let mut project = random::random_story(seed);
    let rng = &mut fastrand::Rng::with_seed(seed);
    let says = [
        "",
        "{stt_n}",
        "Day {day}, {player}.",
        "{itm_i} {itm_big} {fac_f}{fac_big}",
        "{flg_x} {Name} {",
        "{wrd_a}, *{wrd_b}* {wrd_gone}",
        "{wrd_c}",
        "{wrd_d}-{wrd_c}",
    ];
    if rng.u8(..3) > 0 {
        let scenes = project.scenes.len();
        project.world.wordings = from(json!([
            {"id": "wrd_a", "name": "", "text": "{stt_n} *or* {player}", "cases": [
                {"id": "cas_1", "when": random::condition(rng, scenes, 2), "text": "day {day}"},
                {"id": "cas_2", "when": random::condition(rng, scenes, 1)}]},
            {"id": "wrd_b", "name": "", "cases": [
                {"id": "cas_3", "when": random::condition(rng, scenes, 2), "text": "{wrd_gone}!"}]}]));
        for id in ["wrd_c", "wrd_d"] {
            let varies = ["inOrder", "around", "random", "random"][rng.usize(..4)];
            let texts = ["first", "*day* {day}", "", "{stt_n}", "fifth"];
            let cases: Vec<_> = (0..rng.usize(..6))
                .map(|i| json!({"id": format!("cas_{id}{i}"), "text": texts[i]}))
                .collect();
            let wording =
                json!({"id": id, "name": "", "varies": varies, "cases": cases, "text": "none"});
            project.world.wordings.push(from(wording));
        }
    }
    project.settings.player_name = rng.bool().then(|| "Wren".into());
    for block in project.scenes.values_mut().flat_map(|s| &mut s.blocks) {
        let mut say = |text: &mut String| *text = says[rng.usize(..says.len())].into();
        match block {
            Block::Dialogue { text, .. } => say(text),
            Block::Choice {
                prompt, options, ..
            } => {
                say(prompt);
                options.iter_mut().for_each(|option| say(&mut option.text));
            }
            _ => {}
        }
    }
    if rng.u8(..3) > 0 {
        return project;
    }
    project.world.items = from(json!([
        {"id": "itm_i", "name": "", "start": 1, "max": 2},
        {"id": "itm_big", "name": "", "max": 4_000_000_000u32}]));
    project.world.factions = from(json!([
        {"id": "fac_f", "name": "", "min": -5, "start": 9, "max": 3},
        {"id": "fac_big", "name": "", "min": i32::MIN, "start": 0, "max": i32::MAX}]));
    let effects = [
        json!({"type": "giveItem", "item": "itm_i", "count": 1}),
        json!({"type": "takeItem", "item": "itm_i", "count": 3}),
        json!({"type": "giveItem", "item": "itm_big", "count": 3_000_000_000u32}),
        json!({"type": "takeItem", "item": "itm_big", "count": 1}),
        json!({"type": "adjustFaction", "faction": "fac_f", "by": -4}),
        json!({"type": "adjustFaction", "faction": "fac_big", "by": i32::MIN}),
        json!({"type": "adjustFaction", "faction": "fac_big", "by": 2_000_000_000}),
        json!({"type": "moveNpc", "npc": "npc_m"}),
        json!({"type": "moveNpc", "npc": "npc_m", "to": "are_gone"}),
        json!({"type": "setFlag", "flag": "flg_gone", "value": true}),
        json!({"type": "setQuestStage", "quest": "qst_b", "stage": "stg_1"}),
        json!({"type": "advanceDay", "by": 4_000_000_000u32}),
    ];
    let conditions = [
        json!({"type": "item", "item": "itm_i", "compare": ">", "value": 1}),
        json!({"type": "item", "item": "itm_big", "compare": ">=", "value": 2_500_000_000u32}),
        json!({"type": "faction", "faction": "fac_f", "compare": "<=", "value": 0}),
        json!({"type": "faction", "faction": "fac_big", "compare": "<", "value": 0}),
        json!({"type": "areaUnlocked", "area": "are_q", "is": false}),
        json!({"type": "not", "of": {"type": "flag", "flag": "flg_gone", "is": true}}),
        json!({"type": "npcIn", "npc": "npc_m", "area": "are_gone"}),
        json!({"type": "scenePlayed", "scene": "scn_gone", "is": false}),
        json!({"type": "all", "of": []}),
        json!({"type": "any", "of": []}),
        json!({"type": "atLeast", "count": 0, "of": []}),
    ];
    for scene in project.scenes.values_mut() {
        for block in &mut scene.blocks {
            match block {
                Block::Trigger { effects: list, .. } => {
                    list.push(from(effects[rng.usize(..effects.len())].clone()));
                }
                Block::Dialogue { when, .. } => {
                    *when = Some(from(conditions[rng.usize(..conditions.len())].clone()));
                }
                Block::Choice { options, .. } => {
                    let option = &mut options[0];
                    option.when = Some(from(conditions[rng.usize(..conditions.len())].clone()));
                    option
                        .effects
                        .push(from(effects[rng.usize(..effects.len())].clone()));
                    if rng.u8(..12) == 0 {
                        option.to = Destination::Scene("scn_gone".parse::<SceneId>().unwrap());
                    }
                }
                Block::Chance { when, outcomes, .. } => {
                    *when = Some(from(conditions[rng.usize(..conditions.len())].clone()));
                    outcomes[0]
                        .effects
                        .push(from(effects[rng.usize(..effects.len())].clone()));
                    if rng.u8(..12) == 0 {
                        outcomes.clear();
                    }
                }
                Block::Visit { when, scene, .. } => {
                    *when = Some(from(conditions[rng.usize(..conditions.len())].clone()));
                    if rng.u8(..12) == 0 {
                        *scene = Some("scn_gone".parse().unwrap());
                    }
                }
                Block::Check { branches, .. } => {
                    branches[0].when = from(conditions[rng.usize(..conditions.len())].clone());
                }
            }
        }
    }
    if rng.u8(..4) == 0 {
        // A quest that runs out ends another, which ends a scene.
        let begin = |quest| json!({"type": "setQuestStatus", "quest": quest, "status": "active"});
        let failed = |quest| json!({"type": "questStatus", "quest": quest, "is": "failed"});
        project.world.quests[0].availability.until =
            Some(from(json!({"type": "day", "compare": ">=", "value": 2})));
        project.world.quests[1].availability.until = Some(from(failed("qst_a")));
        let first = project.scenes.values_mut().next().unwrap();
        let effects = json!([begin("qst_a"), begin("qst_b"), {"type": "advanceDay", "by": 1}]);
        first.blocks.insert(
            0,
            from(json!({"type": "trigger", "id": "blk_chain", "effects": effects})),
        );
        if let Some(open) = project.scenes.values_mut().find_map(|s| s.open.as_mut()) {
            open.until = Some(from(failed("qst_b")));
        }
    }
    match rng.u8(..12) {
        0 => project.settings.last_day = None,
        1 => project.settings.start = None,
        _ => {}
    }
    project
}

/// Run by the tests in `unity`. Writes to the folder in `WALKS`.
#[test]
#[ignore = "only makes files for the tests of the players"]
fn write_walks() {
    let folder = PathBuf::from(std::env::var("WALKS").expect("WALKS is where to write"));
    let count: u64 = std::env::var("STORIES").map_or(3_000, |n| n.parse().unwrap());
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("text.list"), include_str!("fixtures/text.json")).unwrap();
    let answers = include_str!("fixtures/answers.json");
    fs::write(folder.join("answers.list"), answers).unwrap();
    let save = |name: &str, walks: &[Value]| {
        fs::write(folder.join(name), serde_json::to_string(walks).unwrap()).unwrap();
    };
    for (name, project) in projects() {
        let walk = walk(&project, 200_000);
        assert!(
            walk["isWhole"].as_bool().unwrap(),
            "{name} has too many situations"
        );
        println!(
            "{name}: {} situations",
            walk["states"].as_array().unwrap().len()
        );
        save(&format!("{name}.json"), &[walk]);
    }
    for sample in SAMPLES {
        let walks: Vec<_> = planted(sample)
            .iter()
            .map(|fault| walk(&open(plant(sample, &fault.edits).path()), 200_000))
            .collect();
        println!("{sample}: {} planted faults", walks.len());
        save(&format!("faults-{sample}.json"), &walks);
    }
    // Many to a file, since opening a file is slower than playing a story.
    for (index, seeds) in (0..count).collect::<Vec<_>>().chunks(500).enumerate() {
        let walks: Vec<_> = seeds
            .iter()
            .map(|&seed| walk(&stretched(seed), 300))
            .collect();
        save(&format!("random-{index}.json"), &walks);
    }
}

#[test]
fn only_stories_with_answers_or_wordings_need_a_newer_player() {
    let (_, mut project) = projects().pop().unwrap();
    let head = |project: &Project| {
        let bundle: Value = serde_json::from_str(&bundle::render(project)).unwrap();
        (
            bundle["continuit"].clone(),
            bundle["world"]["wordings"].clone(),
        )
    };
    let (version, wordings) = head(&project);
    assert_eq!(version, 6);
    for block in project.scenes.values_mut().flat_map(|s| &mut s.blocks) {
        if let Block::Choice { options, .. } = block {
            for option in options {
                option.once = false;
                if matches!(option.when, Some(Condition::TimesPlayed { .. })) {
                    option.when = None;
                }
            }
        }
    }
    assert_eq!(head(&project).0, 5);
    for scene in project.scenes.values_mut() {
        for block in &mut scene.blocks {
            if let Block::Choice { typed, .. } = block {
                *typed = false;
            }
        }
    }
    assert_eq!(head(&project).0, 5);
    project.world.answers.clear();
    assert_eq!(head(&project).0, 4);
    assert_eq!(wordings[0].get("notes"), None);
    project.world.wordings.clear();
    assert_eq!(head(&project), (json!(3), Value::Null));
}

#[test]
fn the_authors_rules_and_tags_stay_behind() {
    let (_, project) = projects()
        .into_iter()
        .find(|(name, _)| name == "every-feature")
        .unwrap();
    assert!(!project.world.rules.is_empty() && !project.world.tags.is_empty());
    let text = bundle::render(&project);
    for private in ["rules", "rul_", "tags", "tag_", "stk_"] {
        assert!(!text.contains(private), "{private}");
    }
    assert_eq!(bundle::read(text.as_bytes()).unwrap().world.rules, []);
}
