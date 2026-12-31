use crate::models::catalog::PresetItem;
use crate::models::job::ActionResult;
use crate::services::preset_service;

#[tauri::command]
pub fn export_preset(
    preset: PresetItem,
    output_path: Option<String>,
) -> Result<ActionResult, String> {
    preset_service::export_preset(preset, output_path)
}

#[tauri::command]
pub fn import_preset(
    raw_json: Option<String>,
    file_path: Option<String>,
) -> Result<PresetItem, String> {
    preset_service::import_preset(raw_json, file_path)
}
