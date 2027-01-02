//! Reading and writing a project folder.
//!
//! Saving touches only files whose content changed, and stops before writing
//! anything if a file it would change has been edited by someone else since it
//! was read.

use crate::id::{Language, SceneId};
use crate::model::*;
use serde::Serialize;
use serde::de::DeserializeOwned;
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::fmt;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::str::FromStr;

const SETTINGS_FILE: &str = "continuit.json";
const LAYOUT_FILE: &str = "layout.json";
const NOTES_FILE: &str = "reader-notes.json";
const SCENES_DIR: &str = "scenes";
const TRANSLATIONS_DIR: &str = "translations";
const WORLD_DIR: &str = "world";

/// Something wrong with one file, worded for the author.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Problem {
    /// Path inside the project folder, always with forward slashes.
    pub file: String,
    pub message: String,
}

#[derive(Debug)]
pub enum StoreError {
    /// The folder has no `continuit.json`.
    NotAProject(PathBuf),
    /// Made by a later Continuit that this one cannot read safely.
    NewerFormat {
        found: u32,
    },
    /// Every problem found. Nothing was loaded, or nothing was written.
    Invalid(Vec<Problem>),
    /// These files changed on disk since they were read. Nothing was written.
    ChangedOnDisk(Vec<String>),
    Io {
        file: String,
        source: io::Error,
    },
}

impl fmt::Display for StoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotAProject(path) => {
                write!(f, "{} has no {SETTINGS_FILE}", path.display())
            }
            Self::NewerFormat { found } => write!(
                f,
                "this project uses format {found}, but this version of Continuit only reads up to {FORMAT_VERSION}; update Continuit to open it"
            ),
            Self::Invalid(problems) => {
                let lines: Vec<_> = problems
                    .iter()
                    .map(|p| format!("{}: {}", p.file, p.message))
                    .collect();
                f.write_str(&lines.join("\n"))
            }
            Self::ChangedOnDisk(files) => {
                write!(f, "changed outside Continuit: {}", files.join(", "))
            }
            Self::Io { file, source } => write!(f, "{file}: {source}"),
        }
    }
}

impl std::error::Error for StoreError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Io { source, .. } => Some(source),
            _ => None,
        }
    }
}

/// What is known about a file on disk.
struct Known {
    /// Its bytes when last read or written.
    bytes: Vec<u8>,
    /// How Continuit would write the same content. Differs from `bytes` when
    /// the file was formatted by hand or by Git's line-ending conversion.
    rendered: String,
}

/// A project folder, and what was in it when last read or saved.
pub struct Store {
    root: PathBuf,
    known: BTreeMap<String, Known>,
}

impl Store {
    /// Starts a project in a folder that does not hold one yet. Nothing is
    /// written until the first save.
    pub fn create(root: impl Into<PathBuf>) -> Self {
        Self {
            root: root.into(),
            known: BTreeMap::new(),
        }
    }

    pub fn open(root: impl Into<PathBuf>) -> Result<(Self, Project), StoreError> {
        let mut reader = Reader {
            root: root.into(),
            known: BTreeMap::new(),
            problems: Vec::new(),
        };
        let Some(bytes) = read(&reader.root, SETTINGS_FILE)? else {
            return Err(StoreError::NotAProject(reader.root));
        };
        check_format(&bytes)?;

        let settings = reader.parse(SETTINGS_FILE, bytes);
        let world = World {
            chapters: reader.optional("world/chapters.json")?,
            quests: reader.optional("world/quests.json")?,
            npcs: reader.optional("world/npcs.json")?,
            items: reader.optional("world/items.json")?,
            factions: reader.optional("world/factions.json")?,
            stats: reader.optional("world/stats.json")?,
            areas: reader.optional("world/areas.json")?,
            flags: reader.optional("world/flags.json")?,
            rules: reader.optional("world/rules.json")?,
            wordings: reader.optional("world/wordings.json")?,
            answers: reader.optional("world/answers.json")?,
            tags: reader.optional("world/tags.json")?,
        };
        let layout = reader.optional(LAYOUT_FILE)?;
        let scenes = reader.folder::<SceneId, Scene>(SCENES_DIR, "scene's ID")?;
        let translations =
            reader.folder::<Language, Translation>(TRANSLATIONS_DIR, "language's code")?;

        let reader_notes = reader.optional(NOTES_FILE)?;

        let settings: Option<Settings> = settings;
        let Some(mut settings) = settings.filter(|_| reader.problems.is_empty()) else {
            return Err(StoreError::Invalid(reader.problems));
        };
        // Older formats only lack things, so the next save is a new one.
        settings.format = FORMAT_VERSION;
        let project = Project {
            settings,
            world,
            scenes,
            layout,
            translations,
            reader_notes,
        };
        reject_repeated_ids(&project)?;
        Ok((
            Self {
                root: reader.root,
                known: reader.known,
            },
            project,
        ))
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn save(&mut self, project: &Project) -> Result<(), StoreError> {
        self.write_changes(project, false)
    }

    /// Makes the folder hold this project and nothing else of one, whatever
    /// was edited outside Continuit.
    pub fn overwrite(&mut self, project: &Project) -> Result<(), StoreError> {
        self.write_changes(project, true)
    }

    /// The files that [`Self::overwrite`] would replace or remove although
    /// someone else changed or added them since they were read.
    pub fn changed_outside(&self, project: &Project) -> Result<Vec<String>, StoreError> {
        self.outside(&render_project(project)?)
    }

    fn outside(&self, files: &BTreeMap<String, String>) -> Result<Vec<String>, StoreError> {
        let mut all: BTreeSet<String> = self.known.keys().chain(files.keys()).cloned().collect();
        // Some systems do not tell names apart by their capitals.
        let ours: HashSet<String> = all.iter().map(|file| file.to_lowercase()).collect();
        let added = files_in(&self.root)?;
        all.extend((added.into_iter()).filter(|file| !ours.contains(&file.to_lowercase())));
        let mut changed = Vec::new();
        for file in all {
            if self.is_changed_outside(&file, files)? {
                changed.push(file);
            }
        }
        Ok(changed)
    }

    fn is_changed_outside(
        &self,
        file: &str,
        files: &BTreeMap<String, String>,
    ) -> Result<bool, StoreError> {
        let on_disk = read(&self.root, file)?;
        let expected = self.known.get(file).map(|k| k.bytes.as_slice());
        let wanted = files.get(file).map(String::as_bytes);
        // Someone else having already made the same change is no conflict.
        Ok(on_disk.as_deref() != expected && on_disk.as_deref() != wanted)
    }

    /// Takes back what was written for a project that could not be finished.
    /// Anything else in the folder stays, and so does the folder then.
    pub fn discard(self) {
        for file in self.known.keys() {
            let _ = fs::remove_file(self.root.join(file));
        }
        // Only goes for what is empty.
        for dir in [SCENES_DIR, TRANSLATIONS_DIR, WORLD_DIR] {
            let _ = fs::remove_dir(self.root.join(dir));
        }
        let _ = fs::remove_dir(&self.root);
    }

    fn write_changes(&mut self, project: &Project, overwrite: bool) -> Result<(), StoreError> {
        reject_repeated_ids(project)?;
        let files = render_project(project)?;

        let is_new = |(file, text): &(&String, &String)| {
            (self.known.get(*file)).is_none_or(|known| known.rendered != **text)
        };
        let is_gone = |file: &&String| !files.contains_key(*file);
        let mut touched: BTreeSet<String> = (files.iter().filter(is_new).map(|(file, _)| file))
            .chain(self.known.keys().filter(is_gone))
            .cloned()
            .collect();

        if overwrite {
            touched.extend(self.outside(&files)?);
        } else {
            for file in &touched {
                if self.is_changed_outside(file, &files)? {
                    // The author decides about all of them at once.
                    return Err(StoreError::ChangedOnDisk(self.outside(&files)?));
                }
            }
        }
        let (changed, removed): (Vec<_>, Vec<_>) =
            (touched.into_iter()).partition(|file| files.contains_key(file));

        // Each file is recorded as soon as it is done, so a save that fails
        // part-way can simply be tried again.
        for file in changed {
            let text = &files[&file];
            write(&self.root.join(&file), text.as_bytes()).map_err(|e| io_error(&file, e))?;
            self.known.insert(
                file,
                Known {
                    bytes: text.clone().into_bytes(),
                    rendered: text.clone(),
                },
            );
        }
        for file in removed {
            match fs::remove_file(self.root.join(&file)) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(io_error(&file, e)),
                _ => {}
            }
            self.known.remove(&file);
        }
        Ok(())
    }
}

/// Every file in the folder that belongs to a project, also those that cannot
/// be read as part of one.
fn files_in(root: &Path) -> Result<Vec<String>, StoreError> {
    let mut files = Vec::new();
    for dir in [SCENES_DIR, TRANSLATIONS_DIR] {
        let names = names_in(root, dir)?.into_iter();
        files.extend((names.filter(|name| name.ends_with(".json"))).map(|n| format!("{dir}/{n}")));
    }
    macro_rules! world_files {
        ($($field:ident),*) => {
            files.extend([$(format!("{WORLD_DIR}/{}.json", stringify!($field))),*])
        };
    }
    world_files!(
        chapters, quests, npcs, items, factions, stats, areas, flags, rules, wordings, answers,
        tags
    );
    files.extend([SETTINGS_FILE, LAYOUT_FILE, NOTES_FILE].map(String::from));
    Ok(files)
}

/// The names of what is in a folder, in order. None when there is no folder.
fn names_in(root: &Path, dir: &str) -> Result<Vec<String>, StoreError> {
    let entries = match fs::read_dir(root.join(dir)) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(io_error(dir, e)),
    };
    let mut names = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| io_error(dir, e))?;
        names.push(entry.file_name().to_string_lossy().into_owned());
    }
    names.sort();
    Ok(names)
}

struct Reader {
    root: PathBuf,
    known: BTreeMap<String, Known>,
    problems: Vec<Problem>,
}

impl Reader {
    /// Parses a file, noting a problem instead of stopping so that the author
    /// sees everything that needs fixing at once.
    fn parse<T: Serialize + DeserializeOwned>(&mut self, file: &str, bytes: Vec<u8>) -> Option<T> {
        let parsed = parse_json::<T>(&bytes).and_then(|value| Ok((render(&value)?, value)));
        match parsed {
            Ok((rendered, value)) => {
                self.known.insert(file.into(), Known { bytes, rendered });
                Some(value)
            }
            Err(error) => {
                self.problems.push(Problem {
                    file: file.into(),
                    message: describe_json_error(&bytes, &error),
                });
                None
            }
        }
    }

    fn optional<T>(&mut self, file: &str) -> Result<T, StoreError>
    where
        T: Serialize + DeserializeOwned + Default,
    {
        let bytes = read(&self.root, file)?;
        Ok(bytes
            .and_then(|bytes| self.parse(file, bytes))
            .unwrap_or_default())
    }

    /// Reads a folder with a file for each thing. `named` says what the files
    /// are called after.
    fn folder<K, T>(&mut self, dir: &str, named: &str) -> Result<BTreeMap<K, T>, StoreError>
    where
        K: FromStr<Err: fmt::Display> + Ord,
        T: Serialize + DeserializeOwned,
    {
        let mut found = BTreeMap::new();
        for name in names_in(&self.root, dir)? {
            let Some(stem) = name.strip_suffix(".json") else {
                continue;
            };
            let file = format!("{dir}/{name}");
            let key = match stem.parse::<K>() {
                Ok(key) => key,
                Err(error) => {
                    let message = format!("the file name is the {named}, but {error}");
                    self.problems.push(Problem { file, message });
                    continue;
                }
            };
            if let Some(bytes) = read(&self.root, &file)?
                && let Some(value) = self.parse(&file, bytes)
            {
                found.insert(key, value);
            }
        }
        Ok(found)
    }
}

/// Checks the version before anything else, because a newer file would
/// otherwise be reported as a confusing list of unknown fields.
fn check_format(bytes: &[u8]) -> Result<(), StoreError> {
    #[derive(serde::Deserialize)]
    struct Version {
        format: u32,
    }
    match parse_json::<Version>(bytes) {
        Ok(Version { format }) if format > FORMAT_VERSION => {
            Err(StoreError::NewerFormat { found: format })
        }
        Ok(Version { format: 0 }) => Err(StoreError::Invalid(vec![Problem {
            file: SETTINGS_FILE.into(),
            message: "format 0 does not exist; the first format is 1".into(),
        }])),
        // Anything else wrong is reported by the full parse.
        _ => Ok(()),
    }
}

fn render_project(project: &Project) -> Result<BTreeMap<String, String>, StoreError> {
    let mut files = BTreeMap::new();
    let mut add = |file: String, text: Result<String, StoreError>| {
        text.map(|text| {
            files.insert(file, text);
        })
    };
    add(
        SETTINGS_FILE.into(),
        render_checked(SETTINGS_FILE, &project.settings),
    )?;

    let world = &project.world;
    macro_rules! world_files {
        ($($field:ident),*) => {$(
            // An empty list has no file, which keeps new projects small.
            if !world.$field.is_empty() {
                let file = concat!("world/", stringify!($field), ".json");
                add(file.into(), render_checked(file, &world.$field))?;
            }
        )*};
    }
    world_files!(
        chapters, quests, npcs, items, factions, stats, areas, flags, rules, wordings, answers,
        tags
    );

    for (id, scene) in &project.scenes {
        let file = format!("{SCENES_DIR}/{id}.json");
        let text = render_checked(&file, scene);
        add(file, text)?;
    }

    // One without texts still says that there is to be a translation.
    for (language, translation) in &project.translations {
        let file = format!("{TRANSLATIONS_DIR}/{language}.json");
        let text = render_checked(&file, translation);
        add(file, text)?;
    }

    if !project.reader_notes.is_empty() {
        let text = render_checked(NOTES_FILE, &project.reader_notes);
        add(NOTES_FILE.into(), text)?;
    }

    // Positions of deleted scenes are dropped.
    let mut layout = project.layout.clone();
    layout
        .scenes
        .retain(|id, _| project.scenes.contains_key(id));
    if layout != Layout::default() {
        add(LAYOUT_FILE.into(), render_checked(LAYOUT_FILE, &layout))?;
    }
    Ok(files)
}

/// Renders a file and proves it can be read back, so that a save can never
/// produce a project that will not open.
fn render_checked<T>(file: &str, value: &T) -> Result<String, StoreError>
where
    T: Serialize + DeserializeOwned + PartialEq,
{
    let problem = |message: String| {
        StoreError::Invalid(vec![Problem {
            file: file.into(),
            message,
        }])
    };
    let text = render(value).map_err(|e| problem(e.to_string()))?;
    match serde_json::from_str::<T>(&text) {
        Ok(back) if back == *value => Ok(text),
        Ok(_) => Err(problem("would not read back the same".into())),
        Err(e) => Err(problem(format!("would not read back: {e}"))),
    }
}

fn render<T: Serialize>(value: &T) -> serde_json::Result<String> {
    let mut text = serde_json::to_string_pretty(value)?;
    text.push('\n');
    Ok(text)
}

fn parse_json<T: DeserializeOwned>(bytes: &[u8]) -> serde_json::Result<T> {
    // Some Windows editors add a byte-order mark.
    serde_json::from_slice(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes))
}

fn describe_json_error(bytes: &[u8], error: &serde_json::Error) -> String {
    if bytes
        .split(|b| *b == b'\n')
        .any(|line| line.starts_with(b"<<<<<<< "))
    {
        return "has unresolved Git merge conflicts".into();
    }
    error.to_string()
}

/// Every ID must be unique in the project. A repeat usually means a scene file
/// was copied by hand, which would make translations and links ambiguous.
fn reject_repeated_ids(project: &Project) -> Result<(), StoreError> {
    let mut seen = HashSet::new();
    let mut problems = Vec::new();
    let mut check = |file: &str, id: &str| {
        if !seen.insert(id.to_owned()) {
            problems.push(Problem {
                file: file.into(),
                message: format!("the ID \"{id}\" is already used elsewhere in the project"),
            });
        }
    };

    let world = &project.world;
    macro_rules! world_ids {
        ($($field:ident),*) => {$(
            for entry in &world.$field {
                check(concat!("world/", stringify!($field), ".json"), entry.id.as_str());
            }
        )*};
    }
    world_ids!(
        chapters, quests, npcs, items, factions, stats, areas, flags, rules, wordings, answers,
        tags
    );
    for stage in world.quests.iter().flat_map(|quest| &quest.stages) {
        check("world/quests.json", stage.id.as_str());
    }
    for note in &project.layout.notes {
        check(LAYOUT_FILE, note.id.as_str());
    }
    for case in world.wordings.iter().flat_map(|wording| &wording.cases) {
        check("world/wordings.json", case.id.as_str());
    }
    for note in &project.reader_notes {
        check(NOTES_FILE, note.id.as_str());
    }
    for (id, scene) in &project.scenes {
        let file = format!("{SCENES_DIR}/{id}.json");
        for block in &scene.blocks {
            match block {
                Block::Dialogue { id, .. }
                | Block::Trigger { id, .. }
                | Block::Visit { id, .. } => check(&file, id.as_str()),
                Block::Choice { id, options, .. } => {
                    check(&file, id.as_str());
                    options.iter().for_each(|o| check(&file, o.id.as_str()));
                }
                Block::Check { id, branches, .. } => {
                    check(&file, id.as_str());
                    branches.iter().for_each(|b| check(&file, b.id.as_str()));
                }
                Block::Chance { id, outcomes, .. } => {
                    check(&file, id.as_str());
                    outcomes.iter().for_each(|o| check(&file, o.id.as_str()));
                }
            }
        }
    }

    if problems.is_empty() {
        Ok(())
    } else {
        Err(StoreError::Invalid(problems))
    }
}

fn read(root: &Path, file: &str) -> Result<Option<Vec<u8>>, StoreError> {
    match fs::read(root.join(file)) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(io_error(file, e)),
    }
}

/// Writes beside the target and then swaps it in, so a crash or full disk
/// leaves the old file intact.
pub fn write(path: &Path, content: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let (temporary, mut file) = create_beside(path)?;
    let result = (file.write_all(content))
        .and_then(|()| file.sync_all())
        // Windows does not move a file that is open.
        .map(|()| drop(file))
        .and_then(|()| fs::rename(&temporary, path));
    if result.is_err() {
        // The original error matters more than a leftover temporary file.
        let _ = fs::remove_file(&temporary);
    }
    result
}

/// Makes a file to write to first. One that is there already is never used, as
/// it can be someone's own.
fn create_beside(path: &Path) -> io::Result<(PathBuf, fs::File)> {
    let name = path.file_name().unwrap_or_default();
    let mut count = 1;
    loop {
        let mut beside = name.to_owned();
        beside.push(match count {
            1 => ".tmp".to_owned(),
            _ => format!(".{count}.tmp"),
        });
        let beside = path.with_file_name(beside);
        match fs::File::create_new(&beside) {
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => count += 1,
            result => return result.map(|file| (beside, file)),
        }
    }
}

fn io_error(file: &str, source: io::Error) -> StoreError {
    StoreError::Io {
        file: file.into(),
        source,
    }
}
