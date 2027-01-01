use tauri::AppHandle;
use uuid::Uuid;

use crate::models::catalog::ToolItem;
use crate::models::history::HistoryEntry;
use crate::models::job::{JobKind, JobStatus, ToolResult};
use crate::services::{job_emitter, snapshot_store, tools_service};

fn record_tool_history(item_id: &str, item_name: &str, result: &Result<ToolResult, String>) {
    match result {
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
                item_id: item_id.to_string(),
                item_name: item_name.to_string(),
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
                item_id: item_id.to_string(),
                item_name: item_name.to_string(),
                status: JobStatus::Error,
                message: format!("Không thể hoàn tất '{item_name}'."),
                can_revert: false,
                reverted: false,
                technical_detail: Some(err.clone()),
            });
        }
    }
}

fn finalize_direct_tool(
    app: &AppHandle,
    job_id: &str,
    item_id: &str,
    item_name: &str,
    result: &Result<ToolResult, String>,
) {
    match result {
        Ok(res) => {
            let status = if res.success {
                JobStatus::Success
            } else {
                JobStatus::Warning
            };
            job_emitter::emit_done(
                app,
                job_id,
                item_id,
                item_name,
                JobKind::Tool,
                status,
                &res.message,
                None,
            );
        }
        Err(err) => {
            job_emitter::emit_done(
                app,
                job_id,
                item_id,
                item_name,
                JobKind::Tool,
                JobStatus::Error,
                format!("Không thể hoàn tất {item_name}."),
                Some(err.clone()),
            );
        }
    }
    record_tool_history(item_id, item_name, result);
}

#[tauri::command]
pub async fn run_tool(
    app: AppHandle,
    tool: ToolItem,
    target_path: Option<String>,
) -> Result<ToolResult, String> {
    let job_id = Uuid::new_v4().to_string();
    let result = tools_service::run_tool(&app, &job_id, &tool, target_path).await;
    record_tool_history(&tool.id, &tool.name, &result);
    result
}

#[tauri::command]
pub async fn activate_windows(app: AppHandle) -> Result<ToolResult, String> {
    let job_id = Uuid::new_v4().to_string();
    let item_id = "activate-windows";
    let item_name = "Kích hoạt bản quyền Windows";
    let result =
        crate::services::activation_service::activate_os(&app, &job_id, item_id, item_name).await;
    finalize_direct_tool(&app, &job_id, item_id, item_name, &result);
    result
}

#[tauri::command]
pub async fn activate_office(app: AppHandle) -> Result<ToolResult, String> {
    let job_id = Uuid::new_v4().to_string();
    let item_id = "activate-office";
    let item_name = "Kích hoạt bản quyền Office";
    let result = crate::services::activation_service::activate_office_suite(
        &app,
        &job_id,
        item_id,
        item_name,
    )
    .await;
    finalize_direct_tool(&app, &job_id, item_id, item_name, &result);
    result
}

#[tauri::command]
pub async fn check_activation_status(app: AppHandle) -> Result<ToolResult, String> {
    let job_id = Uuid::new_v4().to_string();
    let item_id = "check-activation-status";
    let item_name = "Kiểm tra trạng thái kích hoạt";
    let result = crate::services::activation_service::check_all_activation_status(
        &app,
        &job_id,
        item_id,
        item_name,
    )
    .await;
    finalize_direct_tool(&app, &job_id, item_id, item_name, &result);
    result
}
