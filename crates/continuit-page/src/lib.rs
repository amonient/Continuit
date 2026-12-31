//! The story engine for exported web pages, compiled to WebAssembly.
//!
//! A page can only pass numbers, so texts go through memory: ask for [`room`],
//! write there, and call [`open`] or [`play`]. `src/page/engine.ts` does this.

use continuit_core::bundle;
use continuit_core::model::Project;
use continuit_core::simulator::{self, Playthrough};
use continuit_core::story::Story;
use std::cell::RefCell;

#[derive(Default)]
struct Page {
    story: Option<(Project, Story)>,
    /// What the page wrote.
    asked: Vec<u8>,
    answer: Vec<u8>,
}

thread_local! {
    static PAGE: RefCell<Page> = RefCell::default();
}

/// Where to write the next text, which is this many bytes long.
#[unsafe(no_mangle)]
pub extern "C" fn room(length: usize) -> *mut u8 {
    PAGE.with_borrow_mut(|page| {
        page.asked = vec![0; length];
        page.asked.as_mut_ptr()
    })
}

/// Takes a story bundle. Returns whether it can be played.
#[unsafe(no_mangle)]
pub extern "C" fn open() -> bool {
    PAGE.with_borrow_mut(|page| {
        page.story = bundle::read(&page.asked).map(|project| {
            let story = Story::new(&project);
            (project, story)
        });
        page.story.is_some()
    })
}

/// Takes a playthrough and plays it from the top. Returns the length of what
/// is then at [`answer`], or 0 when it makes no sense.
#[unsafe(no_mangle)]
pub extern "C" fn play() -> usize {
    PAGE.with_borrow_mut(|page| {
        page.answer.clear();
        if let Some((project, story)) = &page.story
            && let Ok(playthrough) = serde_json::from_slice::<Playthrough>(&page.asked)
        {
            let played = simulator::play(project, story, &playthrough);
            page.answer = serde_json::to_vec(&played).expect("a playthrough is valid JSON");
        }
        page.answer.len()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn answer() -> *const u8 {
    PAGE.with_borrow(|page| page.answer.as_ptr())
}
