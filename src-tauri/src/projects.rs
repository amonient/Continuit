//! Commands that let the interface create, open and save projects.

use crate::packed::unpack;
use continuit_core::id::SceneId;
use continuit_core::model::{Project, Scene};
use continuit_core::store::{Store, StoreError};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use tauri::State;
use tauri::ipc::Request;

/// The project the window has open.
#[derive(Default)]
pub struct OpenProject(Mutex<Option<Store>>);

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
    fn new(message: impl Into<String>) -> Self {
        Self {
            kind: FailureKind::Other,
            message: message.into(),
            files: Vec::new(),
        }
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
    open.replace(store);
    Ok(opened)
}

#[tauri::command(async)]
pub fn open_project(open: State<OpenProject>, path: PathBuf) -> Result<Opened, Failure> {
    let (store, project) = Store::open(&path)?;
    open.replace(store);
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

impl OpenProject {
    fn replace(&self, store: Store) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(store);
    }

    fn save(&self, path: &Path, project: &Project, overwrite: bool) -> Result<(), Failure> {
        let mut open = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let store = open
            .as_mut()
            .filter(|store| store.root() == path)
            .ok_or_else(|| Failure::new("This project is no longer open."))?;
        if overwrite {
            store.overwrite(project)?;
        } else {
            store.save(project)?;
        }
        Ok(())
    }
}

/// Makes a folder named after the project, with one scene to start from.
fn create(parent: &Path, name: &str) -> Result<(Store, Opened), Failure> {
    let name = name.trim();
    let folder = folder_name(name);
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

    let mut project = Project::new(name);
    let start = SceneId::random();
    project.settings.start = Some(start.clone());
    project.scenes.insert(start, Scene::new("Opening"));
    let mut store = Store::create(&path);
    store.save(&project)?;
    Ok((store, Opened { path, project }))
}

/// Leaves out what Windows does not allow in a folder name.
fn folder_name(name: &str) -> String {
    let allowed = |c: &char| !c.is_control() && !r#"<>:"/\|?*"#.contains(*c);
    let name: String = name.chars().filter(allowed).collect();
    name.trim().trim_end_matches(['.', ' ']).to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_project_can_be_opened_changed_and_saved() {
        let dir = tempfile::tempdir().unwrap();
        let (store, opened) = create(dir.path(), "  Act 1: The \"Bell\"? ").unwrap();
        assert_eq!(opened.path, dir.path().join("Act 1 The Bell"));
        assert_eq!(opened.project.settings.name, "Act 1: The \"Bell\"?");

        let open = OpenProject::default();
        open.replace(store);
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
    fn one_project_is_never_saved_into_another() {
        let dir = tempfile::tempdir().unwrap();
        let (_, first) = create(dir.path(), "First").unwrap();
        let (store, second) = create(dir.path(), "Second").unwrap();
        let open = OpenProject::default();
        open.replace(store);
        assert!(open.save(&first.path, &first.project, false).is_err());
        assert_eq!(Store::open(&second.path).unwrap().1, second.project);
    }

    #[test]
    fn a_conflict_can_be_told_apart_and_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        let (store, opened) = create(dir.path(), "Story").unwrap();
        let open = OpenProject::default();
        open.replace(store);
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
    }
}
