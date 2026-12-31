//! Checks the sample stories, and that each planted fault does what its
//! expected results say.
//!
//! The samples are small enough to try every possible playthrough, so the
//! expected results here do not rest on the checker they will be used to test.

mod oracle;

use continuit_core::checks::{self, AlertKind};
use continuit_core::deep::Limits;
use continuit_core::model::*;
use continuit_core::report::{self, Problem, Replay};
use continuit_core::simulator::{self, Move, Now, Playthrough};
use continuit_core::store::Store;
use continuit_core::story::{FaultKind, Story};
use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;

fn samples() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../samples")
}

fn files(root: &Path) -> Vec<String> {
    let mut files = vec!["continuit.json".into(), "layout.json".into()];
    for dir in ["scenes", "world"] {
        for entry in fs::read_dir(root.join(dir)).unwrap() {
            let name = entry.unwrap().file_name();
            files.push(format!("{dir}/{}", name.to_str().unwrap()));
        }
    }
    files
}

fn open(root: &Path) -> Project {
    match Store::open(root) {
        Ok((_, project)) => project,
        Err(error) => panic!("{}: {error}", root.display()),
    }
}

// ---- Planted faults ----

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Planted {
    id: String,
    why: String,
    edits: Vec<Edit>,
    expect: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Edit {
    file: String,
    /// A JSON pointer. Setting `/-` in a list adds to its end.
    at: String,
    set: Option<Value>,
    #[serde(default)]
    remove: bool,
}

fn planted(sample: &str) -> Vec<Planted> {
    let path = samples().join(format!("faults/{sample}.json"));
    serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
}

/// Copies a sample and makes the edits.
fn plant(sample: &str, edits: &[Edit]) -> TempDir {
    let from = samples().join(sample);
    let dir = tempfile::tempdir().unwrap();
    for file in files(&from) {
        let to = dir.path().join(&file);
        fs::create_dir_all(to.parent().unwrap()).unwrap();
        fs::copy(from.join(&file), to).unwrap();
    }
    for edit in edits {
        let path = dir.path().join(&edit.file);
        let mut json: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        let (parent, key) = edit.at.rsplit_once('/').unwrap();
        let parent = json.pointer_mut(parent).unwrap();
        let place = format!("{} {}", edit.file, edit.at);
        assert_ne!(edit.set.is_some(), edit.remove, "{place}");
        match (parent, &edit.set) {
            (Value::Object(map), Some(value)) => {
                map.insert(key.into(), value.clone());
            }
            (Value::Object(map), None) => {
                map.remove(key).expect(&place);
            }
            (Value::Array(list), Some(value)) if key == "-" => list.push(value.clone()),
            (Value::Array(list), Some(value)) => {
                list[key.parse::<usize>().unwrap()] = value.clone()
            }
            (Value::Array(list), None) => {
                list.remove(key.parse().unwrap());
            }
            _ => panic!("nothing to edit at {place}"),
        }
        fs::write(path, json.to_string()).unwrap();
    }
    dir
}

// ---- What is wrong with a project ----

/// Everything wrong that can be found without the checker, in the wording used
/// by `samples/faults`. The kinds in [`UNCONFIRMED`] are not looked for.
fn findings(project: &Project) -> BTreeSet<String> {
    let story = Story::new(project);
    let mut found = BTreeSet::new();
    faults(&story, &mut found);
    orphans(project, &mut found);
    found.extend(oracle::deep_findings(project).unwrap().into_keys());
    found
}

fn faults(story: &Story, found: &mut BTreeSet<String>) {
    for fault in story.faults() {
        let place = fault.place.id();
        found.insert(match &fault.kind {
            FaultKind::Missing(id) => format!("missing {place} {id}"),
            FaultKind::Limits => format!("limits {place}"),
            FaultKind::NoDayCounter => format!("noDayCounter {place}"),
        });
    }
}

/// Things that change but are never checked, or are checked but never change.
fn orphans(project: &Project, found: &mut BTreeSet<String>) {
    fn visit(json: &Value, set: &mut BTreeSet<String>, checked: &mut BTreeSet<String>) {
        match json {
            Value::Array(list) => list.iter().for_each(|v| visit(v, set, checked)),
            Value::Object(map) => {
                let kind = map.get("type").and_then(Value::as_str).unwrap_or("");
                let (into, field) = match kind {
                    "setFlag" => (&mut *set, "flag"),
                    "giveItem" | "takeItem" => (&mut *set, "item"),
                    "adjustStat" => (&mut *set, "stat"),
                    "adjustFaction" => (&mut *set, "faction"),
                    "setAreaUnlocked" => (&mut *set, "area"),
                    "flag" | "item" | "stat" | "faction" => (&mut *checked, kind),
                    _ => (&mut *set, ""),
                };
                if let Some(id) = map.get(field).and_then(Value::as_str) {
                    into.insert(id.into());
                }
                map.values().for_each(|v| visit(v, set, checked));
            }
            _ => {}
        }
    }
    let (mut set, mut checked) = Default::default();
    for json in [
        serde_json::to_value(&project.scenes).unwrap(),
        serde_json::to_value(&project.world.quests).unwrap(),
    ] {
        visit(&json, &mut set, &mut checked);
    }

    let world = &project.world;
    let ids = (world.flags.iter().map(|x| x.id.as_str()))
        .chain(world.items.iter().map(|x| x.id.as_str()))
        .chain(world.stats.iter().map(|x| x.id.as_str()))
        .chain(world.factions.iter().map(|x| x.id.as_str()));
    for id in ids {
        match (set.contains(id), checked.contains(id)) {
            (false, true) => found.insert(format!("neverSet {id}")),
            (true, false) => found.insert(format!("neverChecked {id}")),
            (false, false) => found.insert(format!("unused {id}")),
            (true, true) => false,
        };
    }
    for area in world.areas.iter().filter(|area| !area.unlocked) {
        if !set.contains(area.id.as_str()) {
            found.insert(format!("neverSet {}", area.id));
        }
    }
}

// ---- The checker ----

/// Results that playing every route cannot confirm by itself.
const UNCONFIRMED: [&str; 3] = ["contradiction", "neverExpires", "unfinished"];

/// Results that need playthroughs, so the instant checks do not give them.
const DEEP: [&str; 3] = ["ghostSpeaker", "softLock", "unreachable"];

fn is_one_of(kinds: &[&str], result: &str) -> bool {
    kinds.contains(&result.split(' ').next().unwrap())
}

fn instant_checks(project: &Project) -> BTreeSet<String> {
    let alerts = checks::check(project, &Story::new(project));
    let results: BTreeSet<_> = alerts
        .iter()
        .map(|alert| {
            let place = alert.place.id();
            match &alert.kind {
                AlertKind::Missing(id) => format!("missing {place} {id}"),
                AlertKind::Limits => format!("limits {place}"),
                AlertKind::NoDayCounter => format!("noDayCounter {place}"),
                AlertKind::Unfinished => format!("unfinished {place}"),
                AlertKind::NeverSet => format!("neverSet {place}"),
                AlertKind::NeverChecked => format!("neverChecked {place}"),
                AlertKind::Unused => format!("unused {place}"),
                AlertKind::Contradiction => format!("contradiction {place}"),
                AlertKind::NeverExpires => format!("neverExpires {place}"),
            }
        })
        .collect();
    assert_eq!(results.len(), alerts.len(), "an alert was repeated");
    results
}

// ---- Tests ----

fn check_sample(sample: &str) {
    let root = samples().join(sample);
    let project = open(&root);
    assert_eq!(findings(&project), BTreeSet::new(), "{sample} is not clean");
    assert_eq!(instant_checks(&project), BTreeSet::new(), "{sample}");
    let (found, not_proven) = oracle::deep_checks(&project, Limits::default());
    assert!(
        found.is_empty() && not_proven.is_empty(),
        "{sample}: {found:?}"
    );

    // Opening and saving a sample must not leave changes in Git.
    let dir = tempfile::tempdir().unwrap();
    Store::create(dir.path()).save(&project).unwrap();
    for file in files(&root) {
        let read = |root: &Path| fs::read_to_string(root.join(&file)).unwrap();
        assert_eq!(read(dir.path()), read(&root), "{sample}/{file}");
    }

    let mut wrong = String::new();
    for fault in planted(sample) {
        let project = open(plant(sample, &fault.edits).path());
        let instant: BTreeSet<_> = fault.expect.iter().cloned().collect();
        let instant = instant.into_iter().filter(|e| !is_one_of(&DEEP, e));
        assert_eq!(
            instant_checks(&project),
            instant.collect(),
            "{sample}/{}",
            fault.id
        );

        let (deep, not_proven) = oracle::deep_checks(&project, Limits::default());
        assert!(not_proven.is_empty());
        let expected: BTreeSet<_> = fault.expect.iter().cloned().collect();
        let expected = expected.into_iter().filter(|e| is_one_of(&DEEP, e));
        assert_eq!(
            deep.into_keys().collect::<BTreeSet<_>>(),
            expected.collect(),
            "{sample}/{}",
            fault.id
        );

        let found = findings(&project);
        let (unconfirmed, expected): (BTreeSet<_>, BTreeSet<_>) = fault
            .expect
            .into_iter()
            .partition(|e| is_one_of(&UNCONFIRMED, e));
        // Something with a contradictory condition can never be reached.
        for result in unconfirmed {
            if let Some(id) = result.strip_prefix("contradiction ") {
                assert!(found.contains(&format!("unreachable {id}")), "{id}");
            }
        }
        assert!(!fault.why.is_empty());
        if found != expected {
            let list =
                |a: &BTreeSet<String>, b| a.difference(b).cloned().collect::<Vec<_>>().join(", ");
            wrong += &format!(
                "\n{sample}/{}\n  found but not expected: {}\n  expected but not found: {}",
                fault.id,
                list(&found, &expected),
                list(&expected, &found)
            );
        }
    }
    assert!(wrong.is_empty(), "{wrong}");
}

#[test]
fn linear() {
    check_sample("linear");
}

#[test]
fn hub() {
    check_sample("hub");
}

#[test]
fn open_world() {
    check_sample("open");
}

#[test]
fn days() {
    check_sample("days");
}

// ---- The simulator ----

/// Every alert with a way there opens in the simulator where things go wrong.
#[test]
fn alerts_open_in_the_simulator_at_the_point_of_failure() {
    let mut opened = 0;
    for sample in ["linear", "hub", "open", "days"] {
        for fault in planted(sample) {
            let name = format!("{sample}/{}", fault.id);
            let project = open(plant(sample, &fault.edits).path());
            let story = Story::new(&project);
            let instant = report::instant(&project, &story);
            let routes = report::routes(&project, &story, &instant, Limits::default());
            for alert in &routes.alerts {
                let Some(index) = alert.route else { continue };
                let Replay { mut moves, rest } = routes.replay(&project, &story, index).unwrap();
                let play = |moves: &[Move]| {
                    let playthrough = Playthrough {
                        moves: moves.to_vec(),
                        ..Playthrough::default()
                    };
                    let played = simulator::play(&project, &story, &playthrough);
                    assert_eq!(played.moves, moves.len(), "{name}");
                    played
                };
                let there = play(&moves);
                let place = &alert.place;
                match &alert.problem {
                    Problem::GhostSpeaker { because } => {
                        let Now::Line { block, problem, .. } = there.now else {
                            panic!("{name}: {:?}", there.now);
                        };
                        assert_eq!(Some(block.as_str()), place.block.as_deref(), "{name}");
                        assert_eq!(problem, Some(*because), "{name}");
                    }
                    Problem::SoftLock => match (moves.last().unwrap(), &place.part) {
                        (Move::Pick { option }, Some(part)) => assert_eq!(option.as_str(), part),
                        (Move::Enter { scene }, None) => assert_eq!(scene.as_str(), place.id),
                        (Move::Continue, None) => {}
                        other => panic!("{name}: {other:?}"),
                    },
                    Problem::NeverEnds => assert!(moves.is_empty(), "{name}"),
                    other => panic!("{name}: {other:?} should have no way there"),
                }
                if !rest.is_empty() {
                    moves.extend(rest);
                    let end = play(&moves).now;
                    let is_stuck = matches!(
                        end,
                        Now::NoOption { .. }
                            | Now::NothingOpen
                            | Now::NoDestination { .. }
                            | Now::Undecided { .. }
                            | Now::Loop { .. }
                    );
                    assert!(is_stuck, "{name}: {end:?}");
                }
                opened += 1;
            }
        }
    }
    assert!(opened >= 10, "only {opened} alerts had a way there");
}
