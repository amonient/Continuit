mod checks;
mod extras;
mod office;
mod packed;
mod pictures;
mod projects;

use continuit_core::EngineInfo;
use tauri::{Manager, WindowEvent};

#[tauri::command]
fn engine_info() -> EngineInfo {
    continuit_core::engine_info()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(projects::OpenProject::default())
        .manage(checks::Checks::default())
        .on_window_event(|window, event| {
            // The guide does not stay behind on its own.
            if window.label() == "main" && matches!(event, WindowEvent::Destroyed) {
                window.app_handle().exit(0);
            }
        })
        .invoke_handler(tauri::generate_handler![
            engine_info,
            projects::create_project,
            projects::open_project,
            projects::save_project,
            projects::export_story,
            projects::export_page,
            projects::export_script,
            pictures::add_picture,
            pictures::read_picture,
            checks::check_story,
            checks::check_routes,
            checks::alert_route,
            checks::alert_replay,
            checks::play,
            checks::quest_effects,
            checks::stop_checks,
            extras::show_guide,
            extras::show_releases,
            extras::copy_sample,
            extras::game_without_player,
            extras::add_player
        ])
        .run(tauri::generate_context!())
        .expect("error while running Continuit");
}
