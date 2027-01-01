use std::collections::HashMap;
use std::time::Duration;

use chrono::Utc;
use tauri::AppHandle;
use tokio::process::Command;
use tokio::time::timeout;

use crate::models::catalog::{TweakItem, TweakKind};
use crate::models::history::{HistoryEntry, TweakSnapshot};
use crate::models::job::{ActionResult, JobItemResult, JobKind, JobStatus};
use crate::services::{job_emitter, registry_service, snapshot_store};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const CMD_TIMEOUT_SECS: u64 = 60;

pub async fn get_tweak_states(tweaks: &[TweakItem]) -> Result<HashMap<String, bool>, String> {
    let mut states = HashMap::with_capacity(tweaks.len());
    let mut appx_targets: Vec<(String, String)> = Vec::new();
    let mut service_targets: Vec<(String, String, String)> = Vec::new();
    let mut power_targets: Vec<(String, String)> = Vec::new();

    for tweak in tweaks {
        match tweak.kind {
            TweakKind::Registry => {
                states.insert(tweak.id.clone(), check_registry_applied(tweak).unwrap_or(false));
            }
            TweakKind::Appx => appx_targets.push((tweak.id.clone(), tweak.target.clone())),
            TweakKind::PowerPlan => power_targets.push((tweak.id.clone(), tweak.apply_value.clone())),
            TweakKind::Service => {
                service_targets.push((tweak.id.clone(), tweak.target.clone(), tweak.apply_value.clone()))
            }
        }
    }

    // Batch PowerShell queries into at most 1 spawn per kind so state refresh is fast & stutter-free.
    let appx_fut = async {
        let mut out = Vec::with_capacity(appx_targets.len());
        if appx_targets.is_empty() {
            return out;
        }
        let installed = list_installed_appx_names().await.ok();
        for (id, target) in appx_targets {
            let removed = installed
                .as_ref()
                .map(|names| {
                    let needle = target.to_ascii_lowercase();
                    !names.iter().any(|n| n.contains(&needle))
                })
                .unwrap_or(false);
            out.push((id, removed));
        }
        out
    };

    let power_fut = async {
        let mut out = Vec::with_capacity(power_targets.len());
        if power_targets.is_empty() {
            return out;
        }
        let active = get_active_power_plan().await.ok().flatten();
        for (id, guid) in power_targets {
            let is_active = active
                .as_deref()
                .map(|a| a.eq_ignore_ascii_case(guid.trim()))
                .unwrap_or(false);
            out.push((id, is_active));
        }
        out
    };

    let service_fut = async {
        let mut out = Vec::with_capacity(service_targets.len());
        if service_targets.is_empty() {
            return out;
        }
        let modes = list_service_start_modes(&service_targets).await.unwrap_or_default();
        for (id, name, expected) in service_targets {
            let matched = modes
                .get(&name.to_ascii_lowercase())
                .map(|actual| normalize_start_mode(actual) == normalize_start_mode(&expected))
                .unwrap_or(false);
            out.push((id, matched));
        }
        out
    };

    let (appx_res, power_res, service_res) = tokio::join!(appx_fut, power_fut, service_fut);
    for (id, val) in appx_res.into_iter().chain(power_res).chain(service_res) {
        states.insert(id, val);
    }
    Ok(states)
}

async fn list_installed_appx_names() -> Result<Vec<String>, String> {
    let stdout = run_ps_stdout(
        "Get-AppxPackage | ForEach-Object { $_.Name }",
    )
    .await?;
    Ok(stdout
        .lines()
        .map(|l| l.trim().to_ascii_lowercase())
        .filter(|l| !l.is_empty())
        .collect())
}

async fn list_service_start_modes(
    targets: &[(String, String, String)],
) -> Result<HashMap<String, String>, String> {
    let names_literal = targets
        .iter()
        .map(|(_, name, _)| format!("'{}'", name.replace('\'', "''")))
        .collect::<Vec<_>>()
        .join(",");
    let script = format!(
        "Get-Service -Name {names_literal} -ErrorAction SilentlyContinue | ForEach-Object {{ $_.Name + '=' + $_.StartType }}"
    );
    let stdout = run_ps_stdout(&script).await?;
    let mut map = HashMap::new();
    for line in stdout.lines() {
        if let Some((k, v)) = line.split_once('=') {
            map.insert(k.trim().to_ascii_lowercase(), v.trim().to_ascii_lowercase());
        }
    }
    Ok(map)
}

pub async fn apply_single_tweak(app: &AppHandle, job_id: &str, tweak: &TweakItem) -> JobItemResult {
    job_emitter::emit_running(app, job_id, &tweak.id, &tweak.name, JobKind::Tweak, 25, format!("Đang lưu trạng thái gốc cho {}...", tweak.name));

    if let Err(err) = capture_snapshot(tweak).await {
        let msg = format!("Không thể lưu điểm khôi phục cục bộ cho {}.", tweak.name);
        job_emitter::emit_done(app, job_id, &tweak.id, &tweak.name, JobKind::Tweak, JobStatus::Error, &msg, Some(err.clone()));
        return JobItemResult { item_id: tweak.id.clone(), item_name: tweak.name.clone(), status: JobStatus::Error, message: msg, error: Some(err) };
    }

    job_emitter::emit_running(app, job_id, &tweak.id, &tweak.name, JobKind::Tweak, 65, format!("Đang áp dụng {}...", tweak.name));
    let outcome = match tweak.kind {
        TweakKind::Registry => apply_registry_tweak(tweak),
        TweakKind::Appx => remove_appx_package(&tweak.target).await,
        TweakKind::PowerPlan => set_power_plan(&tweak.apply_value).await,
        TweakKind::Service => set_service_start_mode(&tweak.target, &tweak.apply_value).await,
    };

    match outcome {
        Ok((status, msg, detail)) => {
            record_history(tweak, status.clone(), &msg, true, false, detail);
            job_emitter::emit_done(app, job_id, &tweak.id, &tweak.name, JobKind::Tweak, status.clone(), &msg, None);
            JobItemResult { item_id: tweak.id.clone(), item_name: tweak.name.clone(), status, message: msg, error: None }
        }
        Err(err) => {
            let msg = if (err.contains("os error 5") || err.contains("Access is denied"))
                && tweak.target.to_ascii_lowercase().contains("taskbarda")
            {
                "Mục 'Ẩn nút tiện ích' đang bị Windows 11 (UCPD) khóa ghi trực tiếp. Hãy tắt/bật trong Settings → Personalization → Taskbar.".to_string()
            } else {
                format!("Không thể áp dụng {}.", tweak.name)
            };
            record_history(tweak, JobStatus::Error, &msg, false, false, Some(err.clone()));
            job_emitter::emit_done(app, job_id, &tweak.id, &tweak.name, JobKind::Tweak, JobStatus::Error, &msg, Some(err.clone()));
            JobItemResult { item_id: tweak.id.clone(), item_name: tweak.name.clone(), status: JobStatus::Error, message: msg, error: Some(err) }
        }
    }
}

pub async fn revert_single_tweak(app: &AppHandle, job_id: &str, tweak: &TweakItem) -> Result<ActionResult, String> {
    job_emitter::emit_running(app, job_id, &tweak.id, &tweak.name, JobKind::Tweak, 35, format!("Đang hoàn tác {}...", tweak.name));
    let outcome = revert_single_tweak_inner(tweak).await;
    match outcome {
        Ok(res) => {
            let _ = snapshot_store::mark_tweak_reverted(&tweak.id);
            let _ = snapshot_store::remove_snapshot(&tweak.id);
            record_history(tweak, JobStatus::Reverted, &res.message, false, true, res.detail.clone());
            job_emitter::emit_done(app, job_id, &tweak.id, &tweak.name, JobKind::Tweak, JobStatus::Reverted, &res.message, None);
            Ok(res)
        }
        Err(err) => {
            let friendly = if err.contains("os error 5") || err.contains("Access is denied") {
                if tweak.target.to_ascii_lowercase().contains("taskbarda") {
                    "Mục 'Ẩn nút tiện ích' đang bị Windows 11 (UCPD) khóa ghi trực tiếp. Hãy tắt/bật trong Settings → Personalization → Taskbar.".to_string()
                } else {
                    format!("Windows từ chối quyền ghi khi hoàn tác '{}'. Chi tiết: {err}", tweak.name)
                }
            } else {
                err.clone()
            };
            record_history(tweak, JobStatus::Error, &friendly, true, false, Some(err.clone()));
            job_emitter::emit_done(app, job_id, &tweak.id, &tweak.name, JobKind::Tweak, JobStatus::Error, &friendly, Some(err));
            Err(friendly)
        }
    }
}

async fn revert_single_tweak_inner(tweak: &TweakItem) -> Result<ActionResult, String> {
    let snapshot = snapshot_store::get_snapshot(&tweak.id)?;

    let res = match tweak.kind {
        TweakKind::Registry => {
            let parsed = registry_service::parse_target(&tweak.target)?;
            if let Some(snap) = snapshot.as_ref() {
                registry_service::restore_state(&parsed, snap.existed, snap.previous_type.as_deref(), snap.previous_value.as_deref())?;
            } else {
                registry_service::write_value(&parsed, &parsed.reg_type, &tweak.default_value)?;
            }
            ActionResult { success: true, message: format!("Đã hoàn tác '{}' về trạng thái ban đầu.", tweak.name), detail: None, path: None }
        }
        TweakKind::Appx => {
            if try_reinstall_appx(&tweak.target).await {
                ActionResult { success: true, message: format!("Đã khôi phục ứng dụng '{}'.", tweak.name), detail: None, path: None }
            } else {
                ActionResult {
                    success: true,
                    message: format!("Ứng dụng '{}' đã bị gỡ trước đó. Bạn có thể cài lại miễn phí từ Microsoft Store.", tweak.name),
                    detail: Some(format!("Package: {}", tweak.target)),
                    path: None,
                }
            }
        }
        TweakKind::PowerPlan => {
            let guid = snapshot.as_ref().and_then(|s| s.previous_value.as_deref()).filter(|s| !s.is_empty()).unwrap_or(&tweak.default_value);
            set_power_plan(guid).await?;
            ActionResult { success: true, message: "Đã khôi phục chế độ nguồn trước đó.".to_string(), detail: None, path: None }
        }
        TweakKind::Service => {
            let mode = snapshot.as_ref().and_then(|s| s.previous_value.as_deref()).filter(|s| !s.is_empty()).unwrap_or(&tweak.default_value);
            set_service_start_mode(&tweak.target, mode).await?;
            ActionResult { success: true, message: format!("Đã khôi phục trạng thái mặc định cho '{}'.", tweak.name), detail: None, path: None }
        }
    };

    Ok(res)
}

fn record_history(tweak: &TweakItem, status: JobStatus, message: &str, can_revert: bool, reverted: bool, detail: Option<String>) {
    let _ = snapshot_store::append_history(HistoryEntry {
        id: String::new(),
        timestamp: String::new(),
        kind: JobKind::Tweak,
        item_id: tweak.id.clone(),
        item_name: tweak.name.clone(),
        status,
        message: message.to_string(),
        can_revert,
        reverted,
        technical_detail: detail,
    });
}

async fn capture_snapshot(tweak: &TweakItem) -> Result<(), String> {
    let (existed, previous_type, previous_value) = match tweak.kind {
        TweakKind::Registry => {
            let parsed = registry_service::parse_target(&tweak.target)?;
            let state = registry_service::read_value(&parsed)?;
            (state.exists, state.reg_type, state.data)
        }
        TweakKind::Appx => {
            let removed = check_appx_removed(&tweak.target).await.unwrap_or(false);
            (!removed, Some("appx".to_string()), Some(tweak.target.clone()))
        }
        TweakKind::PowerPlan => {
            let guid = get_active_power_plan().await?;
            (guid.is_some(), Some("power_plan".to_string()), guid)
        }
        TweakKind::Service => {
            let mode = get_service_start_mode(&tweak.target).await?;
            (mode.is_some(), Some("service".to_string()), mode)
        }
    };

    snapshot_store::save_snapshot(TweakSnapshot {
        tweak_id: tweak.id.clone(),
        item_name: tweak.name.clone(),
        kind: tweak.kind.clone(),
        target: tweak.target.clone(),
        existed,
        previous_type,
        previous_value,
        captured_at: Utc::now().to_rfc3339(),
    })
}

fn check_registry_applied(tweak: &TweakItem) -> Result<bool, String> {
    let parsed = registry_service::parse_target(&tweak.target)?;
    let state = registry_service::read_value(&parsed)?;
    Ok(registry_service::values_match(&state, &parsed.reg_type, &tweak.apply_value))
}

fn apply_registry_tweak(tweak: &TweakItem) -> Result<(JobStatus, String, Option<String>), String> {
    let parsed = registry_service::parse_target(&tweak.target)?;
    registry_service::write_value(&parsed, &parsed.reg_type, &tweak.apply_value)?;
    let msg = if tweak.reboot_required {
        "Đã áp dụng. Khởi động lại máy để thay đổi có hiệu lực đầy đủ."
    } else {
        "Đã áp dụng thành công."
    };
    Ok((JobStatus::Success, msg.to_string(), Some(format!("{} -> {}", tweak.target, tweak.apply_value))))
}

#[allow(dead_code)]
async fn check_appx_removed(pkg_name: &str) -> Result<bool, String> {
    let escaped = pkg_name.replace('\'', "''");
    let script = format!("if (Get-AppxPackage -Name '{escaped}') {{ 'INSTALLED' }} else {{ 'MISSING' }}");
    Ok(run_ps_stdout(&script).await?.trim().eq_ignore_ascii_case("MISSING"))
}

async fn remove_appx_package(pkg_name: &str) -> Result<(JobStatus, String, Option<String>), String> {
    let escaped = pkg_name.replace('\'', "''");
    let script = format!(
        "Get-AppxPackage -Name '{escaped}' -AllUsers | Remove-AppxPackage -ErrorAction SilentlyContinue; Get-AppxPackage -Name '{escaped}' | Remove-AppxPackage -ErrorAction SilentlyContinue; 'OK'"
    );
    let _ = run_ps_stdout(&script).await?;
    Ok((
        JobStatus::Success,
        "Đã gỡ ứng dụng cài sẵn. Nếu cần dùng lại, bạn có thể tải miễn phí từ Microsoft Store.".to_string(),
        Some(format!("Removed Appx: {pkg_name}")),
    ))
}

async fn try_reinstall_appx(pkg_name: &str) -> bool {
    let escaped = pkg_name.replace('\'', "''");
    let script = format!(
        "$pkg = Get-AppxPackage -AllUsers -Name '{escaped}' | Select-Object -First 1; if ($pkg -and $pkg.InstallLocation) {{ Add-AppxPackage -DisableDevelopmentMode -Register ($pkg.InstallLocation + '\\AppXManifest.xml') -ErrorAction Stop; 'OK' }} else {{ 'STORE' }}"
    );
    matches!(run_ps_stdout(&script).await, Ok(s) if s.trim() == "OK")
}

async fn get_active_power_plan() -> Result<Option<String>, String> {
    let out = run_cmd_stdout("powercfg", &["/getactivescheme"]).await?;
    Ok(out
        .split_whitespace()
        .find(|t| t.len() == 36 && t.chars().filter(|c| *c == '-').count() == 4)
        .map(|t| t.to_ascii_lowercase()))
}

#[allow(dead_code)]
async fn check_power_plan_active(guid: &str) -> Result<bool, String> {
    Ok(get_active_power_plan().await?.map(|a| a.eq_ignore_ascii_case(guid.trim())).unwrap_or(false))
}

async fn set_power_plan(guid: &str) -> Result<(JobStatus, String, Option<String>), String> {
    let trimmed = guid.trim();
    run_cmd_stdout("powercfg", &["/setactive", trimmed]).await?;
    Ok((JobStatus::Success, "Đã chuyển chế độ nguồn điện thành công.".to_string(), Some(format!("Power scheme: {trimmed}"))))
}

async fn get_service_start_mode(name: &str) -> Result<Option<String>, String> {
    let escaped = name.replace('\'', "''");
    let script = format!("(Get-Service -Name '{escaped}' -ErrorAction SilentlyContinue).StartType");
    let trimmed = run_ps_stdout(&script).await?.trim().to_ascii_lowercase();
    Ok((!trimmed.is_empty()).then_some(trimmed))
}

#[allow(dead_code)]
async fn check_service_state(name: &str, expected: &str) -> Result<bool, String> {
    let Some(actual) = get_service_start_mode(name).await? else { return Ok(false); };
    Ok(normalize_start_mode(&actual) == normalize_start_mode(expected))
}

async fn set_service_start_mode(name: &str, mode: &str) -> Result<(JobStatus, String, Option<String>), String> {
    let sc_mode = match normalize_start_mode(mode) {
        "disabled" => "disabled",
        "manual" => "demand",
        _ => "auto",
    };
    run_cmd_stdout("sc.exe", &["config", name, "start=", sc_mode]).await?;
    let _ = run_cmd_stdout("sc.exe", &[if sc_mode == "disabled" { "stop" } else { "start" }, name]).await;
    Ok((JobStatus::Success, "Đã cập nhật chế độ hoạt động của dịch vụ nền.".to_string(), Some(format!("Service {name} -> {sc_mode}"))))
}

fn normalize_start_mode(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "disabled" => "disabled",
        "manual" | "demand" => "manual",
        _ => "automatic",
    }
}

async fn run_cmd_stdout(program: &str, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new(program);
    cmd.args(args);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = timeout(Duration::from_secs(CMD_TIMEOUT_SECS), cmd.output())
        .await
        .map_err(|_| "Quá thời gian chờ thao tác hệ thống.".to_string())?
        .map_err(|err| format!("Không thể thực thi thao tác hệ thống: {err}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        return Err(if !stderr.is_empty() { stderr } else { stdout });
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

async fn run_ps_stdout(script: &str) -> Result<String, String> {
    run_cmd_stdout("powershell", &["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script]).await
}
