//! The story in one file, for a game to play.
//!
//! `docs/story-bundle.md` describes the file. It holds what the project does,
//! in the same words, without what is only for the author.

use crate::id::SceneId;
use crate::model::*;
use serde::{Deserialize, Serialize};
use std::io;
use std::path::Path;

/// Goes up when a player made for the last version could get a bundle wrong.
pub const BUNDLE_VERSION: u32 = 2;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Bundle {
    /// Says what kind of file this is, so it comes first.
    continuit: u32,
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    start: Option<SceneId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    last_day: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    player_name: Option<String>,
    world: World,
    /// A list, because players show open scenes in this order, and JSON objects
    /// have none.
    scenes: Vec<BundledScene>,
}

#[derive(Serialize, Deserialize)]
struct BundledScene {
    id: SceneId,
    #[serde(flatten)]
    scene: Scene,
}

/// Renders a project as a bundle. The author's notes, the map and what is only
/// for the web page stay behind.
pub fn render(project: &Project) -> String {
    let mut world = project.world.clone();
    macro_rules! drop_notes {
        ($($field:ident),*) => {
            $(world.$field.iter_mut().for_each(|entry| entry.notes.clear());)*
        };
    }
    drop_notes!(chapters, quests, npcs, items, factions, stats, areas, flags);
    let scenes = project.scenes.iter().map(|(id, scene)| BundledScene {
        id: id.clone(),
        scene: Scene {
            notes: String::new(),
            picture: None,
            ..scene.clone()
        },
    });
    let bundle = Bundle {
        continuit: BUNDLE_VERSION,
        name: project.settings.name.clone(),
        start: project.settings.start.clone(),
        last_day: project.settings.last_day,
        player_name: project.settings.player_name.clone(),
        world,
        scenes: scenes.collect(),
    };
    let mut text = serde_json::to_string_pretty(&bundle).expect("a project is always valid JSON");
    text.push('\n');
    text
}

/// Puts a bundle back together as a project, without notes or a map. Returns
/// nothing for a file that is not a bundle, or one of a newer version.
pub fn read(text: &[u8]) -> Option<Project> {
    let bundle: Bundle = serde_json::from_slice(text).ok()?;
    if bundle.continuit > BUNDLE_VERSION {
        return None;
    }
    let mut project = Project::new(bundle.name);
    project.settings.start = bundle.start;
    project.settings.last_day = bundle.last_day;
    project.settings.player_name = bundle.player_name;
    project.world = bundle.world;
    let scenes = bundle.scenes.into_iter();
    project.scenes = scenes.map(|s| (s.id, s.scene)).collect();
    Some(project)
}

/// Whether a file is a story bundle, of any version.
pub fn is_bundle(text: &[u8]) -> bool {
    #[derive(serde::Deserialize)]
    struct Head {
        #[serde(rename = "continuit")]
        _continuit: u32,
    }
    let text = text.strip_prefix(b"\xef\xbb\xbf").unwrap_or(text);
    serde_json::from_slice::<Head>(text).is_ok()
}

/// Writes a bundle in one go, so that a game never finds half a story.
pub fn write(path: &Path, project: &Project) -> io::Result<()> {
    crate::store::write(path, &render(project))
}
