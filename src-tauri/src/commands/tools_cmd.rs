use tauri::AppHandle;
use uuid::Uuid;

use crate::models::catalog::ToolItem;
use crate::models::history::HistoryEntry;
use crate::models::job::{JobKind, JobStatus, ToolResult};
use crate::services::{snapshot_store, tools_service};

#[tauri::command]
pub async fn run_tool(
    app: AppHandle,
    tool: ToolItem,
    target_path: Option<String>,
) -> Result<ToolResult, String> {
    let job_id = Uuid::new_v4().to_string();
    let result = tools_service::run_tool(&app, &job_id, &tool, target_path).await;

    match &result {
        Ok(res) => {
            let status = if res.success {
                JobStatus::Success
            } else {
                JobStatus::Warning
            };
            let _ = snapshot_store::append_history(HistoryEntry {
                id: String::new(),
                timestamp: String::new(),
                kind: JobKind::Tool,
                item_id: tool.id.clone(),
                item_name: tool.name.clone(),
                status,
                message: res.message.clone(),
                can_revert: false,
                reverted: false,
                technical_detail: res.output_path.clone(),
            });
        }
        Err(err) => {
            let _ = snapshot_store::append_history(HistoryEntry {
                id: String::new(),
                timestamp: String::new(),
                kind: JobKind::Tool,
                item_id: tool.id.clone(),
                item_name: tool.name.clone(),
                status: JobStatus::Error,
                message: format!("Không thể hoàn tất '{}'.", tool.name),
                can_revert: false,
                reverted: false,
                technical_detail: Some(err.clone()),
            });
        }
    }

    result
}
