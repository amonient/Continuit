//! What happens when something in Continuit itself goes wrong, which Rust calls
//! a panic.
//!
//! The engine only works things out, so what it was asked gets an error for an
//! answer and the story can still be written and saved. Anywhere else, nobody
//! knows what was left half done, and the app says so and closes.

use std::cell::Cell;
use std::panic::{self, AssertUnwindSafe};
use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

#[cfg(panic = "abort")]
compile_error!("A fault in the engine would close the app, and the story with it.");

thread_local! {
    static IS_CAUGHT: Cell<bool> = const { Cell::new(false) };
}

/// Asks the engine something, and gives an error when that goes wrong.
pub fn caught<T>(ask: impl FnOnce() -> T) -> Result<T, String> {
    let before = IS_CAUGHT.replace(true);
    // The engine gets the story to read, and changes nothing that stays.
    let answer = panic::catch_unwind(AssertUnwindSafe(ask));
    IS_CAUGHT.set(before);
    answer.map_err(|_| "The story engine ran into a fault of its own.".into())
}

/// Says so before the app closes because of a fault that nothing catches.
pub fn watch(app: AppHandle) {
    let main = std::thread::current().id();
    let usual = panic::take_hook();
    panic::set_hook(Box::new(move |fault| {
        usual(fault);
        if IS_CAUGHT.get() {
            return;
        }
        // The main thread shows the message, so there is none when the fault is there.
        if std::thread::current().id() != main {
            let text = format!(
                "Something went wrong in Continuit, and it has to close. \
                 Your story is as it was last saved.\n\n{fault}"
            );
            app.dialog()
                .message(text)
                .title("Continuit")
                .kind(MessageDialogKind::Error)
                .blocking_show();
        }
        std::process::exit(1);
    }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_fault_in_the_engine_is_an_error() {
        assert_eq!(caught(|| 1), Ok(1));
        assert!(!IS_CAUGHT.get());
        let none: Option<u8> = "none".parse().ok();
        let failed = caught(|| {
            assert!(IS_CAUGHT.get());
            none.expect("this is what the test is about")
        });
        assert!(failed.unwrap_err().contains("story engine"));
        assert!(!IS_CAUGHT.get());
        assert_eq!(caught(|| 2), Ok(2));
    }
}
