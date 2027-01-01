//! Permanent IDs.
//!
//! An ID is a short prefix naming its kind, then letters, digits, `_` or `-`:
//! `scn_7k2m9x4qwz`. Names can change freely because nothing refers to them.
//! IDs are lowercase because scene IDs are also file names, and Windows treats
//! `A.json` and `a.json` as the same file.

use serde::{Deserialize, Serialize};
use std::fmt;

const RANDOM_LENGTH: usize = 10;
const MAX_LENGTH: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InvalidId {
    value: String,
    prefix: &'static str,
}

impl fmt::Display for InvalidId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "\"{}\" is not a valid ID here: expected \"{}\" followed by lowercase letters, digits, _ or -, up to {MAX_LENGTH} characters",
            self.value, self.prefix
        )
    }
}

impl std::error::Error for InvalidId {}

fn is_valid(value: &str, prefix: &str) -> bool {
    value.len() <= MAX_LENGTH
        && value.strip_prefix(prefix).is_some_and(|rest| {
            !rest.is_empty()
                && rest
                    .bytes()
                    .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'_' | b'-'))
        })
}

fn random(prefix: &str) -> String {
    let mut id = String::from(prefix);
    id.extend((0..RANDOM_LENGTH).map(|_| fastrand::char('a'..='z')));
    id
}

macro_rules! ids {
    ($($(#[$doc:meta])* $name:ident = $prefix:literal;)*) => {$(
        $(#[$doc])*
        #[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
        #[serde(try_from = "String", into = "String")]
        pub struct $name(String);

        impl $name {
            /// Makes a new ID that is, for practical purposes, never repeated.
            pub fn random() -> Self {
                Self(random($prefix))
            }

            pub fn as_str(&self) -> &str {
                &self.0
            }
        }

        impl TryFrom<String> for $name {
            type Error = InvalidId;

            fn try_from(value: String) -> Result<Self, InvalidId> {
                if is_valid(&value, $prefix) {
                    Ok(Self(value))
                } else {
                    Err(InvalidId { value, prefix: $prefix })
                }
            }
        }

        impl std::str::FromStr for $name {
            type Err = InvalidId;

            fn from_str(value: &str) -> Result<Self, InvalidId> {
                value.to_owned().try_into()
            }
        }

        impl From<$name> for String {
            fn from(id: $name) -> String {
                id.0
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str(&self.0)
            }
        }
    )*};
}

ids! {
    SceneId = "scn_";
    /// A block in a scene. Dialogue is translated and voiced by this ID.
    BlockId = "blk_";
    /// One answer in a choice block.
    OptionId = "opt_";
    /// One route in a check block.
    BranchId = "brn_";
    /// One way that a chance block can go.
    OutcomeId = "out_";
    ChapterId = "chp_";
    QuestId = "qst_";
    StageId = "stg_";
    NpcId = "npc_";
    ItemId = "itm_";
    FactionId = "fac_";
    StatId = "stt_";
    AreaId = "are_";
    FlagId = "flg_";
    RuleId = "rul_";
    WordingId = "wrd_";
    /// What the player typed, for the story to show.
    AnswerId = "ans_";
    TagId = "tag_";
    /// On the map, for the author only.
    StickyNoteId = "stk_";
    /// What a wording says in one situation.
    CaseId = "cas_";
    /// What a reader wrote about the story.
    NoteId = "not_";
}

macro_rules! files {
    ($($(#[$doc:meta])* $name:ident, $what:literal: $($end:literal = $mime:literal),*;)*) => {$(
        $(#[$doc])*
        #[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
        #[serde(try_from = "String", into = "String")]
        pub struct $name(String);

        impl $name {
            /// The endings it can have, and what a web page calls each.
            const KINDS: &[(&str, &str)] = &[$(($end, $mime)),*];

            pub fn as_str(&self) -> &str {
                &self.0
            }

            pub fn mime(&self) -> &'static str {
                let kind = Self::KINDS.iter().find(|(end, _)| self.0.ends_with(end));
                kind.expect("checked when it was made").1
            }
        }

        impl TryFrom<String> for $name {
            type Error = String;

            fn try_from(value: String) -> Result<Self, String> {
                let stem = Self::KINDS
                    .iter()
                    .find_map(|(end, _)| value.strip_suffix(end));
                if stem.is_some_and(|stem| is_valid(stem, "")) {
                    Ok(Self(value))
                } else {
                    let ends: Vec<_> = Self::KINDS.iter().map(|(end, _)| *end).collect();
                    Err(format!(
                        "\"{value}\" is not a valid {}: expected lowercase letters, digits, _ or -, and then one of {}",
                        $what,
                        ends.join(" ")
                    ))
                }
            }
        }

        impl From<$name> for String {
            fn from(file: $name) -> String {
                file.0
            }
        }
    )*};
}

// Projects come from other people too, so these names can never lead out of
// the folder that the files are in.
files! {
    /// The name of a picture.
    PictureFile, "picture":
        ".png" = "image/png",
        ".jpg" = "image/jpeg",
        ".jpeg" = "image/jpeg",
        ".webp" = "image/webp",
        ".gif" = "image/gif";
    /// The name of a sound or a piece of music.
    SoundFile, "sound":
        ".mp3" = "audio/mpeg",
        ".m4a" = "audio/mp4",
        ".ogg" = "audio/ogg",
        ".wav" = "audio/wav";
}

/// A language such as `fr`, `pt-BR` or `zh-Hans`. It is also a file name, so
/// there is only one way to write each.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Language(String);

impl Language {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for Language {
    type Error = String;

    fn try_from(value: String) -> Result<Self, String> {
        let is = |part: &str, lengths: &[usize], all: fn(&u8) -> bool| {
            lengths.contains(&part.len()) && part.as_bytes().iter().all(all)
        };
        let is_script = |part: &str| {
            part.len() == 4
                && part.as_bytes()[0].is_ascii_uppercase()
                && part.as_bytes()[1..].iter().all(u8::is_ascii_lowercase)
        };
        let is_region = |part: &str| {
            is(part, &[2], u8::is_ascii_uppercase) || is(part, &[3], u8::is_ascii_digit)
        };
        let mut parts = value.split('-').peekable();
        // Windows has other uses for files with these names.
        let is_known = parts.next().is_some_and(|part| {
            is(part, &[2, 3], u8::is_ascii_lowercase)
                && !["aux", "con", "nul", "prn"].contains(&part)
        });
        parts.next_if(|part| is_script(part));
        parts.next_if(|part| is_region(part));
        if is_known && parts.next().is_none() {
            Ok(Self(value))
        } else {
            Err(format!(
                "\"{value}\" is not a valid language: expected a code such as fr, pt-BR or zh-Hans"
            ))
        }
    }
}

impl std::str::FromStr for Language {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, String> {
        value.to_owned().try_into()
    }
}

impl From<Language> for String {
    fn from(language: Language) -> String {
        language.0
    }
}

impl fmt::Display for Language {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn random_ids_are_valid_and_distinct() {
        let ids: std::collections::HashSet<_> = (0..1000).map(|_| SceneId::random()).collect();
        assert_eq!(ids.len(), 1000);
        for id in ids {
            assert_eq!(id.as_str().parse(), Ok(id));
        }
    }

    #[test]
    fn rejects_ids_that_are_the_wrong_kind_or_unsafe_as_file_names() {
        let too_long = format!("scn_{}", "a".repeat(61));
        for bad in [
            "", "scn_", "npc_mara", "scn_A", "scn_../x", "scn_a b", "scn_é", &too_long,
        ] {
            assert!(bad.parse::<SceneId>().is_err(), "accepted {bad:?}");
        }
    }

    #[test]
    fn a_language_is_written_in_one_way() {
        for good in ["fr", "fil", "pt-BR", "es-419", "zh-Hans", "sr-Latn-RS"] {
            assert_eq!(good.parse::<Language>().unwrap().as_str(), good);
        }
        for bad in [
            "",
            "f",
            "FR",
            "pt-br",
            "zh-hans",
            "fr-",
            "fr-FR-Latn",
            "con",
            "../fr",
            "fr/a",
            "é",
            "french",
        ] {
            assert!(bad.parse::<Language>().is_err(), "accepted {bad:?}");
        }
    }

    #[test]
    fn a_picture_cannot_be_outside_its_folder() {
        let picture = PictureFile::try_from("old-map_2.jpg".to_owned()).unwrap();
        assert_eq!(picture.mime(), "image/jpeg");
        for bad in [
            "../map.jpg",
            "a/b.png",
            "a\\b.png",
            ".png",
            "map.svg",
            "c:.png",
            "a.b.png",
        ] {
            assert!(PictureFile::try_from(bad.to_owned()).is_err(), "{bad}");
        }
    }
}
