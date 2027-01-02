use continuit_core::model::*;
use continuit_core::store::{Problem, Store, StoreError};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;

fn fixture() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/every-feature")
}

/// Every file under a folder, by relative path.
fn snapshot(root: &Path) -> BTreeMap<String, Vec<u8>> {
    fn visit(root: &Path, dir: &Path, files: &mut BTreeMap<String, Vec<u8>>) {
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                visit(root, &path, files);
            } else {
                let name = path.strip_prefix(root).unwrap().to_str().unwrap();
                files.insert(name.replace('\\', "/"), fs::read(&path).unwrap());
            }
        }
    }
    let mut files = BTreeMap::new();
    visit(root, root, &mut files);
    files
}

/// A working copy of the fixture that a test can change.
fn copy() -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (file, bytes) in snapshot(&fixture()) {
        let path = dir.path().join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }
    dir
}

/// Saves a change and returns the files that differ afterwards.
fn files_changed_by(change: impl FnOnce(&mut Project)) -> Vec<String> {
    let dir = copy();
    let before = snapshot(dir.path());
    let (mut store, mut project) = Store::open(dir.path()).unwrap();
    change(&mut project);
    store.save(&project).unwrap();
    let after = snapshot(dir.path());
    before
        .keys()
        .chain(after.keys())
        .filter(|file| before.get(*file) != after.get(*file))
        .cloned()
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .collect()
}

fn edit(dir: &TempDir, file: &str, from: &str, to: &str) {
    let path = dir.path().join(file);
    let text = fs::read_to_string(&path).unwrap();
    assert!(text.contains(from), "{file} does not contain {from}");
    fs::write(path, text.replacen(from, to, 1)).unwrap();
}

fn problems(dir: &TempDir) -> Vec<Problem> {
    match Store::open(dir.path()) {
        Err(StoreError::Invalid(problems)) => problems,
        Err(other) => panic!("unexpected error: {other}"),
        Ok(_) => panic!("opened without a problem"),
    }
}

#[test]
fn every_feature_is_written_exactly_as_it_was_read() {
    let (_, project) = Store::open(fixture()).unwrap();
    let dir = tempfile::tempdir().unwrap();
    Store::create(dir.path()).save(&project).unwrap();

    let (expected, actual) = (snapshot(&fixture()), snapshot(dir.path()));
    assert!(expected.keys().eq(actual.keys()));
    for (file, bytes) in &expected {
        assert_eq!(
            String::from_utf8_lossy(&actual[file]),
            String::from_utf8_lossy(bytes),
            "{file}"
        );
    }
    assert_eq!(Store::open(dir.path()).unwrap().1, project);
}

#[test]
fn moving_a_scene_on_the_map_changes_only_the_layout() {
    let changed = files_changed_by(|project| {
        let vault = "scn_vault".parse().unwrap();
        project.layout.scenes.insert(vault, Position { x: 7, y: 9 });
    });
    assert_eq!(changed, ["layout.json"]);
}

#[test]
fn notes_on_the_map_need_no_scenes() {
    let dir = tempfile::tempdir().unwrap();
    let mut project = Project::new("Test");
    project.layout.notes = vec![StickyNote {
        id: "stk_a".parse().unwrap(),
        x: -5,
        y: 9,
        width: 240,
        height: 140,
        color: Color::Teal,
        text: String::new(),
    }];
    Store::create(dir.path()).save(&project).unwrap();
    assert_eq!(Store::open(dir.path()).unwrap().1.layout, project.layout);
}

#[test]
fn renaming_things_changes_only_their_own_file() {
    let changed = files_changed_by(|project| {
        let vault = "scn_vault".parse().unwrap();
        project.scenes.get_mut(&vault).unwrap().name = "Sunken vault".into();
        project.world.npcs[0].name = "Marta".into();
    });
    assert_eq!(changed, ["scenes/scn_vault.json", "world/npcs.json"]);
}

#[test]
fn deleting_a_scene_removes_its_file_and_position() {
    let changed = files_changed_by(|project| {
        project.scenes.remove(&"scn_vault".parse().unwrap());
    });
    assert_eq!(changed, ["layout.json", "scenes/scn_vault.json"]);
}

#[test]
fn what_readers_said_has_a_file_of_its_own() {
    let done = files_changed_by(|p| p.reader_notes[1].done = true);
    assert_eq!(done, ["reader-notes.json"]);
    let gone = files_changed_by(|p| p.reader_notes.clear());
    assert_eq!(gone, ["reader-notes.json"]);
}

#[test]
fn a_translation_has_a_file_of_its_own() {
    let german = files_changed_by(|p| {
        let none = Translation::default();
        p.translations.insert("de".parse().unwrap(), none);
    });
    assert_eq!(german, ["translations/de.json"]);
    let gone = files_changed_by(|p| p.translations.clear());
    assert_eq!(gone, ["translations/fr.json"]);

    let dir = copy();
    let from = dir.path().join("translations/fr.json");
    fs::rename(from, dir.path().join("translations/french.json")).unwrap();
    let found = problems(&dir);
    assert_eq!(found[0].file, "translations/french.json");
    assert!(found[0].message.contains("such as fr"), "{found:?}");
}

#[test]
fn a_new_project_can_be_saved_and_reopened() {
    let dir = tempfile::tempdir().unwrap();
    let mut project = Project::new("Untitled");
    let mut store = Store::create(dir.path().join("story"));
    store.save(&project).unwrap();
    let id = continuit_core::id::SceneId::random();
    project.settings.start = Some(id.clone());
    project.scenes.insert(id, Scene::new("Opening"));
    store.save(&project).unwrap();
    assert_eq!(Store::open(dir.path().join("story")).unwrap().1, project);
}

#[test]
fn creating_never_overwrites_an_existing_project() {
    let dir = copy();
    let before = snapshot(dir.path());
    let result = Store::create(dir.path()).save(&Project::new("Other"));
    assert!(
        matches!(result, Err(StoreError::ChangedOnDisk(files)) if files.contains(&"continuit.json".into()))
    );
    assert_eq!(snapshot(dir.path()), before);
}

#[test]
fn windows_line_endings_and_hand_formatting_are_left_alone() {
    let dir = copy();
    let path = dir.path().join("scenes/scn_vault.json");
    let text = fs::read_to_string(&path).unwrap();
    let edited = format!("\u{feff}{}\r\n\r\n", text.replace('\n', "\r\n"));
    fs::write(&path, &edited).unwrap();

    let (mut store, project) = Store::open(dir.path()).unwrap();
    store.save(&project).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), edited);
}

#[test]
fn a_conflicting_outside_edit_stops_the_whole_save() {
    let dir = copy();
    let (mut store, mut project) = Store::open(dir.path()).unwrap();
    edit(&dir, "scenes/scn_vault.json", "The vault", "Their name");
    let before = snapshot(dir.path());

    let vault = "scn_vault".parse().unwrap();
    project.scenes.get_mut(&vault).unwrap().name = "My name".into();
    project.settings.name = "Renamed".into();
    let result = store.save(&project);
    assert!(
        matches!(result, Err(StoreError::ChangedOnDisk(files)) if files == ["scenes/scn_vault.json"])
    );
    assert_eq!(snapshot(dir.path()), before);
}

#[test]
fn overwriting_settles_a_conflict() {
    let dir = copy();
    let (mut store, mut project) = Store::open(dir.path()).unwrap();
    edit(&dir, "scenes/scn_vault.json", "The vault", "Their name");
    let vault = "scn_vault".parse().unwrap();
    project.scenes.get_mut(&vault).unwrap().name = "My name".into();
    store.overwrite(&project).unwrap();
    assert_eq!(Store::open(dir.path()).unwrap().1, project);
    project.settings.name = "Renamed".into();
    store.save(&project).unwrap();
}

#[test]
fn a_conflict_lists_all_that_overwriting_replaces() {
    let dir = copy();
    let (mut store, mut project) = Store::open(dir.path()).unwrap();
    edit(&dir, "scenes/scn_vault.json", "The vault", "Their name");
    edit(&dir, "world/npcs.json", "Mara", "Marta");
    fs::remove_file(dir.path().join("world/items.json")).unwrap();
    fs::write(
        dir.path().join("scenes/scn_new.json"),
        "{\"name\": \"New\"}",
    )
    .unwrap();
    // Not a part of any project.
    fs::write(dir.path().join("scenes/notes.txt"), "mine").unwrap();

    let vault = "scn_vault".parse().unwrap();
    project.scenes.get_mut(&vault).unwrap().name = "My name".into();
    let all = [
        "scenes/scn_new.json",
        "scenes/scn_vault.json",
        "world/items.json",
        "world/npcs.json",
    ];
    assert!(matches!(store.save(&project), Err(StoreError::ChangedOnDisk(files)) if files == all));
    assert_eq!(store.changed_outside(&project).unwrap(), all);

    store.overwrite(&project).unwrap();
    assert_eq!(Store::open(dir.path()).unwrap().1, project);
    assert!(dir.path().join("scenes/notes.txt").exists());
    assert!(store.changed_outside(&project).unwrap().is_empty());
}

#[test]
fn overwriting_leaves_files_that_nobody_changed() {
    let dir = copy();
    let path = dir.path().join("scenes/scn_vault.json");
    let by_hand = fs::read_to_string(&path).unwrap().replace('\n', "\r\n");
    fs::write(&path, &by_hand).unwrap();
    let (mut store, mut project) = Store::open(dir.path()).unwrap();
    project.settings.name = "Renamed".into();
    store.overwrite(&project).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), by_hand);
}

#[test]
fn what_was_written_can_be_taken_back() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("New");
    let (_, project) = Store::open(fixture()).unwrap();
    let mut store = Store::create(&root);
    store.save(&project).unwrap();
    fs::write(root.join("world/mine.txt"), "mine").unwrap();
    store.discard();
    let left = snapshot(&root);
    assert_eq!(left.keys().collect::<Vec<_>>(), ["world/mine.txt"]);
    assert!(!root.join("scenes").exists());
}

#[test]
fn outside_changes_to_other_files_survive_a_save() {
    let dir = copy();
    let (mut store, mut project) = Store::open(dir.path()).unwrap();
    edit(&dir, "world/npcs.json", "Mara", "Marta");
    fs::write(
        dir.path().join("scenes/scn_new.json"),
        "{\"name\": \"New\"}",
    )
    .unwrap();

    project.settings.name = "Renamed".into();
    store.save(&project).unwrap();
    let (_, reopened) = Store::open(dir.path()).unwrap();
    assert_eq!(reopened.settings.name, "Renamed");
    assert_eq!(reopened.world.npcs[0].name, "Marta");
    assert!(reopened.scenes.contains_key(&"scn_new".parse().unwrap()));
}

#[test]
fn all_broken_files_are_reported_together() {
    let dir = copy();
    edit(
        &dir,
        "scenes/scn_harbour.json",
        "\"emotion\"",
        "\"emotoin\"",
    );
    edit(
        &dir,
        "scenes/scn_vault.json",
        "\"compare\": \"<\"",
        "\"compare\": \"=<\"",
    );
    edit(&dir, "world/items.json", "itm_rope", "npc_rope");
    edit(&dir, "world/flags.json", "[", "<<<<<<< HEAD\n[");
    fs::write(dir.path().join("scenes/Copy of vault.json"), "{}").unwrap();

    let found = problems(&dir);
    let files: Vec<_> = found.iter().map(|p| p.file.as_str()).collect();
    assert_eq!(
        files,
        [
            "world/items.json",
            "world/flags.json",
            "scenes/Copy of vault.json",
            "scenes/scn_harbour.json",
            "scenes/scn_vault.json",
        ]
    );
    assert!(found[0].message.contains("itm_"), "{}", found[0].message);
    assert!(found[1].message.contains("merge conflicts"));
    assert!(found[3].message.contains("emotoin"), "{}", found[3].message);
    assert!(found[4].message.contains("line"), "{}", found[4].message);
}

#[test]
fn unknown_fields_are_rejected_at_every_level() {
    for (file, field) in [
        ("continuit.json", "\"name\""),
        ("layout.json", "\"x\""),
        ("world/quests.json", "\"availability\""),
        ("scenes/scn_vault.json", "\"presence\""),
        // In an effect, a condition and an option.
        ("scenes/scn_harbour.json", "\"by\""),
        ("scenes/scn_harbour.json", "\"is\""),
        ("scenes/scn_harbour.json", "\"to\": \"continue\""),
    ] {
        let dir = copy();
        edit(&dir, file, field, &format!("\"mystery\": 1, {field}"));
        let found = problems(&dir);
        assert!(found[0].message.contains("mystery"), "{file} {field}");
    }
}

#[test]
fn a_scene_file_copied_by_hand_is_caught() {
    let dir = copy();
    let scenes = dir.path().join("scenes");
    fs::copy(
        scenes.join("scn_vault.json"),
        scenes.join("scn_vault2.json"),
    )
    .unwrap();
    let found = problems(&dir);
    assert!(found.iter().all(|p| p.file == "scenes/scn_vault2.json"));
    assert!(found[0].message.contains("blk_6"));
}

#[test]
fn a_project_that_would_not_reopen_is_never_written() {
    let dir = copy();
    let before = snapshot(dir.path());
    let (mut store, mut project) = Store::open(dir.path()).unwrap();
    project.world.npcs.push(project.world.npcs[0].clone());
    assert!(matches!(store.save(&project), Err(StoreError::Invalid(_))));

    project.world.npcs.pop();
    let mut deep = Condition::All { of: vec![] };
    for _ in 0..200 {
        deep = Condition::Not { of: Box::new(deep) };
    }
    project.world.quests[0].availability.when = Some(deep);
    assert!(matches!(store.save(&project), Err(StoreError::Invalid(_))));
    assert_eq!(snapshot(dir.path()), before);
}

#[test]
fn an_older_project_becomes_a_new_one_when_it_is_saved() {
    let dir = copy();
    edit(&dir, "continuit.json", "\"format\": 7", "\"format\": 1");
    let before = snapshot(dir.path());
    let (mut store, project) = Store::open(dir.path()).unwrap();
    assert_eq!(snapshot(dir.path()), before, "opening must change nothing");
    store.save(&project).unwrap();
    assert_eq!(snapshot(dir.path()), snapshot(&fixture()));
}

#[test]
fn newer_and_missing_projects_are_told_apart() {
    let dir = copy();
    edit(
        &dir,
        "continuit.json",
        "\"format\": 7",
        "\"format\": 8, \"future\": true",
    );
    assert!(matches!(
        Store::open(dir.path()),
        Err(StoreError::NewerFormat { found: 8 })
    ));
    let empty = tempfile::tempdir().unwrap();
    assert!(matches!(
        Store::open(empty.path()),
        Err(StoreError::NotAProject(_))
    ));
}
