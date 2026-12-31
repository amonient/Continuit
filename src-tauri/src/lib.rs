use continuit_core::EngineInfo;

#[tauri::command]
fn engine_info() -> EngineInfo {
    continuit_core::engine_info()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![engine_info])
        .run(tauri::generate_context!())
        .expect("error while running Continuit");
}
