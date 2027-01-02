//! Commands that let the interface create, open and save projects.

use crate::history;
use crate::office::{self, Part};
use crate::packed::unpack;
use crate::pictures;
use continuit_core::id::SceneId;
use continuit_core::model::{FORMAT_VERSION, Project, Scene};
use continuit_core::store::{self, Store, StoreError};
use continuit_core::{bundle, page};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use tauri::State;
use tauri::ipc::Request;

/// The project the window has open.
#[derive(Default)]
pub struct OpenProject(Mutex<Option<Open>>);

struct Open {
    store: Store,
    /// As it was last read or saved.
    project: Project,
}

#[derive(Debug, Serialize)]
pub struct Opened {
    path: PathBuf,
    project: Project,
}

/// Something that went wrong, worded for the author.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Failure {
    kind: FailureKind,
    message: String,
    /// The files concerned, with what is wrong in each where that is known.
    files: Vec<FileProblem>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FailureKind {
    /// Someone else edited files that this save would change.
    ChangedOnDisk,
    Other,
}

#[derive(Debug, Serialize)]
pub struct FileProblem {
    file: String,
    message: String,
}

impl Failure {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            kind: FailureKind::Other,
            message: message.into(),
            files: Vec::new(),
        }
    }

    #[cfg(test)]
    pub fn message(&self) -> &str {
        &self.message
    }
}

impl From<StoreError> for Failure {
    fn from(error: StoreError) -> Self {
        let mut failure = Self::new(match &error {
            StoreError::NotAProject(path) => format!(
                "{} is not a Continuit project. Choose the folder that has continuit.json in it.",
                path.display()
            ),
            StoreError::NewerFormat { .. } => {
                "This project was made with a newer version of Continuit. Update Continuit to open it."
                    .into()
            }
            StoreError::Invalid(_) => "Some files in this project have problems.".into(),
            StoreError::ChangedOnDisk(_) => "Files were changed outside Continuit.".into(),
            StoreError::Io { file, source } => format!("Could not use {file}: {source}"),
        });
        match error {
            StoreError::Invalid(problems) => {
                let problems = problems.into_iter().map(|p| FileProblem {
                    file: p.file,
                    message: p.message,
                });
                failure.files.extend(problems);
            }
            StoreError::ChangedOnDisk(files) => {
                failure.kind = FailureKind::ChangedOnDisk;
                let files = files.into_iter().map(|file| FileProblem {
                    file,
                    message: String::new(),
                });
                failure.files.extend(files);
            }
            _ => {}
        }
        failure
    }
}

#[tauri::command(async)]
pub fn create_project(
    open: State<OpenProject>,
    parent: PathBuf,
    name: String,
) -> Result<Opened, Failure> {
    let (store, opened) = create(&parent, &name)?;
    open.replace(store, &opened.project);
    Ok(opened)
}

#[derive(Deserialize)]
struct Import {
    parent: PathBuf,
    project: Project,
}

/// Makes a project out of a story that was written elsewhere.
#[tauri::command(async)]
pub fn import_project(open: State<OpenProject>, request: Request) -> Result<Opened, Failure> {
    let Import { parent, project } = unpack(&request).map_err(Failure::new)?;
    let (store, opened) = create_from(&parent, project)?;
    open.replace(store, &opened.project);
    Ok(opened)
}

#[tauri::command(async)]
pub fn open_project(open: State<OpenProject>, path: PathBuf) -> Result<Opened, Failure> {
    let (store, project) = Store::open(&path)?;
    open.replace(store, &project);
    Ok(Opened { path, project })
}

#[derive(Deserialize)]
struct Save {
    /// The project the interface believes is open. Checking it means one
    /// project can never be written into the folder of another.
    path: PathBuf,
    project: Project,
    overwrite: bool,
}

#[tauri::command(async)]
pub fn save_project(open: State<OpenProject>, request: Request) -> Result<(), Failure> {
    let save: Save = unpack(&request).map_err(Failure::new)?;
    open.save(&save.path, &save.project, save.overwrite)
}

#[derive(Deserialize)]
struct Export {
    /// The project's own folder, to keep the export out of it.
    path: PathBuf,
    to: PathBuf,
    project: Project,
}

/// Writes the whole story to one file for a game to play, and its sounds to a folder beside it.
#[tauri::command(async)]
pub fn export_story(request: Request) -> Result<(), Failure> {
    let request: Export = unpack(&request).map_err(Failure::new)?;
    export(&request)
}

fn export(Export { path, to, project }: &Export) -> Result<(), Failure> {
    if !has_extension(to, "json") {
        return Err(Failure::new(
            "The file's name has to end in .json, or your game cannot read it.",
        ));
    }
    check_place(path, to, bundle::is_bundle)?;
    // Before the story, so that a game never looks for what is not there yet.
    let mut name = to.file_stem().unwrap_or_default().to_owned();
    name.push(" sounds");
    let sounds = to.with_file_name(name);
    if sounds.is_dir() && is_inside(&sounds.join("any"), path) {
        return Err(Failure::new(
            "The sounds would go into the project's own folder. Choose another name.",
        ));
    }
    pictures::copy_sounds(path, project, &sounds)?;
    bundle::write(to, project).map_err(|error| cannot_write(to, &error))
}

#[derive(Deserialize)]
struct ExportPage {
    /// As in [`Export`].
    path: PathBuf,
    to: PathBuf,
    /// The page to put the story in, which comes with the interface.
    page: String,
    project: Project,
}

/// Writes a web page that plays the story.
#[tauri::command(async)]
pub fn export_page(request: Request) -> Result<(), Failure> {
    let request: ExportPage = unpack(&request).map_err(Failure::new)?;
    make_page(&request)
}

fn make_page(request: &ExportPage) -> Result<(), Failure> {
    let ExportPage {
        path,
        to,
        page: empty,
        project,
    } = request;
    if !has_extension(to, "html") {
        return Err(Failure::new(
            "The file's name has to end in .html, or browsers cannot open it.",
        ));
    }
    check_place(path, to, page::is_page)?;
    let files = pictures::all(path, project)?;
    let text = page::render(empty, project, &files).ok_or_else(|| {
        Failure::new("Part of Continuit is missing. Install it again to fix this.")
    })?;
    page::write(to, &text).map_err(|error| cannot_write(to, &error))
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ScriptKind {
    Docx,
    Xlsx,
}

/// Writes the script as a Word or Excel file. `path` is as in [`Export`], and
/// the interface has made what goes in.
#[tauri::command(async)]
pub fn export_script(
    path: PathBuf,
    to: PathBuf,
    kind: ScriptKind,
    parts: Vec<Part>,
) -> Result<(), Failure> {
    let (extension, app) = match kind {
        ScriptKind::Docx => ("docx", "Word"),
        ScriptKind::Xlsx => ("xlsx", "Excel"),
    };
    if !has_extension(&to, extension) {
        return Err(Failure::new(format!(
            "The file's name has to end in .{extension}, or {app} cannot open it."
        )));
    }
    if fs::read(&to).is_ok_and(|there| !office::is_export(&there)) {
        return Err(Failure::new(
            "There is a file by this name that was changed since, or that is not from Continuit. Choose another name to keep both.",
        ));
    }
    check_place(&path, &to, office::is_export)?;
    if is_in_use(&to) {
        return Err(Failure::new(format!(
            "This file is open in {app}. Close it there first."
        )));
    }
    store::write(&to, &office::zip(&parts)).map_err(|error| cannot_write(&to, &error))
}

/// Whether another app keeps others from writing to a file, as Office does with
/// what it has open. Swapping the file would only say that it is not allowed.
fn is_in_use(file: &Path) -> bool {
    let error = fs::OpenOptions::new().write(true).open(file).err();
    cfg!(windows) && error.is_some_and(|error| error.raw_os_error() == Some(32))
}

fn has_extension(file: &Path, extension: &str) -> bool {
    file.extension()
        .is_some_and(|e| e.eq_ignore_ascii_case(extension))
}

fn cannot_write(file: &Path, error: &io::Error) -> Failure {
    Failure::new(format!("Could not write {}: {error}", file.display()))
}

/// Makes sure that an export only ever replaces an export. `path` is the
/// project's own folder.
fn check_place(path: &Path, to: &Path, is_export: fn(&[u8]) -> bool) -> Result<(), Failure> {
    if !to.is_absolute() {
        return Err(Failure::new("Choose where to put the file."));
    }
    if is_inside(to, path) {
        return Err(Failure::new(
            "This is inside the project's own folder. Choose another place.",
        ));
    }
    match fs::read(to) {
        Ok(there) if !is_export(&there) => {
            return Err(Failure::new(
                "There is another kind of file by this name. Choose another name.",
            ));
        }
        Err(error) if error.kind() != ErrorKind::NotFound => return Err(cannot_write(to, &error)),
        _ => {}
    }
    // Writing would make the folder, which would hide that a game has moved.
    if !to.parent().is_some_and(Path::is_dir) {
        return Err(Failure::new(
            "The folder it was in is gone. Choose where to put the file.",
        ));
    }
    Ok(())
}

/// Whether a file is, or would be, somewhere in a folder, however its path is
/// written.
fn is_inside(file: &Path, folder: &Path) -> bool {
    let real = (file.parent()).and_then(|parent| parent.canonicalize().ok());
    match (real, folder.canonicalize()) {
        (Some(parent), Ok(folder)) => parent.starts_with(folder),
        _ => file.starts_with(folder),
    }
}

impl OpenProject {
    fn replace(&self, store: Store, project: &Project) {
        let project = project.clone();
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(Open { store, project });
    }

    /// Fails when another project is open by now.
    pub fn check(&self, path: &Path) -> Result<(), Failure> {
        self.with(path, |_| ())
    }

    /// Does something with the project as it was last saved. Fails when
    /// another is open by now.
    pub fn with<T>(&self, path: &Path, act: impl FnOnce(&Project) -> T) -> Result<T, Failure> {
        let open = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        match &*open {
            Some(Open { store, project }) if store.root() == path => Ok(act(project)),
            _ => Err(Failure::new("This project is no longer open.")),
        }
    }

    fn save(&self, path: &Path, project: &Project, overwrite: bool) -> Result<(), Failure> {
        let mut open = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let open = open
            .as_mut()
            .filter(|open| open.store.root() == path)
            .ok_or_else(|| Failure::new("This project is no longer open."))?;
        if overwrite {
            match Store::open(path) {
                Ok((_, theirs)) => history::before_overwriting(path, &theirs),
                // No version of the project, but still someone's work.
                Err(_) => history::keep_files(path, &open.store.changed_outside(project)?),
            }
            .map_err(|error| Failure::new(format!("Could not keep the files: {error}")))?;
            open.store.overwrite(project)?;
        } else {
            if *project != open.project {
                history::before_change(path, &open.project);
            }
            open.store.save(project)?;
        }
        open.project = project.clone();
        Ok(())
    }
}

/// Makes a folder named after the project, with one scene to start from.
fn create(parent: &Path, name: &str) -> Result<(Store, Opened), Failure> {
    let mut project = Project::new(name);
    let start = SceneId::random();
    project.settings.start = Some(start.clone());
    project.scenes.insert(start, Scene::new("Opening"));
    create_from(parent, project)
}

/// Makes a folder for a project, named after it. Leaves nothing behind when
/// that fails, so that it can be tried again.
fn create_from(parent: &Path, mut project: Project) -> Result<(Store, Opened), Failure> {
    project.settings.format = FORMAT_VERSION;
    project.settings.name = project.settings.name.trim().to_owned();
    let folder = folder_name(&project.settings.name);
    if folder.is_empty() {
        return Err(Failure::new("Give the project a name."));
    }
    if !parent.is_absolute() {
        return Err(Failure::new("Choose a folder to keep the project in."));
    }
    let path = parent.join(folder);
    if fs::read_dir(&path).is_ok_and(|mut entries| entries.next().is_some()) {
        return Err(Failure::new(format!(
            "{} already has files in it. Choose another name or folder.",
            path.display()
        )));
    }

    let mut store = Store::create(&path);
    if let Err(error) = store.save(&project) {
        store.discard();
        return Err(error.into());
    }
    Ok((store, Opened { path, project }))
}

/// Leaves out what Windows does not allow in a folder name.
fn folder_name(name: &str) -> String {
    let allowed = |c: &char| !c.is_control() && !r#"<>:"/\|?*"#.contains(*c);
    let name: String = name.chars().filter(allowed).collect();
    let name = name.trim().trim_end_matches(['.', ' ']);
    if is_reserved(name) {
        format!("Story {name}")
    } else {
        name.to_owned()
    }
}

/// Whether Windows keeps a name for a device, which it does whatever follows
/// the first dot.
fn is_reserved(name: &str) -> bool {
    let name = name.split('.').next().unwrap_or_default();
    let name = name.trim_end().to_ascii_uppercase();
    let port = (name.strip_prefix("COM")).or_else(|| name.strip_prefix("LPT"));
    ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"].contains(&name.as_str())
        || port.is_some_and(|number| {
            let mut number = number.chars();
            matches!(number.next(), Some('1'..='9' | '¹' | '²' | '³')) && number.next().is_none()
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn a_new_project_can_be_opened_changed_and_saved() {
        let dir = tempfile::tempdir().unwrap();
        let (store, opened) = create(dir.path(), "  Act 1: The \"Bell\"? ").unwrap();
        assert_eq!(opened.path, dir.path().join("Act 1 The Bell"));
        assert_eq!(opened.project.settings.name, "Act 1: The \"Bell\"?");

        let open = OpenProject::default();
        open.replace(store, &opened.project);
        let mut project = opened.project;
        project.settings.name = "Renamed".into();
        open.save(&opened.path, &project, false).unwrap();
        assert_eq!(Store::open(&opened.path).unwrap().1, project);
    }

    #[test]
    fn a_folder_in_use_is_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("Taken")).unwrap();
        fs::write(dir.path().join("Taken/notes.txt"), "mine").unwrap();
        assert!(create(dir.path(), "Taken").is_err());
        assert!(!dir.path().join("Taken/continuit.json").exists());
        assert!(create(dir.path(), " ... ").is_err());
        assert!(create(Path::new("relative"), "Name").is_err());
    }

    #[test]
    fn an_import_has_everything_at_once() {
        let dir = tempfile::tempdir().unwrap();
        let mut project = Project::new("Mill");
        project.settings.format = 1;
        project.scenes.insert(SceneId::random(), Scene::new("Gate"));
        let (_, opened) = create_from(dir.path(), project.clone()).unwrap();
        project.settings.format = FORMAT_VERSION;
        assert_eq!(opened.project, project);
        assert_eq!(Store::open(dir.path().join("Mill")).unwrap().1, project);
    }

    #[test]
    fn an_import_that_fails_can_be_tried_again() {
        let dir = tempfile::tempdir().unwrap();
        let mut project = Project::new("Mill");
        let scene: Scene = serde_json::from_str(
            r#"{"name": "Gate", "blocks": [{"type": "dialogue", "id": "blk_a", "speaker": "narrator", "text": "A gate."}]}"#,
        )
        .unwrap();
        project
            .scenes
            .insert("scn_a".parse().unwrap(), scene.clone());
        let fixed = project.clone();
        // The same block twice.
        project.scenes.insert("scn_b".parse().unwrap(), scene);
        assert!(create_from(dir.path(), project).is_err());
        assert!(!dir.path().join("Mill").exists());
        create_from(dir.path(), fixed).unwrap();
    }

    #[test]
    fn one_project_is_never_saved_into_another() {
        let dir = tempfile::tempdir().unwrap();
        let (_, first) = create(dir.path(), "First").unwrap();
        let (store, second) = create(dir.path(), "Second").unwrap();
        let open = OpenProject::default();
        open.replace(store, &second.project);
        assert!(open.save(&first.path, &first.project, false).is_err());
        assert_eq!(Store::open(&second.path).unwrap().1, second.project);
    }

    #[test]
    fn an_export_only_ever_replaces_an_export() {
        let dir = tempfile::tempdir().unwrap();
        let (_, opened) = create(dir.path(), "Story").unwrap();
        let game = dir.path().join("Game");
        fs::create_dir(&game).unwrap();
        fs::write(game.join("package.json"), r#"{"name": "mine"}"#).unwrap();
        let mut project = opened.project;
        let mut export_to = |to: PathBuf, name: &str| {
            project.settings.name = name.into();
            export(&Export {
                path: opened.path.clone(),
                to,
                project: project.clone(),
            })
            .map_err(|failure| failure.message)
        };

        export_to(game.join("story.json"), "First").unwrap();
        export_to(game.join("story.json"), "Second").unwrap();
        let text = fs::read_to_string(game.join("story.json")).unwrap();
        assert!(text.contains("Second") && !text.contains("First"));
        assert_eq!(
            fs::read_dir(&game).unwrap().count(),
            2,
            "nothing is left behind"
        );

        for elsewhere in [
            game.join("package.json"),
            game.join("story.txt"),
            game.join("gone/story.json"),
            opened.path.join("continuit.json"),
            opened.path.join("scenes/story.json"),
            "story.json".into(),
        ] {
            assert!(
                export_to(elsewhere.clone(), "Third").is_err(),
                "{elsewhere:?}"
            );
        }
        let kept = fs::read_to_string(game.join("package.json")).unwrap();
        assert_eq!(kept, r#"{"name": "mine"}"#);
    }

    #[test]
    fn sounds_go_beside_an_export_and_replace_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let (_, opened) = create(dir.path(), "Story").unwrap();
        let game = dir.path().join("Game");
        fs::create_dir(&game).unwrap();
        let sounds = opened.path.join("sounds");
        fs::create_dir(&sounds).unwrap();
        for file in ["rain.mp3", "bell.ogg", "unused.wav"] {
            fs::write(sounds.join(file), file).unwrap();
        }
        let mut project = opened.project;
        let scene = project.scenes.values_mut().next().unwrap();
        scene.music = serde_json::from_str(r#"{"file": "rain.mp3"}"#).unwrap();
        let line = r#"{"type": "dialogue", "id": "blk_a", "speaker": "narrator", "text": "", "sound": "bell.ogg"}"#;
        scene.blocks = vec![serde_json::from_str(line).unwrap()];
        let to = game.join("My story.json");
        let export = || {
            export(&Export {
                path: opened.path.clone(),
                to: to.clone(),
                project: project.clone(),
            })
            .map_err(|failure| failure.message)
        };

        export().unwrap();
        let beside = game.join("My story sounds");
        let there = || {
            let mut names: Vec<_> = (fs::read_dir(&beside).unwrap())
                .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                .collect();
            names.sort();
            names
        };
        assert_eq!(there(), ["bell.ogg", "rain.mp3"]);
        assert_eq!(fs::read(beside.join("rain.mp3")).unwrap(), b"rain.mp3");
        // What an engine or someone else adds there stays.
        fs::write(beside.join("rain.mp3.meta"), "mine").unwrap();
        export().unwrap();
        assert_eq!(there(), ["bell.ogg", "rain.mp3", "rain.mp3.meta"]);

        // Nothing is written when anything is in the way, or gone.
        fs::write(beside.join("rain.mp3"), "another").unwrap();
        fs::remove_file(beside.join("bell.ogg")).unwrap();
        fs::remove_file(&to).unwrap();
        assert!(export().unwrap_err().contains("rain.mp3"));
        assert_eq!(fs::read(beside.join("rain.mp3")).unwrap(), b"another");
        fs::remove_file(beside.join("rain.mp3")).unwrap();
        fs::remove_file(sounds.join("rain.mp3")).unwrap();
        assert!(export().unwrap_err().contains("rain.mp3 is gone"));
        assert_eq!(there(), ["rain.mp3.meta"]);
        assert!(!to.exists());
    }

    #[test]
    fn no_way_of_writing_it_puts_an_export_in_the_project() {
        let dir = tempfile::tempdir().unwrap();
        let (_, opened) = create(dir.path(), "Story").unwrap();
        fs::create_dir(dir.path().join("Game")).unwrap();
        let export_to = |to: PathBuf| {
            export(&Export {
                path: opened.path.clone(),
                to,
                project: opened.project.clone(),
            })
        };
        assert!(export_to(dir.path().join("Game/../Story/story.json")).is_err());
        assert!(export_to(opened.path.join("../Game/story.json")).is_ok());
        #[cfg(windows)]
        assert!(export_to(dir.path().join("STORY/story.json")).is_err());
        assert!(!opened.path.join("story.json").exists());
    }

    #[test]
    fn an_export_leaves_files_with_names_like_its_own() {
        let dir = tempfile::tempdir().unwrap();
        let (_, opened) = create(dir.path(), "Story").unwrap();
        let mine = dir.path().join("story.json.tmp");
        fs::write(&mine, "mine").unwrap();
        export(&Export {
            path: opened.path,
            to: dir.path().join("story.json"),
            project: opened.project,
        })
        .unwrap();
        assert_eq!(fs::read_to_string(mine).unwrap(), "mine");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 3);
    }

    #[test]
    fn a_project_can_have_a_name_that_windows_keeps_for_itself() {
        for (name, folder) in [
            ("CON", "Story CON"),
            ("nul.txt", "Story nul.txt"),
            ("Aux .b", "Story Aux .b"),
            ("lpt1", "Story lpt1"),
            ("COM²", "Story COM²"),
            ("Con artists", "Con artists"),
            ("com10", "com10"),
        ] {
            assert_eq!(folder_name(name), folder);
        }
        let dir = tempfile::tempdir().unwrap();
        let (_, opened) = create(dir.path(), "CON").unwrap();
        assert_eq!(opened.project.settings.name, "CON");
        assert!(Store::open(dir.path().join("Story CON")).is_ok());
    }

    #[test]
    fn a_page_only_ever_replaces_a_page() {
        let dir = tempfile::tempdir().unwrap();
        let (_, opened) = create(dir.path(), "Story").unwrap();
        fs::write(dir.path().join("mine.html"), "<title>Mine</title>").unwrap();
        let empty = r#"<meta name="generator" content="Continuit" /><title><!-- title --></title><!-- look --><!-- story -->"#;
        let mut project = opened.project;
        let mut export_to = |to: PathBuf, name: &str, page: &str| {
            project.settings.name = name.into();
            make_page(&ExportPage {
                path: opened.path.clone(),
                to,
                page: page.into(),
                project: project.clone(),
            })
        };

        let file = dir.path().join("story.html");
        export_to(file.clone(), "First", empty).unwrap();
        export_to(file.clone(), "Second", empty).unwrap();
        let text = fs::read_to_string(&file).unwrap();
        assert!(text.contains("<title>Second</title>") && !text.contains("First"));

        assert!(export_to(file.clone(), "Third", "not a page").is_err());
        for elsewhere in [
            dir.path().join("mine.html"),
            dir.path().join("story.json"),
            dir.path().join("gone/story.html"),
            opened.path.join("story.html"),
            "story.html".into(),
        ] {
            assert!(
                export_to(elsewhere.clone(), "Third", empty).is_err(),
                "{elsewhere:?}"
            );
        }
        assert_eq!(fs::read_to_string(&file).unwrap(), text);
        let kept = fs::read_to_string(dir.path().join("mine.html")).unwrap();
        assert_eq!(kept, "<title>Mine</title>");
    }

    #[test]
    fn a_script_never_replaces_what_someone_worked_on() {
        let dir = tempfile::tempdir().unwrap();
        let (_, opened) = create(dir.path(), "Story").unwrap();
        let export_to = |to: &str, text: &str| {
            let parts = [
                ("docProps/app.xml", "<Application>Continuit</Application>"),
                ("word/document.xml", text),
            ];
            let parts = parts.map(|(name, text)| Part {
                name: name.into(),
                text: text.into(),
            });
            let to = dir.path().join(to);
            export_script(opened.path.clone(), to, ScriptKind::Docx, parts.into())
        };
        export_to("script.docx", "First").unwrap();
        export_to("script.docx", "Second").unwrap();
        let file = dir.path().join("script.docx");
        let text = String::from_utf8_lossy(&fs::read(&file).unwrap()).into_owned();
        assert!(text.contains("Second") && !text.contains("First"));

        // It is swapped for the new one, and never half written.
        let mut before = fs::File::open(&file).unwrap();
        export_to("script.docx", "Another").unwrap();
        let mut old = Vec::new();
        before.read_to_end(&mut old).unwrap();
        assert!(String::from_utf8_lossy(&old).contains("Second"));
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
        drop(before);

        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            // As Office has it open: others can read it.
            let open = fs::OpenOptions::new().read(true).share_mode(1).open(&file);
            let error = export_to("script.docx", "Third").unwrap_err();
            assert_eq!(
                error.message(),
                "This file is open in Word. Close it there first."
            );
            drop(open);
            assert!(String::from_utf8_lossy(&fs::read(&file).unwrap()).contains("Another"));
        }

        fs::write(&file, b"PK as Word saved it").unwrap();
        assert!(export_to("script.docx", "Third").is_err());
        assert_eq!(fs::read(&file).unwrap(), b"PK as Word saved it");
        assert!(export_to("script.xlsx", "Third").is_err());
        assert!(export_to("Story/script.docx", "Third").is_err());
    }

    #[test]
    fn a_conflict_can_be_told_apart_and_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        let (store, opened) = create(dir.path(), "Story").unwrap();
        let open = OpenProject::default();
        open.replace(store, &opened.project);
        let file = opened.path.join("continuit.json");
        let theirs = fs::read_to_string(&file)
            .unwrap()
            .replace("Story", "Theirs");
        fs::write(&file, theirs).unwrap();

        let mut project = opened.project;
        project.settings.name = "Mine".into();
        let failure = open.save(&opened.path, &project, false).unwrap_err();
        assert_eq!(failure.kind, FailureKind::ChangedOnDisk);
        assert_eq!(failure.files[0].file, "continuit.json");
        open.save(&opened.path, &project, true).unwrap();
        assert_eq!(Store::open(&opened.path).unwrap().1, project);
        // What was there both times can still be had.
        let kept = fs::read_dir(opened.path.join("history")).unwrap();
        let is_version = |name: &std::ffi::OsStr| name.to_string_lossy().ends_with(".gz");
        let kept = kept.filter(|entry| is_version(&entry.as_ref().unwrap().file_name()));
        assert_eq!(kept.count(), 2);
    }

    #[test]
    fn files_that_cannot_be_read_are_kept_before_overwriting() {
        let dir = tempfile::tempdir().unwrap();
        let (store, opened) = create(dir.path(), "Story").unwrap();
        let open = OpenProject::default();
        open.replace(store, &opened.project);
        fs::write(opened.path.join("continuit.json"), "<<<<<<< theirs").unwrap();
        fs::write(opened.path.join("scenes/Copy of it.json"), "{").unwrap();

        let mut project = opened.project;
        project.settings.name = "Mine".into();
        open.save(&opened.path, &project, true).unwrap();
        assert_eq!(Store::open(&opened.path).unwrap().1, project);

        let history = opened.path.join("history");
        let kept = fs::read_dir(&history)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|path| path.is_dir())
            .unwrap();
        let text = |file: &str| fs::read_to_string(kept.join(file)).unwrap();
        assert_eq!(text("continuit.json"), "<<<<<<< theirs");
        assert_eq!(text("scenes/Copy of it.json"), "{");
        // Git has no need of it.
        assert!(history.join(".gitignore").exists());
    }
}
