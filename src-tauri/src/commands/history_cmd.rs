use crate::models::history::HistoryEntry;
use crate::models::job::{ActionResult, JobKind, JobStatus};
use crate::services::{restore_point_service, snapshot_store};

#[tauri::command]
pub fn get_history() -> Result<Vec<HistoryEntry>, String> {
    snapshot_store::load_history()
}

#[tauri::command]
pub async fn create_restore_point(description: Option<String>) -> Result<ActionResult, String> {
    let result = restore_point_service::create_restore_point(description).await?;

    let _ = snapshot_store::append_history(HistoryEntry {
        id: String::new(),
        timestamp: String::new(),
        kind: JobKind::Restore,
        item_id: "restore-point".to_string(),
        item_name: "Điểm khôi phục hệ thống".to_string(),
        status: if result.success {
            JobStatus::Success
        } else {
            JobStatus::Warning
        },
        message: result.message.clone(),
        can_revert: false,
        reverted: false,
        technical_detail: result.detail.clone(),
    });

    Ok(result)
}
