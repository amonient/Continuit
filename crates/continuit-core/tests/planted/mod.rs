//! The samples, and the faults planted in copies of them.

#![allow(dead_code)]

use continuit_core::model::Project;
use continuit_core::store::Store;
use serde::Deserialize;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;

pub fn samples() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../samples")
}

pub fn files(root: &Path) -> Vec<String> {
    let mut files = vec!["continuit.json".into(), "layout.json".into()];
    for dir in ["scenes", "world"] {
        for entry in fs::read_dir(root.join(dir)).unwrap() {
            let name = entry.unwrap().file_name();
            files.push(format!("{dir}/{}", name.to_str().unwrap()));
        }
    }
    files
}

pub fn open(root: &Path) -> Project {
    match Store::open(root) {
        Ok((_, project)) => project,
        Err(error) => panic!("{}: {error}", root.display()),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Planted {
    pub id: String,
    pub why: String,
    pub edits: Vec<Edit>,
    pub expect: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Edit {
    pub file: String,
    /// A JSON pointer. Setting `/-` in a list adds to its end.
    pub at: String,
    pub set: Option<Value>,
    #[serde(default)]
    pub remove: bool,
}

pub fn planted(sample: &str) -> Vec<Planted> {
    let path = samples().join(format!("faults/{sample}.json"));
    serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
}

/// Copies a sample and makes the edits.
pub fn plant(sample: &str, edits: &[Edit]) -> TempDir {
    let from = samples().join(sample);
    let dir = tempfile::tempdir().unwrap();
    for file in files(&from) {
        let to = dir.path().join(&file);
        fs::create_dir_all(to.parent().unwrap()).unwrap();
        fs::copy(from.join(&file), to).unwrap();
    }
    for edit in edits {
        let path = dir.path().join(&edit.file);
        let mut json: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        let (parent, key) = edit.at.rsplit_once('/').unwrap();
        let parent = json.pointer_mut(parent).unwrap();
        let place = format!("{} {}", edit.file, edit.at);
        assert_ne!(edit.set.is_some(), edit.remove, "{place}");
        match (parent, &edit.set) {
            (Value::Object(map), Some(value)) => {
                map.insert(key.into(), value.clone());
            }
            (Value::Object(map), None) => {
                map.remove(key).expect(&place);
            }
            (Value::Array(list), Some(value)) if key == "-" => list.push(value.clone()),
            (Value::Array(list), Some(value)) => {
                list[key.parse::<usize>().unwrap()] = value.clone()
            }
            (Value::Array(list), None) => {
                list.remove(key.parse().unwrap());
            }
            _ => panic!("nothing to edit at {place}"),
        }
        fs::write(path, json.to_string()).unwrap();
    }
    dir
}
