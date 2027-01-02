//! The pictures and sounds in a project's folders for them.
//!
//! The interface makes pictures small enough first. Nothing here ever changes
//! or deletes a file, so that undo and older versions of the story keep working.

use crate::packed::unpack;
use crate::projects::{Failure, OpenProject};
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use continuit_core::id::{PictureFile, SoundFile};
use continuit_core::model::{Music, Project};
use continuit_core::page::{self, Files};
use continuit_core::store;
use serde::Deserialize;
use std::collections::BTreeSet;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use tauri::State;
use tauri::ipc::Request;

const PICTURES: &str = "pictures";
const SOUNDS: &str = "sounds";

/// Far more than the interface makes of a picture, unless it moves. Those are
/// kept as they are.
const LARGEST: usize = 30_000_000;
/// Ten minutes of good music. More would make a page that is hard to send.
const LARGEST_SOUND: usize = 20_000_000;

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
    read(&path, PICTURES, file.as_str(), file.mime())
}

#[derive(Deserialize)]
struct AddSound {
    /// As in [`Add`].
    path: PathBuf,
    name: String,
    /// In base64, without what the system takes it for.
    sound: String,
}

/// Copies a sound into the project. Returns what its file is called there.
#[tauri::command(async)]
pub fn add_sound(open: State<OpenProject>, request: Request) -> Result<SoundFile, Failure> {
    let AddSound { path, name, sound } = unpack(&request).map_err(Failure::new)?;
    open.check(&path)?;
    add_sound_to(&path, &name, &sound)
}

/// Reads a sound as a data URL. Gives nothing when it is gone.
#[tauri::command(async)]
pub fn read_sound(
    open: State<OpenProject>,
    path: PathBuf,
    file: SoundFile,
) -> Result<Option<String>, Failure> {
    open.check(&path)?;
    read(&path, SOUNDS, file.as_str(), file.mime())
}

fn add_sound_to(project: &Path, name: &str, sound: &str) -> Result<SoundFile, Failure> {
    let unknown = || {
        Failure::new(
            "This is not a sound that web pages can play. Use an MP3, M4A, OGG or WAV file.",
        )
    };
    let bytes = BASE64_STANDARD.decode(sound).map_err(|_| unknown())?;
    let extension = match &bytes[..] {
        [b'I', b'D', b'3', ..] => "mp3",
        // The start of a piece of MP3. In the same place, AAC has no layer.
        [0xff, second, ..] if second & 0xe0 == 0xe0 && second & 0x06 != 0 => "mp3",
        [b'O', b'g', b'g', b'S', ..] => "ogg",
        [
            b'R',
            b'I',
            b'F',
            b'F',
            _,
            _,
            _,
            _,
            b'W',
            b'A',
            b'V',
            b'E',
            ..,
        ] => "wav",
        [_, _, _, _, b'f', b't', b'y', b'p', ..] => "m4a",
        _ => return Err(unknown()),
    };
    if bytes.len() > LARGEST_SOUND {
        return Err(Failure::new(
            "This sound is too large to send in a web page. Save it as an MP3 first, or make it shorter.",
        ));
    }
    put(
        project,
        SOUNDS,
        &plain_name(name, "sound"),
        extension,
        &bytes,
    )?
    .try_into()
    .map_err(Failure::new)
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
        return Err(Failure::new(
            "This picture is too large to send in a web page. Make it smaller first.",
        ));
    }
    put(
        project,
        PICTURES,
        &plain_name(name, "picture"),
        extension,
        &bytes,
    )?
    .try_into()
    .map_err(Failure::new)
}

/// Puts a file beside those that are there. Returns what it is called.
fn put(
    project: &Path,
    folder: &str,
    base: &str,
    extension: &str,
    bytes: &[u8],
) -> Result<String, Failure> {
    let folder = project.join(folder);
    let failed = |error| Failure::new(format!("Could not save the file: {error}"));
    fs::create_dir_all(&folder).map_err(failed)?;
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
                fs::write(&place, bytes).map_err(failed)?;
            }
            Err(error) => return Err(failed(error)),
        }
        return Ok(file);
    }
    unreachable!("there is always another number")
}

/// Keeps what every system allows in a file name, so projects can be shared.
fn plain_name(name: &str, usual: &str) -> String {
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
        format!("{usual}-{plain}").trim_end_matches('-').to_owned()
    } else {
        plain.to_owned()
    }
}

fn read(project: &Path, folder: &str, file: &str, mime: &str) -> Result<Option<String>, Failure> {
    match fs::read(project.join(folder).join(file)) {
        Ok(bytes) => Ok(Some(format!(
            "data:{mime};base64,{}",
            BASE64_STANDARD.encode(bytes)
        ))),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(cannot_read(folder, file, &error)),
    }
}

fn gone(folder: &str, file: &str) -> Failure {
    Failure::new(format!(
        "{file} is gone from the project's {folder} folder. Put it back, or choose another."
    ))
}

fn cannot_read(folder: &str, file: &str, error: &io::Error) -> Failure {
    Failure::new(format!(
        "Could not read {file} in the project's {folder} folder: {error}"
    ))
}

/// Everything that a web page of the story shows and plays.
pub fn all(project: &Path, story: &Project) -> Result<Files, Failure> {
    let needed = |folder: &str, file: &str, mime: &str| {
        read(project, folder, file, mime)?.ok_or_else(|| gone(folder, file))
    };
    let mut files = Files::default();
    let cover = story.settings.page.cover.iter();
    let scenes = story.scenes.values();
    let shown = scenes.clone().filter_map(|s| s.picture.as_ref());
    let npcs = story.world.npcs.iter();
    let portraits = npcs.clone().filter_map(|n| n.portrait.as_ref());
    let moods = npcs.flat_map(|n| &n.moods).map(|mood| &mood.file);
    let pictures = cover.chain(shown).chain(portraits);
    for file in pictures.map(|picture| &picture.file).chain(moods) {
        if !files.pictures.contains_key(file) {
            let data = needed(PICTURES, file.as_str(), file.mime())?;
            files.pictures.insert(file.clone(), data);
        }
    }
    for file in sounds(story) {
        let data = needed(SOUNDS, file.as_str(), file.mime())?;
        files.sounds.insert(file.clone(), data);
    }
    Ok(files)
}

/// Everything that a story plays, each once.
fn sounds(story: &Project) -> BTreeSet<&SoundFile> {
    let scenes = story.scenes.values();
    let music = scenes.filter_map(|scene| match &scene.music {
        Some(Music::File(file)) => Some(file),
        _ => None,
    });
    music
        .chain(page::lines(story).map(|(_, file)| file))
        .collect()
}

/// Puts what a story plays in a folder of a game. Nothing is written when one
/// is gone, or when there is another file by its name.
pub fn copy_sounds(project: &Path, story: &Project, to: &Path) -> Result<(), Failure> {
    let mut missing = Vec::new();
    for file in sounds(story) {
        let name = file.as_str();
        let bytes = fs::read(project.join(SOUNDS).join(name)).map_err(|error| {
            if error.kind() == ErrorKind::NotFound {
                gone(SOUNDS, name)
            } else {
                cannot_read(SOUNDS, name, &error)
            }
        })?;
        let place = to.join(name);
        match fs::read(&place) {
            Ok(there) if there == bytes => {}
            Ok(_) => {
                return Err(Failure::new(format!(
                    "{} is not the same as {name} in your project. Move it away, and export again.",
                    place.display()
                )));
            }
            Err(error) if error.kind() == ErrorKind::NotFound => missing.push((place, bytes)),
            Err(error) => {
                return Err(Failure::new(format!(
                    "Could not read {}: {error}",
                    place.display()
                )));
            }
        }
    }
    for (place, bytes) in missing {
        store::write(&place, &bytes).map_err(|error| {
            Failure::new(format!("Could not write {}: {error}", place.display()))
        })?;
    }
    Ok(())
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
        assert_eq!(
            read(dir.path(), PICTURES, file.as_str(), file.mime()).unwrap(),
            Some(png("a"))
        );
        let gone = PictureFile::try_from("gone.png".to_owned()).unwrap();
        assert_eq!(
            read(dir.path(), PICTURES, gone.as_str(), gone.mime()).unwrap(),
            None
        );
    }

    #[test]
    fn sounds_are_told_by_what_is_in_them() {
        let dir = tempfile::tempdir().unwrap();
        let add = |name: &str, bytes: &[u8]| {
            add_sound_to(dir.path(), name, &BASE64_STANDARD.encode(bytes))
                .map(|file| file.as_str().to_owned())
        };
        assert_eq!(
            add("Night Rain.wav", b"ID3 rain").unwrap(),
            "night-rain.mp3"
        );
        assert_eq!(add("a.mp3", b"\xff\xfb\x90").unwrap(), "sound-a.mp3");
        assert_eq!(add("theme.ogg", b"OggS").unwrap(), "theme.ogg");
        assert_eq!(add("theme.wav", b"RIFF1234WAVE").unwrap(), "theme.wav");
        assert_eq!(add("theme.m4a", b"1234ftypM4A ").unwrap(), "theme.m4a");
        for bad in [&b""[..], b"<svg>", b"RIFF1234WEBP", b"\xff\xf1\x50"] {
            assert!(add("bad.mp3", bad).is_err(), "{bad:?}");
        }
        let long = [&b"ID3"[..], &vec![0; LARGEST_SOUND]].concat();
        assert!(
            add("long.mp3", &long)
                .unwrap_err()
                .message()
                .contains("too large")
        );

        let mut story = Project::new("x");
        let mut scene = continuit_core::model::Scene::new("");
        scene.music = Some(Music::File("theme.ogg".to_owned().try_into().unwrap()));
        story.scenes.insert("scn_a".parse().unwrap(), scene);
        let files = all(dir.path(), &story).unwrap();
        let (file, data) = files.sounds.first_key_value().unwrap();
        assert_eq!(
            (file.as_str(), &data[..]),
            ("theme.ogg", "data:audio/ogg;base64,T2dnUw==")
        );
        fs::remove_file(dir.path().join("sounds/theme.ogg")).unwrap();
        let failure = all(dir.path(), &story).unwrap_err();
        assert!(failure.message().contains("theme.ogg is gone"));
    }
}
