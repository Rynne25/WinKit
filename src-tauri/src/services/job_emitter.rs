use tauri::{AppHandle, Emitter};

use crate::models::job::{JobKind, JobProgressEvent, JobStatus};

pub const JOB_PROGRESS_EVENT: &str = "job-progress";

#[allow(clippy::too_many_arguments)]
pub fn emit_progress(
    app: &AppHandle,
    job_id: &str,
    item_id: &str,
    item_name: &str,
    kind: JobKind,
    status: JobStatus,
    percent: u8,
    message: impl Into<String>,
    error: Option<String>,
) {
    let payload = JobProgressEvent {
        job_id: job_id.to_string(),
        item_id: item_id.to_string(),
        item_name: item_name.to_string(),
        kind,
        status,
        percent: percent.min(100),
        message: message.into(),
        error,
    };

    let _ = app.emit(JOB_PROGRESS_EVENT, payload);
}

pub fn emit_pending(
    app: &AppHandle,
    job_id: &str,
    item_id: &str,
    item_name: &str,
    kind: JobKind,
    message: impl Into<String>,
) {
    emit_progress(
        app,
        job_id,
        item_id,
        item_name,
        kind,
        JobStatus::Pending,
        0,
        message,
        None,
    );
}

pub fn emit_running(
    app: &AppHandle,
    job_id: &str,
    item_id: &str,
    item_name: &str,
    kind: JobKind,
    percent: u8,
    message: impl Into<String>,
) {
    emit_progress(
        app,
        job_id,
        item_id,
        item_name,
        kind,
        JobStatus::Running,
        percent,
        message,
        None,
    );
}

#[allow(clippy::too_many_arguments)]
pub fn emit_done(
    app: &AppHandle,
    job_id: &str,
    item_id: &str,
    item_name: &str,
    kind: JobKind,
    status: JobStatus,
    message: impl Into<String>,
    error: Option<String>,
) {
    emit_progress(
        app,
        job_id,
        item_id,
        item_name,
        kind,
        status,
        100,
        message,
        error,
    );
}
