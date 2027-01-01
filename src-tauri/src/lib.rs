pub mod commands;
pub mod models;
pub mod services;

use tauri::Manager;

fn apply_native_vibrancy(window: &tauri::WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        // Try Acrylic first with a deep obsidian tint (Windows 10/11 SWCA uses RGBA;
        // Windows 11 22H2+ maps to DWMSBT_TRANSIENTWINDOW), then fall back to dark Mica.
        if window_vibrancy::apply_acrylic(window, Some((8, 9, 12, 165))).is_err() {
            let _ = window_vibrancy::apply_mica(window, Some(true));
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = window;
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(services::vault_service::VaultState::new())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                apply_native_vibrancy(&window);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::preflight_cmd::get_config,
            commands::preflight_cmd::check_preflight,
            commands::preflight_cmd::install_winget,
            commands::catalog_cmd::fetch_catalog,
            commands::apps_cmd::get_installed_apps_status,
            commands::apps_cmd::run_app_installs,
            commands::tweaks_cmd::get_tweak_states,
            commands::tweaks_cmd::run_tweaks,
            commands::tweaks_cmd::revert_tweak,
            commands::runtimes_cmd::get_detected_hardware,
            commands::runtimes_cmd::run_runtimes,
            commands::tools_cmd::run_tool,
            commands::history_cmd::get_history,
            commands::history_cmd::create_restore_point,
            commands::preset_cmd::export_preset,
            commands::preset_cmd::import_preset,
            commands::vault_cmd::vault_get_status,
            commands::vault_cmd::vault_try_restore_session,
            commands::vault_cmd::vault_login,
            commands::vault_cmd::vault_logout,
            commands::vault_cmd::vault_list_accounts,
            commands::vault_cmd::vault_refresh_totps,
            commands::vault_cmd::vault_create_account,
            commands::vault_cmd::vault_update_account,
            commands::vault_cmd::vault_delete_account,
            commands::vault_cmd::vault_restore_account,
            commands::vault_cmd::vault_mark_checked,
            commands::vault_cmd::vault_get_account_qr,
            commands::vault_cmd::vault_list_spaces,
            commands::vault_cmd::vault_create_space,
            commands::vault_cmd::vault_delete_space,
            commands::vault_cmd::vault_generate_password,
            commands::vault_cmd::vault_parse_otpauth,
            commands::vault_cmd::vault_build_otpauth_uri,
            commands::vault_cmd::vault_export_archive,
            commands::vault_cmd::vault_decrypt_archive,
            commands::vault_cmd::vault_import_accounts,
        ])
        .run(tauri::generate_context!())
        .expect("error while running WinKit application");
}
