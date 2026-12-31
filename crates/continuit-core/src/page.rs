//! The story as a web page that plays itself.
//!
//! The page is made in `src/page`, with the engine already in it. What is left
//! to do here is to put the story in.

use crate::bundle;
use crate::id::{PictureFile, SceneId};
use crate::model::{PageLook, Picture, Project};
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
    /// Each picture once, as a data URL.
    pictures: &'a BTreeMap<PictureFile, String>,
}

/// Fills in an empty page. Returns nothing when it is not one. `pictures` are
/// those that the story uses, as data URLs.
pub fn render(
    page: &str,
    project: &Project,
    pictures: &BTreeMap<PictureFile, String>,
) -> Option<String> {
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
    let look = Look {
        page: &project.settings.page,
        scenes: scenes
            .filter_map(|(id, scene)| Some((id, scene.picture.as_ref()?)))
            .collect(),
        pictures,
    };
    let look = serde_json::to_string(&look).expect("a look is always valid JSON");
    // In JSON, "<" is only ever inside a text. Without it, no line of dialogue
    // can end the element that the story is in.
    let safe = |json: String| json.replace('<', "\\u003c");
    let (look, story) = (safe(look), safe(bundle::render(project)));
    Some([head, &title, first, &look, second, &story, tail].concat())
}

/// Whether a file is a page that was exported before, by any version.
pub fn is_page(text: &[u8]) -> bool {
    let start = &text[..text.len().min(1000)];
    String::from_utf8_lossy(start).contains(MARK)
}

/// Writes a page in one go, so that nobody is sent half a story.
pub fn write(path: &Path, page: &str) -> io::Result<()> {
    crate::store::write(path, page)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::id::SceneId;
    use crate::model::Scene;

    const EMPTY: &str = r#"<meta name="generator" content="Continuit" /><title><!-- title --></title><p><!-- look --></p><script><!-- story --></script>"#;

    #[test]
    fn nothing_in_a_story_can_break_out_of_the_page() {
        let mut project = Project::new("</title> <!-- story --> & more");
        let mut scene = Scene::new("</script><script>alert(1)</script>");
        scene.notes = "secret".into();
        project.scenes.insert(SceneId::random(), scene);
        let page = render(EMPTY, &project, &BTreeMap::new()).unwrap();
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
    fn pictures_go_with_what_they_show() {
        let file = PictureFile::try_from("bell.png".to_owned()).unwrap();
        let picture = Picture {
            file: file.clone(),
            description: "A </p> bell".into(),
        };
        let mut project = Project::new("x");
        project.settings.page.cover = Some(picture.clone());
        let mut scene = Scene::new("");
        scene.picture = Some(picture);
        project.scenes.insert("scn_a".parse().unwrap(), scene);
        let pictures = BTreeMap::from([(file, "data:image/png;base64,AAAA".into())]);
        let page = render(EMPTY, &project, &pictures).unwrap();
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
        assert_eq!(look["cover"]["description"], "A </p> bell");
        assert_eq!(look["pictures"]["bell.png"], "data:image/png;base64,AAAA");
    }

    #[test]
    fn other_pages_are_not_mistaken_for_ours() {
        assert!(!is_page(b"<!doctype html><title>Continuit</title>"));
        assert!(!is_page(b""));
        assert!(render("<title></title>", &Project::new("x"), &BTreeMap::new()).is_none());
    }
}
