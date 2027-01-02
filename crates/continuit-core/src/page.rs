//! The story as a web page that plays itself.
//!
//! The page is made in `src/page`, with the engine already in it. What is left
//! to do here is to put the story in.

use crate::bundle;
use crate::id::{BlockId, NpcId, PictureFile, SceneId, SoundFile};
use crate::model::{Block, Mood, Music, PageLook, Picture, Project};
use serde::Serialize;
use std::collections::BTreeMap;
use std::io;
use std::path::Path;

const TITLE: &str = "<!-- title -->";
const LOOK: &str = "<!-- look -->";
const STORY: &str = "<!-- story -->";
/// Marks the pages that come from here.
const MARK: &str = r#"<meta name="generator" content="Continuit""#;

/// What the page needs to know besides the story.
#[derive(Serialize)]
struct Look<'a> {
    #[serde(flatten)]
    page: &'a PageLook,
    /// What each scene shows when it begins.
    scenes: BTreeMap<&'a SceneId, &'a Picture>,
    /// Who says something, beside what they say.
    portraits: BTreeMap<&'a NpcId, &'a Picture>,
    /// What they look like instead when they feel something.
    moods: BTreeMap<&'a NpcId, &'a [Mood]>,
    /// What each scene sounds like from its beginning.
    music: BTreeMap<&'a SceneId, &'a Music>,
    /// What is played with each line.
    lines: BTreeMap<&'a BlockId, &'a SoundFile>,
    /// The items, stats and factions that readers are not to see.
    hidden: Vec<&'a str>,
    #[serde(flatten)]
    files: &'a Files,
}

/// What a web page has in it besides words: each file once, as a data URL.
#[derive(Debug, Default, Serialize)]
pub struct Files {
    pub pictures: BTreeMap<PictureFile, String>,
    pub sounds: BTreeMap<SoundFile, String>,
}

/// The sounds of the lines in a project.
pub fn lines(project: &Project) -> impl Iterator<Item = (&BlockId, &SoundFile)> {
    let blocks = project.scenes.values().flat_map(|scene| &scene.blocks);
    blocks.filter_map(|block| match block {
        Block::Dialogue { id, sound, .. } => Some((id, sound.as_ref()?)),
        _ => None,
    })
}

/// Fills in an empty page. Returns nothing when it is not one. `files` are
/// those that the story uses.
pub fn render(page: &str, project: &Project, files: &Files) -> Option<String> {
    let (head, rest) = page.split_once(TITLE)?;
    let (first, rest) = rest.split_once(LOOK)?;
    let (second, tail) = rest.split_once(STORY)?;
    if !is_page(page.as_bytes()) {
        return None;
    }
    let title = project
        .settings
        .name
        .replace('&', "&amp;")
        .replace('<', "&lt;");
    let scenes = project.scenes.iter();
    let world = &project.world;
    let items = world.items.iter().filter(|item| item.hidden);
    let stats = world.stats.iter().filter(|stat| stat.hidden);
    let factions = world.factions.iter().filter(|faction| faction.hidden);
    let look = Look {
        page: &project.settings.page,
        scenes: scenes
            .clone()
            .filter_map(|(id, scene)| Some((id, scene.picture.as_ref()?)))
            .collect(),
        portraits: (world.npcs.iter())
            .filter_map(|npc| Some((&npc.id, npc.portrait.as_ref()?)))
            .collect(),
        moods: (world.npcs.iter())
            .filter(|npc| !npc.moods.is_empty())
            .map(|npc| (&npc.id, npc.moods.as_slice()))
            .collect(),
        music: scenes
            .filter_map(|(id, scene)| Some((id, scene.music.as_ref()?)))
            .collect(),
        lines: lines(project).collect(),
        hidden: (items.map(|item| item.id.as_str()))
            .chain(stats.map(|stat| stat.id.as_str()))
            .chain(factions.map(|faction| faction.id.as_str()))
            .collect(),
        files,
    };
    let look = serde_json::to_string(&look).expect("a look is always valid JSON");
    // In JSON, "<" is only ever inside a text. Without it, no line of dialogue
    // can end the element that the story is in.
    let safe = |json: String| json.replace('<', "\\u003c");
    let (look, story) = (safe(look), safe(bundle::render(&without_extras(project))));
    Some([head, &title, first, &look, second, &story, tail].concat())
}

/// Details are for the author and for games. On a page nobody sees them, except
/// for whoever looks inside the file. What the page plays is in its look.
fn without_extras(project: &Project) -> Project {
    let mut project = project.clone();
    let world = &mut project.world;
    macro_rules! clear {
        ($($field:ident),*) => {
            $(world.$field.iter_mut().for_each(|entry| entry.details.clear());)*
        };
    }
    clear!(chapters, quests, npcs, items, factions, stats, areas, flags);
    for scene in project.scenes.values_mut() {
        scene.details.clear();
        scene.music = None;
        for block in &mut scene.blocks {
            if let Block::Dialogue { sound, .. } = block {
                *sound = None;
            }
        }
    }
    project
}

/// Whether a file is a page that was exported before, by any version.
pub fn is_page(text: &[u8]) -> bool {
    let start = &text[..text.len().min(1000)];
    String::from_utf8_lossy(start).contains(MARK)
}

/// Writes a page in one go, so that nobody is sent half a story.
pub fn write(path: &Path, page: &str) -> io::Result<()> {
    crate::store::write(path, page.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::id::SceneId;
    use crate::model::{Detail, Scene};

    const EMPTY: &str = r#"<meta name="generator" content="Continuit" /><title><!-- title --></title><p><!-- look --></p><script><!-- story --></script>"#;

    #[test]
    fn nothing_in_a_story_can_break_out_of_the_page() {
        let mut project = Project::new("</title> <!-- story --> & more");
        let mut scene = Scene::new("</script><script>alert(1)</script>");
        scene.notes = "secret".into();
        scene.details.push(Detail {
            name: "Twist".into(),
            text: "secret".into(),
        });
        project.scenes.insert(SceneId::random(), scene);
        let page = render(EMPTY, &project, &Files::default()).unwrap();
        assert_eq!(page.matches("</script>").count(), 1);
        assert_eq!(page.matches("</title>").count(), 1);
        assert!(!page.contains("secret"));
        assert!(is_page(page.as_bytes()));

        // The story comes out as it went in.
        let story = page.split_once("<script>").unwrap().1;
        let story = story.strip_suffix("</script>").unwrap();
        let back = bundle::read(story.as_bytes()).unwrap();
        assert_eq!(back.settings.name, project.settings.name);
        let name = &back.scenes.values().next().unwrap().name;
        assert_eq!(name, "</script><script>alert(1)</script>");
    }

    #[test]
    fn pictures_and_sounds_go_with_what_they_show() {
        let file = PictureFile::try_from("bell.png".to_owned()).unwrap();
        let picture = Picture {
            file: file.clone(),
            description: "A </p> bell".into(),
        };
        let mut project = Project::new("x");
        project.settings.page.cover = Some(picture.clone());
        let mut scene = Scene::new("");
        project.world.npcs = serde_json::from_str(
            r#"[{"id": "npc_a", "name": "A", "moods": [{"emotion": "sad", "file": "sad.png"}]}]"#,
        )
        .unwrap();
        project.world.npcs[0].portrait = Some(picture.clone());
        scene.picture = Some(picture);
        let rain = SoundFile::try_from("rain.mp3".to_owned()).unwrap();
        scene.music = Some(Music::File(rain.clone()));
        let line = r#"{"type": "dialogue", "id": "blk_a", "speaker": "narrator", "text": "", "sound": "rain.mp3"}"#;
        scene.blocks.push(serde_json::from_str(line).unwrap());
        project.scenes.insert("scn_a".parse().unwrap(), scene);
        let mut quiet = Scene::new("");
        quiet.music = Some(Music::Silence);
        project.scenes.insert("scn_b".parse().unwrap(), quiet);
        let files = Files {
            pictures: BTreeMap::from([(file, "data:image/png;base64,AAAA".into())]),
            sounds: BTreeMap::from([(rain, "data:audio/mpeg;base64,BBBB".into())]),
        };
        let page = render(EMPTY, &project, &files).unwrap();
        // Twice where it is heard, and once as a file.
        assert_eq!(page.matches("rain.mp3").count(), 3);
        assert_eq!(page.matches("</p>").count(), 1);
        assert_eq!(page.matches("AAAA").count(), 1);
        let look = page
            .split_once("<p>")
            .unwrap()
            .1
            .split_once("</p>")
            .unwrap();
        let look: serde_json::Value = serde_json::from_str(look.0).unwrap();
        assert_eq!(look["cover"], look["scenes"]["scn_a"]);
        assert_eq!(look["cover"], look["portraits"]["npc_a"]);
        assert_eq!(look["moods"]["npc_a"][0]["file"], "sad.png");
        let bundle = bundle::render(&project);
        assert!(!bundle.contains("bell.png") && !bundle.contains("sad.png"));
        assert_eq!(bundle.matches("rain.mp3").count(), 2);
        assert_eq!(look["cover"]["description"], "A </p> bell");
        assert_eq!(look["pictures"]["bell.png"], "data:image/png;base64,AAAA");
        assert_eq!(look["music"]["scn_a"]["file"], "rain.mp3");
        assert_eq!(look["music"]["scn_b"], "silence");
        assert_eq!(look["lines"]["blk_a"], "rain.mp3");
        assert_eq!(look["sounds"]["rain.mp3"], "data:audio/mpeg;base64,BBBB");
    }

    #[test]
    fn the_page_knows_what_to_hide() {
        let mut project = Project::new("x");
        project.world.items = serde_json::from_str(
            r#"[{"id": "itm_a", "name": "A", "max": 1, "hidden": true}, {"id": "itm_b", "name": "B", "max": 1}]"#,
        )
        .unwrap();
        project.world.stats = serde_json::from_str(
            r#"[{"id": "stt_a", "name": "A", "min": 0, "start": 0, "max": 1, "hidden": true}]"#,
        )
        .unwrap();
        let page = render(EMPTY, &project, &Files::default()).unwrap();
        assert!(page.contains(r#""hidden":["itm_a","stt_a"]"#));
        // Games have other ways to show things.
        assert!(!bundle::render(&project).contains("hidden"));
    }

    #[test]
    fn other_pages_are_not_mistaken_for_ours() {
        assert!(!is_page(b"<!doctype html><title>Continuit</title>"));
        assert!(!is_page(b""));
        assert!(render("<title></title>", &Project::new("x"), &Files::default()).is_none());
    }
}
