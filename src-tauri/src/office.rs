//! Word and Excel files. Both are zip files with XML in them, which the
//! interface writes. Here they are put together.

use serde::Deserialize;

/// A file inside the file.
#[derive(Deserialize)]
pub struct Part {
    pub name: String,
    pub text: String,
}

/// In a file from Continuit, this stands there as it is. Word and Excel put
/// their own names in its place and pack it, so it also tells when someone has
/// worked on the file.
const MARK: &[u8] = b"<Application>Continuit</Application>";

/// Whether a file is an export that nobody has changed since.
pub fn is_export(file: &[u8]) -> bool {
    file.starts_with(b"PK") && file.windows(MARK.len()).any(|part| part == MARK)
}

/// Puts files together in a zip file, without making them smaller.
pub fn zip(parts: &[Part]) -> Vec<u8> {
    let mut file = Vec::new();
    let mut list = Vec::new();
    for Part { name, text } in parts {
        let start = size(file.len());
        let mut about = Vec::new();
        // Version 2.0, names in UTF-8, not packed, and from 1 January 1980.
        for number in [20u16, 1 << 11, 0, 0, (1 << 5) | 1] {
            about.extend(number.to_le_bytes());
        }
        about.extend(checksum(text.as_bytes()).to_le_bytes());
        about.extend(size(text.len()).to_le_bytes());
        about.extend(size(text.len()).to_le_bytes());
        about.extend((name.len() as u16).to_le_bytes());
        about.extend(0u16.to_le_bytes());

        file.extend(b"PK\x03\x04");
        file.extend(&about);
        file.extend(name.as_bytes());
        file.extend(text.as_bytes());

        list.extend(b"PK\x01\x02");
        list.extend(20u16.to_le_bytes());
        list.extend(&about);
        // No comment, on the first disk, and nothing special about it.
        list.extend([0; 10]);
        list.extend(start.to_le_bytes());
        list.extend(name.as_bytes());
    }
    let (at, count) = (size(file.len()), parts.len() as u16);
    file.extend(&list);
    file.extend(b"PK\x05\x06\0\0\0\0");
    file.extend(count.to_le_bytes());
    file.extend(count.to_le_bytes());
    file.extend(size(list.len()).to_le_bytes());
    file.extend(at.to_le_bytes());
    file.extend([0; 2]);
    file
}

fn size(length: usize) -> u32 {
    u32::try_from(length).expect("a script is far smaller than 4 GB")
}

/// The CRC-32 that zip files use.
fn checksum(bytes: &[u8]) -> u32 {
    let table: [u32; 256] = std::array::from_fn(|index| {
        (0..8).fold(index as u32, |value, _| {
            (value >> 1) ^ (0xedb8_8320 * (value & 1))
        })
    });
    !bytes.iter().fold(!0, |sum, &byte| {
        (sum >> 8) ^ table[usize::from(sum as u8 ^ byte)]
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_checksum_is_the_usual_one() {
        assert_eq!(checksum(b"123456789"), 0xcbf4_3926);
        assert_eq!(checksum(b""), 0);
    }

    #[test]
    fn only_untouched_exports_are_recognised() {
        let part = |text: &str| Part {
            name: "docProps/app.xml".into(),
            text: text.into(),
        };
        let ours = "<Properties><Application>Continuit</Application></Properties>";
        assert!(is_export(&zip(&[part("first"), part(ours)])));
        let word = "<Properties><Application>Microsoft Office Word</Application></Properties>";
        assert!(!is_export(&zip(&[part(word)])));
        assert!(!is_export(ours.as_bytes()));
        assert!(!is_export(b""));
    }
}
