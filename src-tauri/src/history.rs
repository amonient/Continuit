//! Earlier versions of a project, kept in its own folder. Every change is
//! saved within a second, so without these a mistake could not be taken back
//! after closing.

use crate::projects::{Failure, OpenProject};
use continuit_core::model::{Block, FORMAT_VERSION, Project};
use continuit_core::text;
use flate2::Compression;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::io::{self, BufRead, BufReader, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

const FOLDER: &str = "history";
const ENDING: &str = ".json.gz";

const MINUTE: u64 = 60;
const DAY: u64 = 24 * 60 * MINUTE;

/// What Continuit calls versions by itself. The interface gives the second.
const OUTSIDE: &str = "Changed outside Continuit";
const AUTOMATIC: [&str; 2] = [OUTSIDE, "Before going back"];

/// What a version has in its first line, so that listing them reads no more.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct About {
    format: u32,
    /// What the author called it. Without a name it goes when it gets old.
    #[serde(default)]
    label: String,
    scenes: usize,
    words: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Version {
    /// When it was kept, in seconds since 1970. It is also the file's name.
    id: u64,
    #[serde(flatten)]
    about: About,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_secs())
}

fn file(root: &Path, id: u64) -> PathBuf {
    root.join(FOLDER).join(format!("{id}{ENDING}"))
}

/// The IDs of all versions, oldest first.
fn ids(root: &Path) -> io::Result<Vec<u64>> {
    let entries = match fs::read_dir(root.join(FOLDER)) {
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        entries => entries?,
    };
    let mut ids = Vec::new();
    for entry in entries {
        let name = entry?.file_name();
        // Anything else in the folder is not ours.
        ids.extend(
            name.to_str()
                .and_then(|name| name.strip_suffix(ENDING))
                .and_then(|id| id.parse::<u64>().ok())
                .filter(|id| name.to_str() == Some(&format!("{id}{ENDING}"))),
        );
    }
    ids.sort_unstable();
    Ok(ids)
}

fn reader(root: &Path, id: u64) -> io::Result<(About, impl BufRead)> {
    let mut reader = BufReader::new(GzDecoder::new(fs::File::open(file(root, id))?));
    let mut line = String::new();
    reader.read_line(&mut line)?;
    Ok((serde_json::from_str(&line)?, reader))
}

fn read(root: &Path, id: u64) -> io::Result<Project> {
    let (_, reader) = reader(root, id)?;
    let mut project: Project = serde_json::from_reader(reader)?;
    // Older formats only lack things.
    project.settings.format = FORMAT_VERSION;
    Ok(project)
}

fn words(project: &Project) -> usize {
    let count = text::words;
    project
        .scenes
        .values()
        .flat_map(|scene| &scene.blocks)
        .map(|block| match block {
            Block::Dialogue { text, .. } => count(text),
            Block::Choice {
                prompt, options, ..
            } => count(prompt) + options.iter().map(|o| count(&o.text)).sum::<usize>(),
            _ => 0,
        })
        .sum()
}

/// Where the versions are. Makes it when there are none yet.
fn folder(root: &Path) -> io::Result<PathBuf> {
    let folder = root.join(FOLDER);
    fs::create_dir_all(&folder)?;
    // Git has a history of its own, and these files would only swell it.
    let ignore = folder.join(".gitignore");
    if !ignore.exists() {
        fs::write(ignore, "*\n")?;
    }
    Ok(folder)
}

/// Keeps a project as it is, and lets go of old versions that are too many.
fn keep(root: &Path, project: &Project, label: &str, now: u64) -> io::Result<u64> {
    let folder = folder(root)?;
    let mut id = now;
    while file(root, id).exists() {
        id += 1;
    }
    let about = About {
        format: FORMAT_VERSION,
        label: label.into(),
        scenes: project.scenes.len(),
        words: words(project),
    };
    let mut packed = GzEncoder::new(Vec::new(), Compression::default());
    serde_json::to_writer(&mut packed, &about)?;
    packed.write_all(b"\n")?;
    serde_json::to_writer(&mut packed, project)?;
    // Under another name first, so that there is never half a version.
    let draft = folder.join(format!("{id}.tmp"));
    fs::write(&draft, packed.finish()?)?;
    fs::rename(draft, file(root, id))?;
    thin_out(root, now)?;
    Ok(id)
}

/// Keeps every version of the last day, then the last one of each day, and
/// after a month the last one of each week. Those that the author named stay,
/// and those that Continuit named stay for a month.
fn thin_out(root: &Path, now: u64) -> io::Result<()> {
    let mut seen = HashSet::new();
    for id in ids(root)?.into_iter().rev() {
        let span = match now.saturating_sub(id) {
            age if age < DAY => continue,
            age if age < 30 * DAY => DAY,
            _ => 7 * DAY,
        };
        if seen.insert((span, id / span)) {
            continue;
        }
        // One that cannot be read may still have a name, so it stays.
        let is_spare = |label: &str| label.is_empty() || (span > DAY && AUTOMATIC.contains(&label));
        if reader(root, id).is_ok_and(|(about, _)| is_spare(&about.label)) {
            fs::remove_file(file(root, id))?;
        }
    }
    Ok(())
}

/// Keeps a project as it was before a change, unless that was done a moment
/// ago. Saving matters more, so it goes on when this fails.
pub fn before_change(root: &Path, project: &Project) {
    let now = now();
    let is_due = ids(root).is_ok_and(|ids| {
        ids.last()
            .is_none_or(|last| now.abs_diff(*last) >= 10 * MINUTE)
    });
    if is_due && let Err(error) = keep(root, project, "", now) {
        eprintln!("Could not keep a version: {error}");
    }
}

/// Keeps what someone else made of the project, before it is replaced.
pub fn before_overwriting(root: &Path, project: &Project) -> io::Result<()> {
    keep(root, project, OUTSIDE, now()).map(|_| ())
}

/// Copies files that cannot be read as a project, before they are replaced.
/// They are not in the list of versions, but the author can find them.
pub fn keep_files(root: &Path, files: &[String]) -> io::Result<()> {
    let folder = folder(root)?;
    let mut id = now();
    let mut copies = folder.join(format!("replaced-{id}"));
    while copies.exists() {
        id += 1;
        copies = folder.join(format!("replaced-{id}"));
    }
    for file in files {
        let from = root.join(file);
        // One that was deleted is listed as well.
        if from.is_file() {
            let to = copies.join(file);
            fs::create_dir_all(to.parent().unwrap_or(&copies))?;
            fs::copy(from, to)?;
        }
    }
    Ok(())
}

fn cannot(what: &str) -> impl Fn(io::Error) -> Failure + '_ {
    move |error| Failure::new(format!("Could not {what}: {error}"))
}

/// Lists the versions, newest first.
#[tauri::command(async)]
pub fn versions(open: State<OpenProject>, path: PathBuf) -> Result<Vec<Version>, Failure> {
    open.check(&path)?;
    list(&path).map_err(cannot("list the earlier versions"))
}

fn list(root: &Path) -> io::Result<Vec<Version>> {
    let all = ids(root)?.into_iter().rev();
    Ok(all
        .filter_map(|id| {
            let (about, _) = reader(root, id).ok()?;
            (about.format <= FORMAT_VERSION).then_some(Version { id, about })
        })
        .collect())
}

/// Keeps the project as it was last saved, under a name.
#[tauri::command(async)]
pub fn keep_version(open: State<OpenProject>, path: PathBuf, label: &str) -> Result<u64, Failure> {
    open.with(&path, |project| keep(&path, project, label.trim(), now()))?
        .map_err(cannot("keep this version"))
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Comparison {
    /// The project as it was.
    project: Project,
    gone: Vec<String>,
    changed: Vec<String>,
    added: Vec<String>,
    /// What else is not the same, by its name in the format.
    others: Vec<&'static str>,
}

/// Reads a version, and says what is not the same in the project as it was
/// last saved. Here a field that is left out is the same as its default.
#[tauri::command(async)]
pub fn read_version(
    open: State<OpenProject>,
    path: PathBuf,
    id: u64,
) -> Result<Comparison, Failure> {
    let then = read(&path, id).map_err(cannot("read this version"))?;
    open.with(&path, |now| compare(then, now))
}

fn compare(then: Project, now: &Project) -> Comparison {
    let names = |scenes: Vec<&continuit_core::id::SceneId>| {
        scenes.into_iter().map(|id| id.to_string()).collect()
    };
    let (kept, gone): (Vec<_>, Vec<_>) = then
        .scenes
        .keys()
        .partition(|id| now.scenes.contains_key(*id));
    let changed = kept
        .into_iter()
        .filter(|id| then.scenes[*id] != now.scenes[*id])
        .collect();
    let added = now
        .scenes
        .keys()
        .filter(|id| !then.scenes.contains_key(*id))
        .collect();
    let (gone, changed, added) = (names(gone), names(changed), names(added));
    let (a, b) = (&then.world, &now.world);
    let others = [
        ("settings", then.settings != now.settings),
        ("chapters", a.chapters != b.chapters),
        ("quests", a.quests != b.quests),
        ("npcs", a.npcs != b.npcs),
        ("items", a.items != b.items),
        ("factions", a.factions != b.factions),
        ("stats", a.stats != b.stats),
        ("areas", a.areas != b.areas),
        ("flags", a.flags != b.flags),
        ("rules", a.rules != b.rules),
        ("wordings", a.wordings != b.wordings),
        ("answers", a.answers != b.answers),
        ("tags", a.tags != b.tags),
        ("stickyNotes", then.layout.notes != now.layout.notes),
        ("translations", then.translations != now.translations),
    ];
    let others = others.into_iter().filter(|(_, differs)| *differs);
    Comparison {
        gone,
        changed,
        added,
        others: others.map(|(name, _)| name).collect(),
        project: then,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use continuit_core::store::Store;

    const NOW: u64 = 1_800_000_000;

    fn sample() -> Project {
        let samples = Path::new(env!("CARGO_MANIFEST_DIR")).join("../samples/hub");
        Store::open(samples).unwrap().1
    }

    #[test]
    fn a_version_comes_back_as_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let project = sample();
        assert_eq!(list(dir.path()).unwrap(), []);
        let id = keep(dir.path(), &project, "First draft", NOW).unwrap();
        // Two in one second do not replace each other.
        assert_eq!(keep(dir.path(), &project, "", NOW).unwrap(), id + 1);
        assert_eq!(read(dir.path(), id).unwrap(), project);

        // What else is in the folder is left alone, and harms nothing.
        let folder = dir.path().join(FOLDER);
        fs::write(folder.join("mine.txt"), "").unwrap();
        fs::write(folder.join("12.json.gz"), "not packed").unwrap();
        fs::write(folder.join("+13.json.gz"), "").unwrap();
        let listed = list(dir.path()).unwrap();
        let labels: Vec<_> = listed.iter().map(|v| v.about.label.as_str()).collect();
        assert_eq!(labels, ["", "First draft"]);
        assert_eq!(listed[0].about.scenes, project.scenes.len());
        assert!(listed[0].about.words > 50);
        assert!(read(dir.path(), 12).is_err());
        // A project with versions in it still opens, and saving leaves them.
        let (mut store, mut opened) = {
            let mut store = Store::create(dir.path());
            store.save(&project).unwrap();
            Store::open(dir.path()).unwrap()
        };
        opened.settings.name = "Other".into();
        store.save(&opened).unwrap();
        assert_eq!(list(dir.path()).unwrap(), listed);
    }

    #[test]
    fn old_versions_get_fewer_but_named_ones_stay() {
        let dir = tempfile::tempdir().unwrap();
        let project = Project::new("Small");
        let hour = 60 * MINUTE;
        // A hundred days, with a version every six hours.
        for step in 0..400 {
            let label = if step == 3 { "Keep me" } else { "" };
            keep(dir.path(), &project, label, NOW + step * 6 * hour).unwrap();
        }
        let now = NOW + 399 * 6 * hour;
        let left = list(dir.path()).unwrap();
        let aged = |from: u64, to: u64| {
            left.iter()
                .filter(|v| (from * DAY..to * DAY).contains(&(now - v.id)))
                .count()
        };
        assert_eq!(aged(0, 1), 4);
        assert!((28..=30).contains(&aged(1, 30)), "{}", aged(1, 30));
        assert!((10..=13).contains(&aged(30, 101)), "{}", aged(30, 101));
        assert_eq!(left.last().unwrap().about.label, "Keep me");
        assert_eq!(left[0].id, now);
    }

    #[test]
    fn what_continuit_named_itself_gets_fewer_after_a_month() {
        let dir = tempfile::tempdir().unwrap();
        let project = Project::new("Small");
        let start = NOW / (7 * DAY) * (7 * DAY);
        let labels = [OUTSIDE, "Before going back", "Mine", ""];
        for (step, label) in (0..).zip(labels) {
            keep(dir.path(), &project, label, start + step * MINUTE).unwrap();
        }
        let left = || {
            let listed = list(dir.path()).unwrap().into_iter();
            listed.map(|v| v.about.label).collect::<Vec<_>>()
        };
        thin_out(dir.path(), start + 29 * DAY).unwrap();
        assert_eq!(left(), ["", "Mine", "Before going back", OUTSIDE]);
        thin_out(dir.path(), start + 31 * DAY).unwrap();
        assert_eq!(left(), ["", "Mine"]);
    }

    #[test]
    fn a_change_keeps_what_was_there_every_ten_minutes() {
        let dir = tempfile::tempdir().unwrap();
        let mut project = Project::new("Before");
        before_change(dir.path(), &project);
        project.settings.name = "After".into();
        before_change(dir.path(), &project);
        let all = ids(dir.path()).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(read(dir.path(), all[0]).unwrap().settings.name, "Before");

        let earlier = all[0] - 11 * MINUTE;
        fs::rename(file(dir.path(), all[0]), file(dir.path(), earlier)).unwrap();
        before_change(dir.path(), &project);
        assert_eq!(ids(dir.path()).unwrap().len(), 2);
    }

    #[test]
    fn says_what_is_not_the_same() {
        let then = sample();
        let same = compare(then.clone(), &then);
        assert!(same.gone.is_empty() && same.changed.is_empty() && same.added.is_empty());
        assert!(same.others.is_empty());

        let mut now = then.clone();
        let ids: Vec<_> = then.scenes.keys().cloned().collect();
        let moved = now.scenes.remove(&ids[0]).unwrap();
        now.scenes.get_mut(&ids[1]).unwrap().name = "Other".into();
        now.scenes.insert("scn_new".parse().unwrap(), moved);
        now.world.npcs.pop();
        now.layout.scenes.clear();
        let found = compare(then, &now);
        assert_eq!(found.gone, [ids[0].to_string()]);
        assert_eq!(found.changed, [ids[1].to_string()]);
        assert_eq!(found.added, ["scn_new"]);
        assert_eq!(found.others, ["npcs"]);

        let then = sample();
        let mut now = then.clone();
        now.layout.notes = serde_json::from_str(
            r#"[{"id":"stk_a","x":0,"y":0,"width":9,"height":9,"color":"pink"}]"#,
        )
        .unwrap();
        assert_eq!(compare(then, &now).others, ["stickyNotes"]);
    }
}
