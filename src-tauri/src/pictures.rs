//! The pictures in a project's `pictures` folder.
//!
//! The interface makes them small enough first. Nothing here ever changes or
//! deletes one, so that undo and older versions of the story keep working.

use crate::packed::unpack;
use crate::projects::{Failure, OpenProject};
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use continuit_core::id::PictureFile;
use continuit_core::model::Project;
use serde::Deserialize;
use std::collections::BTreeMap;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use tauri::State;
use tauri::ipc::Request;

const FOLDER: &str = "pictures";

/// Far more than the interface makes of a picture.
const LARGEST: usize = 30_000_000;

#[derive(Deserialize)]
struct Add {
    /// As in `save_project`.
    path: PathBuf,
    /// What the file was called where it came from.
    name: String,
    /// As a data URL.
    picture: String,
}

/// Copies a picture into the project. Returns what its file is called there.
#[tauri::command(async)]
pub fn add_picture(open: State<OpenProject>, request: Request) -> Result<PictureFile, Failure> {
    let Add {
        path,
        name,
        picture,
    } = unpack(&request).map_err(Failure::new)?;
    open.check(&path)?;
    add(&path, &name, &picture)
}

/// Reads a picture as a data URL. Gives nothing when it is gone.
#[tauri::command(async)]
pub fn read_picture(
    open: State<OpenProject>,
    path: PathBuf,
    file: PictureFile,
) -> Result<Option<String>, Failure> {
    open.check(&path)?;
    read(&path, &file)
}

fn add(project: &Path, name: &str, picture: &str) -> Result<PictureFile, Failure> {
    let unknown = || Failure::new("This is not a picture that web pages can show.");
    let (kind, data) = picture
        .strip_prefix("data:image/")
        .and_then(|rest| rest.split_once(";base64,"))
        .ok_or_else(unknown)?;
    let bytes = BASE64_STANDARD.decode(data).map_err(|_| unknown())?;
    let extension = match kind {
        "png" if bytes.starts_with(b"\x89PNG") => "png",
        "jpeg" if bytes.starts_with(b"\xff\xd8") => "jpg",
        "webp" if bytes.get(8..12) == Some(b"WEBP") => "webp",
        "gif" if bytes.starts_with(b"GIF8") => "gif",
        _ => return Err(unknown()),
    };
    if bytes.len() > LARGEST {
        return Err(Failure::new("This picture is too large."));
    }

    let folder = project.join(FOLDER);
    let failed = |error| Failure::new(format!("Could not save the picture: {error}"));
    fs::create_dir_all(&folder).map_err(failed)?;
    let base = plain_name(name);
    for number in 1.. {
        let file = match number {
            1 => format!("{base}.{extension}"),
            _ => format!("{base}-{number}.{extension}"),
        };
        let place = folder.join(&file);
        match fs::read(&place) {
            // The same picture again needs no second copy.
            Ok(there) if there != bytes => continue,
            Ok(_) => {}
            Err(error) if error.kind() == ErrorKind::NotFound => {
                fs::write(&place, &bytes).map_err(failed)?;
            }
            Err(error) => return Err(failed(error)),
        }
        return file.try_into().map_err(Failure::new);
    }
    unreachable!("there is always another number")
}

/// Keeps what every system allows in a file name, so projects can be shared.
fn plain_name(name: &str) -> String {
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    let mut plain = String::new();
    for c in stem.chars().map(|c| c.to_ascii_lowercase()) {
        if c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' {
            plain.push(c);
        } else if !plain.is_empty() && !plain.ends_with('-') {
            plain.push('-');
        }
        if plain.len() == 40 {
            break;
        }
    }
    let plain = plain.trim_end_matches('-');
    // Windows keeps some short names, such as "con", for itself.
    if plain.len() < 5 {
        format!("picture-{plain}").trim_end_matches('-').to_owned()
    } else {
        plain.to_owned()
    }
}

fn read(project: &Path, file: &PictureFile) -> Result<Option<String>, Failure> {
    match fs::read(project.join(FOLDER).join(file.as_str())) {
        Ok(bytes) => Ok(Some(format!(
            "data:{};base64,{}",
            file.mime(),
            BASE64_STANDARD.encode(bytes)
        ))),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(Failure::new(format!(
            "Could not read the picture {}: {error}",
            file.as_str()
        ))),
    }
}

/// Every picture that a web page of the story shows, as data URLs.
pub fn all(folder: &Path, project: &Project) -> Result<BTreeMap<PictureFile, String>, Failure> {
    let cover = project.settings.page.cover.iter();
    let scenes = project.scenes.values().filter_map(|s| s.picture.as_ref());
    let mut found = BTreeMap::new();
    for picture in cover.chain(scenes) {
        if found.contains_key(&picture.file) {
            continue;
        }
        let data = read(folder, &picture.file)?.ok_or_else(|| {
            Failure::new(format!(
                "The picture {} is gone from the project's pictures folder. Put it back, or choose another.",
                picture.file.as_str()
            ))
        })?;
        found.insert(picture.file.clone(), data);
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(content: &str) -> String {
        let bytes = [b"\x89PNG", content.as_bytes()].concat();
        format!("data:image/png;base64,{}", BASE64_STANDARD.encode(bytes))
    }

    #[test]
    fn pictures_are_kept_beside_each_other() {
        let dir = tempfile::tempdir().unwrap();
        let add = |name: &str, picture: &str| {
            add(dir.path(), name, picture).map(|file| file.as_str().to_owned())
        };
        assert_eq!(add("Old Map (2).PNG", &png("a")).unwrap(), "old-map-2.png");
        assert_eq!(add("old map 2.png", &png("b")).unwrap(), "old-map-2-2.png");
        assert_eq!(add("old map 2.png", &png("a")).unwrap(), "old-map-2.png");
        assert_eq!(add("con.png", &png("a")).unwrap(), "picture-con.png");
        assert_eq!(add("地図.png", &png("a")).unwrap(), "picture.png");
        assert_eq!(add("../../up.png", &png("a")).unwrap(), "picture-up.png");
        for bad in [
            "",
            "data:image/svg+xml;base64,PHN2Zz4=",
            "data:image/png;base64,PHN2Zz4=",
            "data:image/png;base64,?",
        ] {
            assert!(add("bad.png", bad).is_err(), "{bad}");
        }

        let file = PictureFile::try_from("old-map-2.png".to_owned()).unwrap();
        assert_eq!(read(dir.path(), &file).unwrap(), Some(png("a")));
        let gone = PictureFile::try_from("gone.png".to_owned()).unwrap();
        assert_eq!(read(dir.path(), &gone).unwrap(), None);
    }
}
