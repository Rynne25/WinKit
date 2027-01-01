use std::collections::HashMap;

use tauri::AppHandle;
use uuid::Uuid;

use crate::models::catalog::AppItem;
use crate::models::history::HistoryEntry;
use crate::models::job::{JobBatchResult, JobKind, JobStatus};
use crate::services::{job_emitter, snapshot_store, winget_service};

#[tauri::command]
pub async fn get_installed_apps_status(
    apps: Vec<AppItem>,
) -> Result<HashMap<String, bool>, String> {
    if apps.is_empty() {
        return Ok(HashMap::new());
    }
    winget_service::get_installed_apps_status(&apps).await
}

#[tauri::command]
pub async fn run_app_installs(
    app: AppHandle,
    apps: Vec<AppItem>,
) -> Result<JobBatchResult, String> {
    if apps.is_empty() {
        return Err("Bạn chưa chọn phần mềm nào để cài đặt.".to_string());
    }

    let mut ordered_apps = apps;
    ordered_apps.sort_by_key(|item| {
        if crate::services::office_service::resolve_office_profile(item).is_some() {
            1u8
        } else {
            0u8
        }
    });

    let job_id = Uuid::new_v4().to_string();
    for item in &ordered_apps {
        job_emitter::emit_pending(
            &app,
            &job_id,
            &item.id,
            &item.name,
            JobKind::App,
            "Đang chờ đến lượt cài đặt...",
        );
    }

    let mut results = Vec::with_capacity(ordered_apps.len());
    let mut succeeded = 0usize;
    let mut failed = 0usize;
    let mut warnings = 0usize;

    for item in &ordered_apps {
        let item_result = winget_service::install_single_app(&app, &job_id, item).await;
        match item_result.status {
            JobStatus::Success => succeeded += 1,
            JobStatus::Warning => warnings += 1,
            JobStatus::Error => failed += 1,
            _ => {}
        }

        let _ = snapshot_store::append_history(HistoryEntry {
            id: String::new(),
            timestamp: String::new(),
            kind: JobKind::App,
            item_id: item_result.item_id.clone(),
            item_name: item_result.item_name.clone(),
            status: item_result.status.clone(),
            message: item_result.message.clone(),
            can_revert: false,
            reverted: false,
            technical_detail: item_result.error.clone(),
        });

        results.push(item_result);
    }

    Ok(JobBatchResult {
        job_id,
        succeeded,
        failed,
        warnings,
        results,
        restore_point_created: None,
        restore_point_message: None,
    })
}
