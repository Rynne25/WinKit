use std::collections::HashMap;

use tauri::AppHandle;
use uuid::Uuid;

use crate::models::catalog::TweakItem;
use crate::models::job::{ActionResult, JobBatchResult, JobKind, JobStatus};
use crate::services::{job_emitter, restore_point_service, tweak_service};

#[tauri::command]
pub async fn get_tweak_states(tweaks: Vec<TweakItem>) -> Result<HashMap<String, bool>, String> {
    if tweaks.is_empty() {
        return Ok(HashMap::new());
    }
    tweak_service::get_tweak_states(&tweaks).await
}

#[tauri::command]
pub async fn run_tweaks(
    app: AppHandle,
    tweaks: Vec<TweakItem>,
    create_restore_point: bool,
) -> Result<JobBatchResult, String> {
    if tweaks.is_empty() {
        return Err("Bạn chưa chọn mục tối ưu nào.".to_string());
    }

    let job_id = Uuid::new_v4().to_string();
    let mut restore_point_created = None;
    let mut restore_point_message = None;

    if create_restore_point {
        job_emitter::emit_running(
            &app,
            &job_id,
            "restore-point",
            "Điểm khôi phục hệ thống",
            JobKind::Restore,
            30,
            "Đang tạo điểm khôi phục hệ thống trước khi tối ưu...",
        );
        match restore_point_service::create_restore_point(Some(
            "WinKit - Trước khi tối ưu hệ thống".to_string(),
        ))
        .await
        {
            Ok(res) => {
                restore_point_created = Some(res.success);
                restore_point_message = Some(res.message.clone());
                let status = if res.success {
                    JobStatus::Success
                } else {
                    JobStatus::Warning
                };
                job_emitter::emit_done(
                    &app,
                    &job_id,
                    "restore-point",
                    "Điểm khôi phục hệ thống",
                    JobKind::Restore,
                    status,
                    &res.message,
                    res.detail,
                );
            }
            Err(err) => {
                restore_point_created = Some(false);
                restore_point_message = Some(err.clone());
                job_emitter::emit_done(
                    &app,
                    &job_id,
                    "restore-point",
                    "Điểm khôi phục hệ thống",
                    JobKind::Restore,
                    JobStatus::Warning,
                    "Chưa tạo được điểm khôi phục, vẫn tiếp tục lưu trạng thái hoàn tác từng mục.",
                    Some(err),
                );
            }
        }
    }

    for tweak in &tweaks {
        job_emitter::emit_pending(
            &app,
            &job_id,
            &tweak.id,
            &tweak.name,
            JobKind::Tweak,
            "Đang chờ áp dụng...",
        );
    }

    let mut results = Vec::with_capacity(tweaks.len());
    let mut succeeded = 0usize;
    let mut failed = 0usize;
    let mut warnings = 0usize;

    for tweak in &tweaks {
        let item_result = tweak_service::apply_single_tweak(&app, &job_id, tweak).await;
        match item_result.status {
            JobStatus::Success => succeeded += 1,
            JobStatus::Warning => warnings += 1,
            JobStatus::Error => failed += 1,
            _ => {}
        }
        results.push(item_result);
    }

    Ok(JobBatchResult {
        job_id,
        succeeded,
        failed,
        warnings,
        results,
        restore_point_created,
        restore_point_message,
    })
}

#[tauri::command]
pub async fn revert_tweak(app: AppHandle, tweak: TweakItem) -> Result<ActionResult, String> {
    let job_id = Uuid::new_v4().to_string();
    tweak_service::revert_single_tweak(&app, &job_id, &tweak).await
}
