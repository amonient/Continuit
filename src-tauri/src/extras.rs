//! What comes with the app: the guide, the samples and the players.

use crate::projects::Failure;
use continuit_core::store::Store;
use serde::Deserialize;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use tauri::path::BaseDirectory;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

/// Opens the page to get the newest version from. The address is fixed here, so
/// that nothing in the interface can open another.
#[tauri::command]
pub fn show_releases() -> Result<(), Failure> {
    let page = "https://github.com/amonient/Continuit/releases/latest";
    open::that_detached(page)
        .map_err(|error| Failure::new(format!("Could not open {page}: {error}")))
}

/// Shows the guide in a window of its own, to read beside the story.
// Making a window in a command that is not async hangs on Windows.
#[tauri::command(async)]
pub fn show_guide(app: AppHandle) -> Result<(), Failure> {
    if let Some(window) = app.get_webview_window("guide") {
        let _ = window.unminimize();
        let _ = window.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, "guide", WebviewUrl::App("guide.html".into()))
        .title("Continuit guide")
        .inner_size(620.0, 860.0)
        .min_inner_size(360.0, 400.0)
        .build()
        .map(|_| ())
        .map_err(|error| Failure::new(format!("Could not open the guide: {error}")))
}

fn bundled(app: &AppHandle, path: &str) -> Result<PathBuf, Failure> {
    let missing = || Failure::new("Part of Continuit is missing. Install it again to fix this.");
    let found = app.path().resolve(path, BaseDirectory::Resource);
    found.ok().filter(|p| p.is_dir()).ok_or_else(missing)
}

/// Copies a sample to where the author can change it, and returns the folder.
/// A copy made before is left as it is.
#[tauri::command(async)]
pub fn copy_sample(app: AppHandle, sample: &str, parent: PathBuf) -> Result<PathBuf, Failure> {
    if !["linear", "hub", "open", "days"].contains(&sample) {
        return Err(Failure::new("There is no such sample."));
    }
    copy_project(&bundled(&app, &format!("samples/{sample}"))?, &parent)
}

fn copy_project(from: &Path, parent: &Path) -> Result<PathBuf, Failure> {
    let (_, project) = Store::open(from)?;
    let to = parent.join("Continuit samples").join(project.settings.name);
    if !to.exists() {
        copy_folder(from, &to).map_err(|e| cannot_copy(&to, &e))?;
    }
    Ok(to)
}

/// A game engine that there is a player for.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    Unity,
    Godot,
}

impl Engine {
    /// Where the player is, in what comes with the app.
    fn source(self) -> &'static str {
        match self {
            Engine::Unity => "unity/org.continuit.player",
            Engine::Godot => "godot/addons/continuit",
        }
    }

    /// Where the player goes in a game. Both engines pick it up from there.
    fn place(self) -> &'static str {
        match self {
            Engine::Unity => "Packages/org.continuit.player",
            Engine::Godot => "addons/continuit",
        }
    }

    fn is_game(self, folder: &Path) -> bool {
        match self {
            Engine::Unity => {
                folder.join("Assets").is_dir()
                    && folder.join("ProjectSettings/ProjectVersion.txt").exists()
            }
            Engine::Godot => folder.join("project.godot").exists(),
        }
    }

    fn has_player(self, game: &Path) -> bool {
        game.join(self.place()).exists()
            || match self {
                // Added in Unity itself.
                Engine::Unity => fs::read_to_string(game.join("Packages/manifest.json"))
                    .is_ok_and(|manifest| manifest.contains("\"org.continuit.player\"")),
                Engine::Godot => false,
            }
    }
}

/// The game that a file is in, when it has no player yet.
#[tauri::command(async)]
pub fn game_without_player(engine: Engine, file: PathBuf) -> Option<PathBuf> {
    let game = file
        .ancestors()
        .skip(1)
        .find(|folder| engine.is_game(folder))?;
    (!engine.has_player(game)).then(|| game.into())
}

#[tauri::command(async)]
pub fn add_player(app: AppHandle, engine: Engine, game: PathBuf) -> Result<(), Failure> {
    copy_player(&bundled(&app, engine.source())?, engine, &game)
}

fn copy_player(from: &Path, engine: Engine, game: &Path) -> Result<(), Failure> {
    let to = game.join(engine.place());
    if to.exists() {
        return Err(Failure::new("This game already has the player."));
    }
    copy_folder(from, &to).map_err(|e| cannot_copy(&to, &e))
}

fn cannot_copy(to: &Path, error: &io::Error) -> Failure {
    Failure::new(format!("Could not make {}: {error}", to.display()))
}

/// Copies a folder to a place where there is none, all of it or nothing.
fn copy_folder(from: &Path, to: &Path) -> io::Result<()> {
    fn copy(from: &Path, to: &Path) -> io::Result<()> {
        fs::create_dir_all(to)?;
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            let target = to.join(entry.file_name());
            if entry.file_type()?.is_dir() {
                copy(&entry.path(), &target)?;
            } else {
                // Only the contents, so that a read-only original does not
                // make a copy that nobody can change.
                fs::write(target, fs::read(entry.path())?)?;
            }
        }
        Ok(())
    }
    let result = copy(from, to);
    if result.is_err() {
        // The first error matters more than what is left of the copy.
        let _ = fs::remove_dir_all(to);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repo(path: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join(path)
    }

    #[test]
    fn a_sample_is_copied_once_and_can_be_changed() {
        let dir = tempfile::tempdir().unwrap();
        let copy = copy_project(&repo("samples/hub"), dir.path()).unwrap();
        let (mut store, mut project) = Store::open(&copy).unwrap();
        assert_eq!(project, Store::open(repo("samples/hub")).unwrap().1);

        project.settings.name = "Mine now".into();
        store.save(&project).unwrap();
        assert_eq!(
            copy_project(&repo("samples/hub"), dir.path()).unwrap(),
            copy
        );
        assert_eq!(Store::open(&copy).unwrap().1.settings.name, "Mine now");
    }

    #[test]
    fn the_player_is_added_to_a_game_that_has_none() {
        let dir = tempfile::tempdir().unwrap();
        let game = dir.path().join("Game");
        let file = game.join("Assets/Stories/story.json");
        assert_eq!(
            game_without_player(Engine::Unity, file.clone()),
            None,
            "not a game"
        );
        for folder in ["Assets/Stories", "Packages", "ProjectSettings"] {
            fs::create_dir_all(game.join(folder)).unwrap();
        }
        fs::write(game.join("ProjectSettings/ProjectVersion.txt"), "").unwrap();
        assert_eq!(
            game_without_player(Engine::Unity, file.clone()),
            Some(game.clone())
        );

        // Added in Unity's own way.
        let manifest = game.join("Packages/manifest.json");
        fs::write(
            &manifest,
            r#"{"dependencies": {"org.continuit.player": "file:x"}}"#,
        )
        .unwrap();
        assert_eq!(game_without_player(Engine::Unity, file.clone()), None);
        fs::remove_file(manifest).unwrap();

        let player = repo("unity/org.continuit.player");
        copy_player(&player, Engine::Unity, &game).unwrap();
        assert_eq!(game_without_player(Engine::Unity, file), None);
        let added = game.join("Packages/org.continuit.player");
        for part in [
            "package.json",
            "Runtime/Story.cs.meta",
            "Samples~/StoryPlayer/StoryPlayer.unity",
        ] {
            assert!(added.join(part).exists(), "{part}");
        }
        assert!(
            copy_player(&player, Engine::Unity, &game).is_err(),
            "never over one that is there"
        );
    }

    #[test]
    fn a_godot_game_gets_the_player_in_its_addons() {
        let dir = tempfile::tempdir().unwrap();
        let game = dir.path().join("Game");
        let file = game.join("stories/story.json");
        fs::create_dir_all(game.join("stories")).unwrap();
        assert_eq!(game_without_player(Engine::Godot, file.clone()), None);
        fs::write(game.join("project.godot"), "").unwrap();
        assert_eq!(game_without_player(Engine::Unity, file.clone()), None);
        assert_eq!(
            game_without_player(Engine::Godot, file.clone()),
            Some(game.clone())
        );

        // Other addons stay as they are.
        fs::create_dir_all(game.join("addons/other")).unwrap();
        let player = repo("godot/addons/continuit");
        copy_player(&player, Engine::Godot, &game).unwrap();
        assert_eq!(game_without_player(Engine::Godot, file), None);
        assert!(game.join("addons/other").exists());
        for part in [
            "continuit_story.gd",
            "continuit_story.gd.uid",
            "sample/story_player.tscn",
        ] {
            assert!(game.join("addons/continuit").join(part).exists(), "{part}");
        }
        assert!(copy_player(&player, Engine::Godot, &game).is_err());
    }

    #[test]
    fn a_copy_that_fails_leaves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("file"), "").unwrap();
        assert!(copy_folder(&dir.path().join("file"), &dir.path().join("to")).is_err());
        assert!(!dir.path().join("to").exists());
    }
}
