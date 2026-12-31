//! Checks the sample stories, and that each planted fault does what its
//! expected results say.
//!
//! The samples are small enough to try every possible playthrough, so the
//! expected results here do not rest on the checker they will be used to test.

use continuit_core::checks::{self, AlertKind};
use continuit_core::model::*;
use continuit_core::play::{Action, Moment, SpeakerProblem, State, Stuck};
use continuit_core::store::Store;
use continuit_core::story::{FaultKind, Story, Subject, quest_status_value};
use serde::Deserialize;
use serde_json::Value;
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;

/// Far more than any sample needs. Reaching it means a sample grew too big.
const MOST_STATES: usize = 20_000;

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

// ---- Trying everything ----

/// Every state a player can reach, and what they did to get between them.
struct Playthroughs {
    states: Vec<State>,
    moments: Vec<Moment>,
    /// From, to, and the ID of the line, option or scene acted on.
    steps: Vec<(usize, usize, String)>,
}

fn block_id(block: &Block) -> &str {
    let (Block::Dialogue { id, .. }
    | Block::Choice { id, .. }
    | Block::Trigger { id, .. }
    | Block::Check { id, .. }) = block;
    id.as_str()
}

fn scene<'a>(project: &'a Project, story: &Story, scene: usize) -> &'a Scene {
    &project.scenes[story.scene_id(scene)]
}

fn play_everything(project: &Project, story: &Story) -> Playthroughs {
    let start = story.start();
    let mut seen = HashMap::from([(start.clone(), 0)]);
    let mut all = Playthroughs {
        moments: vec![story.moment(&start)],
        states: vec![start],
        steps: vec![],
    };
    let mut from = 0;
    while from < all.states.len() {
        let actions: Vec<(Action, String)> = match &all.moments[from] {
            Moment::Line { scene: s, block } => {
                let id = block_id(&scene(project, story, *s).blocks[*block]);
                vec![(Action::Continue, id.into())]
            }
            Moment::Choice {
                scene: s,
                block,
                options: offered,
            } => {
                let Block::Choice { options, .. } = &scene(project, story, *s).blocks[*block]
                else {
                    unreachable!()
                };
                let action = |&i: &usize| (Action::Pick(i), options[i].id.to_string());
                offered.iter().map(action).collect()
            }
            Moment::Roaming { scenes } => {
                let action = |&s: &usize| (Action::Enter(s), story.scene_id(s).to_string());
                scenes.iter().map(action).collect()
            }
            Moment::Ended { .. } | Moment::Stuck(_) => vec![],
        };
        for (action, id) in actions {
            let state = story.act(&all.states[from], action).unwrap();
            let to = *seen.entry(state.clone()).or_insert_with(|| {
                all.moments.push(story.moment(&state));
                all.states.push(state);
                all.states.len() - 1
            });
            all.steps.push((from, to, id));
        }
        from += 1;
        assert!(all.states.len() < MOST_STATES, "too many states");
    }
    all
}

/// Whether a condition ever holds when a block is reached. Found by swapping
/// the block for a check that leads to an ending of its own.
fn ever_true(project: &Project, id: &SceneBlock, before: &[Branch], when: &Condition) -> bool {
    let mut project = project.clone();
    let probe: continuit_core::id::SceneId = "scn_probe".parse().unwrap();
    let mut ending = Scene::new("Probe");
    ending.next = Next::Ending;
    project.scenes.insert(probe.clone(), ending);

    let mut branches: Vec<_> = before.to_vec();
    branches.push(Branch {
        id: "brn_probe".parse().unwrap(),
        when: when.clone(),
        to: Destination::Scene(probe.clone()),
    });
    let block = &mut project.scenes.get_mut(&id.0).unwrap().blocks[id.1];
    let otherwise = match block {
        Block::Check { .. } => Destination::Unset,
        _ => Destination::Continue,
    };
    // Only the first arrival matters, so it is safe that what comes after
    // this block has changed.
    let original = block.clone();
    *block = Block::Check {
        id: "blk_probe".parse().unwrap(),
        branches,
        otherwise,
    };
    if let Block::Check {
        branches,
        otherwise,
        ..
    } = original
        && let Block::Check {
            branches: probing,
            otherwise: after,
            ..
        } = block
    {
        probing.extend(branches.into_iter().skip(before.len() + 1));
        *after = otherwise;
    }
    let story = Story::new(&project);
    play_everything(&project, &story)
        .moments
        .iter()
        .any(|m| matches!(m, Moment::Ended { scene } if *story.scene_id(*scene) == probe))
}

type SceneBlock = (continuit_core::id::SceneId, usize);

// ---- What is wrong with a project ----

/// Everything wrong that can be found without the checker, in the wording used
/// by `samples/faults`. The kinds in [`UNCONFIRMED`] are not looked for.
fn findings(project: &Project) -> BTreeSet<String> {
    let story = Story::new(project);
    let mut found = BTreeSet::new();
    faults(&story, &mut found);
    orphans(project, &mut found);
    let all = play_everything(project, &story);
    soft_locks(project, &all, &mut found);
    ghosts(project, &story, &all, &mut found);
    unreachable(project, &story, &all, &mut found);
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

/// The moves that put every ending out of reach.
fn soft_locks(project: &Project, all: &Playthroughs, found: &mut BTreeSet<String>) {
    let mut can_finish: Vec<bool> = all
        .moments
        .iter()
        .map(|m| matches!(m, Moment::Ended { .. }))
        .collect();
    loop {
        let before = can_finish.iter().filter(|&&c| c).count();
        for &(from, to, _) in all.steps.iter().rev() {
            can_finish[from] |= can_finish[to];
        }
        if can_finish.iter().filter(|&&c| c).count() == before {
            break;
        }
    }
    if !can_finish[0] {
        let start = project.settings.start.as_ref().unwrap();
        found.insert(format!("softLock {start}"));
    }
    for (from, to, id) in &all.steps {
        if can_finish[*from] && !can_finish[*to] {
            found.insert(format!("softLock {id}"));
        }
    }
}

fn ghosts(project: &Project, story: &Story, all: &Playthroughs, found: &mut BTreeSet<String>) {
    for (state, moment) in all.states.iter().zip(&all.moments) {
        if let Moment::Line { scene: s, block } = moment
            && let Some(problem) = story.speaker_problem(state)
        {
            let id = block_id(&scene(project, story, *s).blocks[*block]);
            let problem = match problem {
                SpeakerProblem::Dead => "dead",
                SpeakerProblem::Missing => "missing",
                SpeakerProblem::Elsewhere => "elsewhere",
            };
            found.insert(format!("ghostSpeaker {id} {problem}"));
        }
    }
}

/// What no playthrough ever gets to. The contents of a scene are only listed
/// when the scene itself can be reached.
fn unreachable(project: &Project, story: &Story, all: &Playthroughs, found: &mut BTreeSet<String>) {
    let ever = |subject: Subject, value: i32| {
        let variable = story.variable(&subject).unwrap();
        all.states.iter().any(|s| s.value(variable) == value)
    };
    let mut lines_and_options = BTreeSet::new();
    let mut stopped_in = BTreeSet::new();
    for moment in &all.moments {
        match moment {
            Moment::Line { scene: s, block } => {
                stopped_in.insert(*s);
                lines_and_options.insert(block_id(&scene(project, story, *s).blocks[*block]));
            }
            Moment::Choice { scene: s, .. }
            | Moment::Stuck(
                Stuck::NoDestination { scene: s, .. }
                | Stuck::NoOption { scene: s, .. }
                | Stuck::Loop { scene: s },
            ) => {
                stopped_in.insert(*s);
            }
            _ => {}
        }
    }
    lines_and_options.extend(all.steps.iter().map(|(_, _, id)| id.as_str()));

    for (index, (id, scene)) in project.scenes.iter().enumerate() {
        if !stopped_in.contains(&index) && !ever(Subject::ScenePlayed(id.clone()), 1) {
            found.insert(format!("unreachable {id}"));
            continue;
        }
        for (position, block) in scene.blocks.iter().enumerate() {
            let here = (id.clone(), position);
            match block {
                Block::Dialogue { id, .. } if !lines_and_options.contains(id.as_str()) => {
                    found.insert(format!("unreachable {id}"));
                }
                Block::Choice { options, .. } => {
                    for option in options {
                        if !lines_and_options.contains(option.id.as_str()) {
                            found.insert(format!("unreachable {}", option.id));
                        }
                    }
                }
                Block::Trigger {
                    id,
                    when: Some(when),
                    ..
                } if !ever_true(project, &here, &[], when) => {
                    found.insert(format!("unreachable {id}"));
                }
                Block::Check { branches, .. } => {
                    for (i, branch) in branches.iter().enumerate() {
                        if !ever_true(project, &here, &branches[..i], &branch.when) {
                            found.insert(format!("unreachable {}", branch.id));
                        }
                    }
                }
                _ => {}
            }
        }
    }
    let completed = quest_status_value(QuestStatus::Completed);
    for quest in &project.world.quests {
        if !ever(Subject::QuestStatus(quest.id.clone()), completed) {
            found.insert(format!("unreachable {}", quest.id));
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
