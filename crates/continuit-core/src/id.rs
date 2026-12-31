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
    ChapterId = "chp_";
    QuestId = "qst_";
    StageId = "stg_";
    NpcId = "npc_";
    ItemId = "itm_";
    FactionId = "fac_";
    StatId = "stt_";
    AreaId = "are_";
    FlagId = "flg_";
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
}
