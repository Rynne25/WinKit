use crate::models::config::{AppConfig, PreflightReport};
use crate::models::job::ActionResult;
use crate::services::{config_service, preflight_service, winget_service};

#[tauri::command]
pub fn get_config() -> Result<AppConfig, String> {
    config_service::load_config()
}

#[tauri::command]
pub async fn check_preflight() -> Result<PreflightReport, String> {
    let config = config_service::load_config()?;
    Ok(preflight_service::run_preflight(&config).await)
}

#[tauri::command]
pub async fn install_winget(app: tauri::AppHandle) -> Result<ActionResult, String> {
    winget_service::install_winget(&app).await
}
