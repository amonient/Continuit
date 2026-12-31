mod checks;
mod packed;
mod projects;

use continuit_core::EngineInfo;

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
        .invoke_handler(tauri::generate_handler![
            engine_info,
            projects::create_project,
            projects::open_project,
            projects::save_project,
            projects::export_story,
            checks::check_story,
            checks::check_routes,
            checks::alert_route,
            checks::alert_replay,
            checks::play,
            checks::quest_effects,
            checks::stop_checks
        ])
        .run(tauri::generate_context!())
        .expect("error while running Continuit");
}
