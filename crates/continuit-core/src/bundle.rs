//! The story in one file, for a game to play.
//!
//! `docs/story-bundle.md` describes the file. It holds what the project does,
//! in the same words, without what is only for the author.

use crate::id::{Language, SceneId};
use crate::model::*;
use serde::ser::SerializeStruct;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::io;
use std::path::Path;

/// Goes up when a player made for the last version could get a bundle wrong.
pub const BUNDLE_VERSION: u32 = 6;
/// What a story needs without anything that counts, without typed answers, without wordings either, and
/// without chance and visits either, so that older players can still play it.
const WITHOUT_COUNTS: u32 = 5;
const WITHOUT_TYPED: u32 = 4;
const WITHOUT_WORDINGS: u32 = 3;
const SIMPLER: u32 = 2;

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
    #[serde(skip_serializing_if = "Option::is_none")]
    language: Option<Language>,
    #[serde(serialize_with = "without_rules")]
    world: World,
    /// A list, because players show open scenes in this order, and JSON objects
    /// have none.
    scenes: Vec<BundledScene>,
    /// Each text by its key, for each language besides the story's own.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    translations: BTreeMap<Language, BTreeMap<String, String>>,
}

/// A game has no use for the author's rules and tags, and an older player none for an
/// empty list of wordings or answers.
fn without_rules<S: serde::Serializer>(world: &World, to: S) -> Result<S::Ok, S::Error> {
    macro_rules! write {
        ($($field:ident),*) => {{
            let mut out = to.serialize_struct("World", 10)?;
            $(out.serialize_field(stringify!($field), &world.$field)?;)*
            if !world.wordings.is_empty() {
                out.serialize_field("wordings", &world.wordings)?;
            }
            if !world.answers.is_empty() {
                out.serialize_field("answers", &world.answers)?;
            }
            out.end()
        }};
    }
    write!(chapters, quests, npcs, items, factions, stats, areas, flags)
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
    drop_notes!(
        chapters, quests, npcs, items, factions, stats, areas, flags, wordings, answers
    );
    for npc in &mut world.npcs {
        npc.portrait = None;
        npc.moods.clear();
    }
    world.items.iter_mut().for_each(|item| item.hidden = false);
    world.stats.iter_mut().for_each(|stat| stat.hidden = false);
    (world.factions.iter_mut()).for_each(|faction| faction.hidden = false);
    let scenes = project.scenes.iter().map(|(id, scene)| {
        let mut scene = Scene {
            notes: String::new(),
            tags: Vec::new(),
            picture: None,
            music: None,
            ..scene.clone()
        };
        for block in &mut scene.blocks {
            if let Block::Dialogue { sound, .. } = block {
                *sound = None;
            }
        }
        BundledScene {
            id: id.clone(),
            scene,
        }
    });
    let translations = project.translations.iter().map(|(language, translation)| {
        let texts = translation.texts.iter();
        let texts = texts.map(|(key, text)| (key.clone(), text.to.clone()));
        (language.clone(), texts.collect())
    });
    let is_simple = project.scenes.values().all(|scene| {
        let goes_back = |to: &Destination| *to == Destination::Return;
        scene.next != Next::Return
            && !scene.blocks.iter().any(|block| match block {
                Block::Chance { .. } | Block::Visit { .. } => true,
                Block::Choice { options, .. } => options.iter().any(|o| goes_back(&o.to)),
                Block::Check {
                    branches,
                    otherwise,
                    ..
                } => goes_back(otherwise) || branches.iter().any(|b| goes_back(&b.to)),
                Block::Dialogue { .. } | Block::Trigger { .. } => false,
            })
    });
    let mut blocks = project.scenes.values().flat_map(|scene| &scene.blocks);
    let is_typed = blocks.any(|block| matches!(block, Block::Choice { typed: true, .. }));
    let world_played = World {
        rules: Vec::new(),
        ..world.clone()
    };
    let bundle = Bundle {
        continuit: if counts(&json!({"world": world_played, "scenes": project.scenes})) {
            // An older player would offer the same option again, and not know the
            // condition.
            BUNDLE_VERSION
        } else if is_typed || !world.answers.is_empty() {
            // An older player would show the answers as options, and the IDs of
            // those that are remembered.
            WITHOUT_COUNTS
        } else if !world.wordings.is_empty() {
            WITHOUT_TYPED
        } else if is_simple {
            SIMPLER
        } else {
            WITHOUT_WORDINGS
        },
        name: project.settings.name.clone(),
        start: project.settings.start.clone(),
        last_day: project.settings.last_day,
        player_name: project.settings.player_name.clone(),
        language: project.settings.language.clone(),
        world,
        scenes: scenes.collect(),
        translations: translations.collect(),
    };
    let mut text = serde_json::to_string_pretty(&bundle).expect("a project is always valid JSON");
    text.push('\n');
    text
}

/// Whether there is an option that goes away, or a condition that asks how often
/// something happened, anywhere in a story.
fn counts(story: &Value) -> bool {
    match story {
        Value::Object(fields) => {
            fields.get("once") == Some(&Value::Bool(true))
                || fields.get("type").is_some_and(|t| t == "timesPlayed")
                || fields.values().any(counts)
        }
        Value::Array(list) => list.iter().any(counts),
        _ => false,
    }
}

/// Puts a bundle back together as a project, without notes, a map or
/// translations, which are up to whatever shows the text. Returns nothing for a file that is not a bundle, or one of a newer version.
pub fn read(text: &[u8]) -> Option<Project> {
    let bundle: Bundle = serde_json::from_slice(without_mark(text)).ok()?;
    if bundle.continuit > BUNDLE_VERSION {
        return None;
    }
    let mut project = Project::new(bundle.name);
    project.settings.start = bundle.start;
    project.settings.last_day = bundle.last_day;
    project.settings.player_name = bundle.player_name;
    project.settings.language = bundle.language;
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
    serde_json::from_slice::<Head>(without_mark(text)).is_ok()
}

/// Some editors put a mark at the start of a file that says how it is encoded.
fn without_mark(text: &[u8]) -> &[u8] {
    text.strip_prefix(b"\xef\xbb\xbf").unwrap_or(text)
}

/// Writes a bundle in one go, so that a game never finds half a story.
pub fn write(path: &Path, project: &Project) -> io::Result<()> {
    crate::store::write(path, render(project).as_bytes())
}
