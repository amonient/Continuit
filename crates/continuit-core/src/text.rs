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
    /// Words that depend on what happened, with values of their own.
    Wording(WordingId),
    /// What the player typed.
    Answer(AnswerId),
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

/// How many words there are in a text. Chinese and Japanese have no spaces
/// between theirs, so each character counts as one, as in Word.
pub fn words(text: &str) -> usize {
    let mut count = 0;
    let mut is_inside = false;
    for c in text.chars() {
        if matches!(c, '\u{3040}'..='\u{30ff}' | '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}' | '\u{f900}'..='\u{faff}' | '\u{20000}'..='\u{3ffff}')
        {
            count += 1;
            is_inside = false;
        } else if c.is_whitespace() {
            is_inside = false;
        } else if !is_inside && c.is_alphanumeric() {
            count += 1;
            is_inside = true;
        }
    }
    count
}

impl fmt::Display for Shown {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Shown::Player => f.write_str("player"),
            Shown::Day => f.write_str("day"),
            Shown::Item(id) => id.fmt(f),
            Shown::Stat(id) => id.fmt(f),
            Shown::Faction(id) => id.fmt(f),
            Shown::Wording(id) => id.fmt(f),
            Shown::Answer(id) => id.fmt(f),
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
            .or_else(|_| name.parse().map(Shown::Wording))
            .or_else(|_| name.parse().map(Shown::Answer))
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

    /// The interface and the players are held to the same list.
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
