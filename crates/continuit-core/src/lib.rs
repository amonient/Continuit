//! Story format, story logic and continuity checks.
//!
//! This crate knows nothing about the desktop app, so the checker, the
//! simulator and the tests all run the same rules.

pub mod bundle;
pub mod checks;
pub mod deep;
pub mod id;
pub mod model;
pub mod numbers;
pub mod page;
pub mod play;
pub mod report;
pub mod simulator;
pub mod store;
pub mod story;
pub mod text;
pub mod variety;

use serde::Serialize;

/// Identifies the running story engine to the user interface.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineInfo {
    pub version: &'static str,
}

pub fn engine_info() -> EngineInfo {
    EngineInfo {
        version: env!("CARGO_PKG_VERSION"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn engine_info_has_the_shape_the_interface_expects() {
        let json = serde_json::to_value(engine_info()).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "version": env!("CARGO_PKG_VERSION") })
        );
    }
}
