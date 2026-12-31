//! Values in what the author writes, such as `{itm_coins}`.
//!
//! The engine only needs to know which values a text shows. Putting them in,
//! and `*italic*` and `**bold**`, is up to whatever shows the text. The rules
//! are in `docs/story-format.md`.

use crate::id::*;
use std::fmt;

/// Something in braces.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Shown {
    /// The player's name.
    Player,
    Day,
    Item(ItemId),
    Stat(StatId),
    Faction(FactionId),
    /// Not anything a story can show, so it is shown as it is written.
    Unknown(String),
}

/// Everything in braces, in order. A backslash before one makes it plain text.
pub fn shown(text: &str) -> Vec<Shown> {
    let mut found = Vec::new();
    let mut rest = text;
    while let Some(at) = rest.find(['\\', '{']) {
        let (is_escape, after) = (rest.as_bytes()[at] == b'\\', &rest[at + 1..]);
        rest = after;
        if is_escape {
            rest = after.strip_prefix(['*', '{']).unwrap_or(after);
            continue;
        }
        // Another brace first means that this one was never closed.
        let Some(end) = after.find(['{', '}', '\n']) else {
            break;
        };
        if after.as_bytes()[end] == b'}' && end > 0 {
            found.push(read(&after[..end]));
            rest = &after[end + 1..];
        }
    }
    found
}

/// A text that shows the same values and says nothing else.
pub fn only_shown(text: &str) -> String {
    shown(text)
        .iter()
        .map(|shown| format!("{{{shown}}}"))
        .collect()
}

impl fmt::Display for Shown {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Shown::Player => f.write_str("player"),
            Shown::Day => f.write_str("day"),
            Shown::Item(id) => id.fmt(f),
            Shown::Stat(id) => id.fmt(f),
            Shown::Faction(id) => id.fmt(f),
            Shown::Unknown(name) => f.write_str(name),
        }
    }
}

fn read(name: &str) -> Shown {
    match name {
        "player" => Shown::Player,
        "day" => Shown::Day,
        _ => name
            .parse()
            .map(Shown::Item)
            .or_else(|_| name.parse().map(Shown::Stat))
            .or_else(|_| name.parse().map(Shown::Faction))
            .unwrap_or_else(|_| Shown::Unknown(name.into())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_what_a_text_shows() {
        let text = r"{player}, day {day}: {itm_a} of \{itm_b}, {stt_c}{fac_d} { {Gold} {} {flg_x";
        assert_eq!(
            shown(text),
            [
                Shown::Player,
                Shown::Day,
                Shown::Item("itm_a".parse().unwrap()),
                Shown::Stat("stt_c".parse().unwrap()),
                Shown::Faction("fac_d".parse().unwrap()),
                Shown::Unknown("Gold".into()),
            ]
        );
        assert_eq!(shown("é\\"), []);
        assert_eq!(shown("{never closed\n}"), []);
    }

    /// The interface and the Unity player are held to the same list.
    #[test]
    fn agrees_with_what_shows_the_text() {
        let list = include_str!("../tests/fixtures/text.json");
        let list: serde_json::Value = serde_json::from_str(list).unwrap();
        for case in list["texts"].as_array().unwrap() {
            let text = case["text"].as_str().unwrap();
            let names: Vec<_> = shown(text).iter().map(Shown::to_string).collect();
            assert_eq!(serde_json::json!(names), case["shows"], "{text}");
            assert_eq!(shown(&only_shown(text)), shown(text), "{text}");
        }
    }
}
