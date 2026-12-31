use tauri::AppHandle;
use uuid::Uuid;

use crate::models::catalog::RuntimeItem;
use crate::models::hardware::HardwareInfo;
use crate::models::history::HistoryEntry;
use crate::models::job::{JobBatchResult, JobKind, JobStatus};
use crate::services::{hardware_service, job_emitter, snapshot_store, winget_service};

#[tauri::command]
pub async fn get_detected_hardware() -> Result<HardwareInfo, String> {
    hardware_service::detect_hardware().await
}

#[tauri::command]
pub async fn run_runtimes(
    app: AppHandle,
    runtimes: Vec<RuntimeItem>,
) -> Result<JobBatchResult, String> {
    if runtimes.is_empty() {
        return Err("Bạn chưa chọn thư viện hệ thống nào.".to_string());
    }

    let job_id = Uuid::new_v4().to_string();
    for item in &runtimes {
        job_emitter::emit_pending(
            &app,
            &job_id,
            &item.id,
            &item.name,
            JobKind::Runtime,
            "Đang chờ cài đặt thư viện...",
        );
    }

    let mut results = Vec::with_capacity(runtimes.len());
    let mut succeeded = 0usize;
    let mut failed = 0usize;
    let mut warnings = 0usize;

    for item in &runtimes {
        let item_result = winget_service::install_single_runtime(&app, &job_id, item).await;
        match item_result.status {
            JobStatus::Success => succeeded += 1,
            JobStatus::Warning => warnings += 1,
            JobStatus::Error => failed += 1,
            _ => {}
        }

        let _ = snapshot_store::append_history(HistoryEntry {
            id: String::new(),
            timestamp: String::new(),
            kind: JobKind::Runtime,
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
