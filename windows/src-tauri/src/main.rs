// TableServe Windows — Tauri 2 shell.
// The app itself is the React frontend in ../src; it talks to the TableServe
// cloud over HTTPS/HTTP (same REST API as the web app). Rust here only hosts
// the webview and opens external links (e.g. the e-receipt / cloud URL).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("error while running TableServe");
}
