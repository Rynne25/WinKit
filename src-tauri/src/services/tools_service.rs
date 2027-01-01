use std::path::{Path, PathBuf};
use std::time::Duration;

use chrono::Local;
use tauri::AppHandle;
use tokio::process::Command;
use tokio::time::timeout;

use crate::models::catalog::{ToolAction, ToolItem};
use crate::models::job::{JobKind, JobStatus, ToolDetail, ToolResult};
use crate::services::{hardware_service, job_emitter};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const PNPUTIL_EXIT_SUCCESS: i32 = 0;
const PNPUTIL_EXIT_NO_MORE_ITEMS: i32 = 259;
const PNPUTIL_EXIT_REBOOT_REQUIRED: i32 = 3010;

pub async fn run_tool(
    app: &AppHandle,
    job_id: &str,
    tool: &ToolItem,
    target_path: Option<String>,
) -> Result<ToolResult, String> {
    job_emitter::emit_running(
        app,
        job_id,
        &tool.id,
        &tool.name,
        JobKind::Tool,
        20,
        format!("Đang thực hiện {}...", tool.name),
    );

    let result = match tool.action {
        ToolAction::CleanTemp => clean_temp_files().await,
        ToolAction::SystemInfo => gather_system_info().await,
        ToolAction::RepairWindowsUpdate => repair_windows_update().await,
        ToolAction::ResetNetwork => reset_network().await,
        ToolAction::BackupDrivers => backup_drivers(target_path).await,
        ToolAction::RestoreDrivers => restore_drivers(target_path).await,
        ToolAction::ActivateWindows => {
            super::activation_service::activate_os(app, job_id, &tool.id, &tool.name).await
        }
        ToolAction::ActivateOffice => {
            super::activation_service::activate_office_suite(app, job_id, &tool.id, &tool.name).await
        }
        ToolAction::CheckActivationStatus => {
            super::activation_service::check_all_activation_status(app, job_id, &tool.id, &tool.name).await
        }
    };

    match &result {
        Ok(res) => {
            let status = if res.success {
                JobStatus::Success
            } else {
                JobStatus::Warning
            };
            job_emitter::emit_done(
                app,
                job_id,
                &tool.id,
                &tool.name,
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
                &tool.id,
                &tool.name,
                JobKind::Tool,
                JobStatus::Error,
                format!("Không thể hoàn tất {}.", tool.name),
                Some(err.clone()),
            );
        }
    }

    result
}

async fn clean_temp_files() -> Result<ToolResult, String> {
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Ok(local_temp) = std::env::var("TEMP") {
        let p = PathBuf::from(local_temp);
        if !roots.contains(&p) {
            roots.push(p);
        }
    }
    if let Ok(win_dir) = std::env::var("SystemRoot") {
        let p = PathBuf::from(&win_dir).join("Temp");
        if !roots.contains(&p) {
            roots.push(p);
        }
    }

    let mut freed_bytes: u64 = 0;
    let mut removed_files: u64 = 0;
    let mut skipped_files: u64 = 0;

    for root in &roots {
        if !root.exists() {
            continue;
        }
        let (freed, removed, skipped) = tokio::task::spawn_blocking({
            let root_clone = root.clone();
            move || clean_directory_contents(&root_clone)
        })
        .await
        .map_err(|_| "Lỗi nội bộ khi dọn tệp tạm.".to_string())?;
        freed_bytes += freed;
        removed_files += removed;
        skipped_files += skipped;
    }

    let freed_mb = freed_bytes as f64 / (1024.0 * 1024.0);
    let message = format!("Đã giải phóng {freed_mb:.1} MB tệp tạm ({removed_files} tệp).");

    Ok(ToolResult {
        success: true,
        message,
        freed_bytes: Some(freed_bytes),
        output_path: None,
        details: vec![
            ToolDetail {
                label: "Dung lượng giải phóng".to_string(),
                value: format!("{freed_mb:.2} MB"),
            },
            ToolDetail {
                label: "Số tệp đã xóa".to_string(),
                value: removed_files.to_string(),
            },
            ToolDetail {
                label: "Tệp đang bận (bỏ qua)".to_string(),
                value: skipped_files.to_string(),
            },
        ],
    })
}

fn is_reparse_point(meta: &std::fs::Metadata) -> bool {
    if meta.file_type().is_symlink() {
        return true;
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
        (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

fn clean_directory_contents(dir: &Path) -> (u64, u64, u64) {
    let mut freed = 0u64;
    let mut removed = 0u64;
    let mut skipped = 0u64;

    let Ok(entries) = std::fs::read_dir(dir) else {
        return (0, 0, 0);
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            skipped += 1;
            continue;
        };

        if is_reparse_point(&meta) {
            continue;
        }

        if meta.is_dir() {
            let (sub_freed, sub_removed, sub_skipped) = clean_directory_contents(&path);
            freed += sub_freed;
            removed += sub_removed;
            skipped += sub_skipped;
            let _ = std::fs::remove_dir(&path);
        } else {
            let size = meta.len();
            match std::fs::remove_file(&path) {
                Ok(()) => {
                    freed += size;
                    removed += 1;
                }
                Err(_) => skipped += 1,
            }
        }
    }

    (freed, removed, skipped)
}

async fn gather_system_info() -> Result<ToolResult, String> {
    let hw = hardware_service::detect_hardware().await?;
    let gpu_text = if hw.gpus.is_empty() {
        "Không phát hiện".to_string()
    } else {
        hw.gpus
            .iter()
            .map(|g| g.name.as_str())
            .collect::<Vec<_>>()
            .join(", ")
    };

    let details = vec![
        ToolDetail {
            label: "Hệ điều hành".to_string(),
            value: format!("{} (Build {})", hw.os_name, hw.os_build),
        },
        ToolDetail {
            label: "Vi xử lý".to_string(),
            value: hw.cpu_name,
        },
        ToolDetail {
            label: "Bộ nhớ RAM".to_string(),
            value: format!("{:.1} GB", hw.ram_total_gb),
        },
        ToolDetail {
            label: "Card đồ họa".to_string(),
            value: gpu_text,
        },
        ToolDetail {
            label: "Bo mạch chủ".to_string(),
            value: hw.motherboard,
        },
        ToolDetail {
            label: "Ổ hệ thống".to_string(),
            value: hw.disk_summary,
        },
    ];

    Ok(ToolResult {
        success: true,
        message: "Đã tổng hợp thông tin cấu hình máy tính.".to_string(),
        freed_bytes: None,
        output_path: None,
        details,
    })
}

#[derive(Debug, serde::Deserialize)]
struct UpdateRepairReport {
    stopped_services: Vec<String>,
    stop_errors: Vec<String>,
    sd_status: String,
    cr_status: String,
    started_services: Vec<String>,
    start_errors: Vec<String>,
    renamed_any: bool,
    had_errors: bool,
}

async fn repair_windows_update() -> Result<ToolResult, String> {
    let stamp = Local::now().format("%Y%m%d-%H%M%S").to_string();
    let script = format!(
        r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$services = @('wuauserv', 'cryptSvc', 'bits', 'msiserver')
$stopped = @()
$stopErrors = @()
$started = @()
$startErrors = @()
$renamedAny = $false
$hadErrors = $false

foreach ($s in $services) {{
    try {{
        $svc = Get-Service -Name $s -ErrorAction Stop
        if ($svc.Status -ne 'Stopped') {{
            Stop-Service -Name $s -Force -ErrorAction Stop
        }}
        $stopped += $s
    }} catch {{
        $stopErrors += "$($s): $($_.Exception.Message)"
        $hadErrors = $true
    }}
}}

$sd = Join-Path $env:SystemRoot 'SoftwareDistribution'
$sdStatus = 'Không tồn tại'
if (Test-Path $sd) {{
    try {{
        Rename-Item -Path $sd -NewName "SoftwareDistribution.bak-{stamp}" -ErrorAction Stop
        $sdStatus = "Đã đổi tên -> SoftwareDistribution.bak-{stamp}"
        $renamedAny = $true
    }} catch {{
        $sdStatus = "Không thể đổi tên (đang bị khóa hoặc thiếu quyền): $($_.Exception.Message)"
        $hadErrors = $true
    }}
}}

$cr = Join-Path $env:SystemRoot 'System32\catroot2'
$crStatus = 'Không tồn tại'
if (Test-Path $cr) {{
    try {{
        Rename-Item -Path $cr -NewName "catroot2.bak-{stamp}" -ErrorAction Stop
        $crStatus = "Đã đổi tên -> catroot2.bak-{stamp}"
        $renamedAny = $true
    }} catch {{
        $crStatus = "Không thể đổi tên (đang bị khóa hoặc thiếu quyền): $($_.Exception.Message)"
        $hadErrors = $true
    }}
}}

foreach ($s in $services) {{
    try {{
        Start-Service -Name $s -ErrorAction Stop
        $started += $s
    }} catch {{
        $startErrors += "$($s): $($_.Exception.Message)"
        $hadErrors = $true
    }}
}}

[PSCustomObject]@{{
    stopped_services = $stopped
    stop_errors = $stopErrors
    sd_status = $sdStatus
    cr_status = $crStatus
    started_services = $started
    start_errors = $startErrors
    renamed_any = $renamedAny
    had_errors = $hadErrors
}} | ConvertTo-Json -Depth 4 -Compress
"#
    );

    let (ok, stdout, stderr) = run_powershell_with_output(&script, 120).await?;
    if !ok && stdout.is_empty() {
        return Err(format!(
            "Không thể làm mới dịch vụ cập nhật Windows. Chi tiết: {stderr}"
        ));
    }

    let report: UpdateRepairReport = serde_json::from_str(&stdout).map_err(|err| {
        format!("Không đọc được kết quả làm mới Windows Update ({err}): {stdout}")
    })?;

    let success = !report.had_errors && report.renamed_any;
    let mut details = vec![
        ToolDetail {
            label: "Dịch vụ đã dừng".to_string(),
            value: if report.stopped_services.is_empty() {
                "Không có".to_string()
            } else {
                report.stopped_services.join(", ")
            },
        },
        ToolDetail {
            label: "SoftwareDistribution".to_string(),
            value: report.sd_status,
        },
        ToolDetail {
            label: "catroot2".to_string(),
            value: report.cr_status,
        },
        ToolDetail {
            label: "Dịch vụ đã khởi động lại".to_string(),
            value: if report.started_services.is_empty() {
                "Không có".to_string()
            } else {
                report.started_services.join(", ")
            },
        },
    ];
    if !report.stop_errors.is_empty() {
        details.push(ToolDetail {
            label: "Lỗi dừng dịch vụ".to_string(),
            value: report.stop_errors.join(" | "),
        });
    }
    if !report.start_errors.is_empty() {
        details.push(ToolDetail {
            label: "Lỗi khởi động lại".to_string(),
            value: report.start_errors.join(" | "),
        });
    }

    let message = if success {
        "Đã làm mới hàng đợi Windows Update. Bạn nên khởi động lại máy trước khi cập nhật."
            .to_string()
    } else if report.renamed_any {
        "Đã làm mới một phần bộ nhớ đệm Windows Update nhưng có cảnh báo ở một số bước."
            .to_string()
    } else {
        "Chưa thể đổi tên bộ nhớ đệm Windows Update (kiểm tra quyền quản trị hoặc khởi động lại máy)."
            .to_string()
    };

    Ok(ToolResult {
        success,
        message,
        freed_bytes: None,
        output_path: None,
        details,
    })
}

#[derive(Debug, PartialEq, Eq)]
enum StepOutcome {
    Ok(String),
    Warning(String),
    Failed(String),
}

fn classify_network_step(
    program: &str,
    args: &[&str],
    exit_code: Option<i32>,
    stdout: &str,
    stderr: &str,
) -> StepOutcome {
    let combined = format!("{stdout}\n{stderr}").trim().to_string();
    let lower = combined.to_ascii_lowercase();

    if exit_code == Some(0) {
        return StepOutcome::Ok("Hoàn tất".to_string());
    }

    // On Windows 10/11, `netsh int ip reset` commonly exits with code 1 solely because
    // a single protected registry sub-key ("Resetting , failed. Access is denied.") cannot
    // be overwritten even when all other TCP/IP components reset cleanly.
    if program.eq_ignore_ascii_case("netsh") && args == ["int", "ip", "reset"] {
        let has_reset_ok = lower.contains("ok!") || lower.contains("completed");
        let has_benign_denied = lower.contains("access is denied");
        let lines_failed: Vec<&str> = combined
            .lines()
            .filter(|l| {
                let ll = l.to_ascii_lowercase();
                ll.contains("failed") || ll.contains("denied")
            })
            .collect();
        if has_reset_ok && has_benign_denied && lines_failed.len() <= 2 {
            return StepOutcome::Warning(
                "Hoàn tất phần lớn (1 khóa hệ thống bị khóa quyền truy cập)".to_string(),
            );
        }
    }

    let first_err = combined
        .lines()
        .find(|l| !l.trim().is_empty())
        .map(|l| l.trim().chars().take(120).collect::<String>())
        .unwrap_or_else(|| format!("Mã thoát {:?}", exit_code));
    StepOutcome::Failed(first_err)
}

async fn reset_network() -> Result<ToolResult, String> {
    let steps = [
        ("Xóa bộ nhớ đệm DNS", "ipconfig", vec!["/flushdns"]),
        ("Đặt lại Winsock", "netsh", vec!["winsock", "reset"]),
        ("Đặt lại TCP/IP", "netsh", vec!["int", "ip", "reset"]),
    ];

    let mut details = Vec::with_capacity(steps.len());
    let mut all_ok = true;
    let mut any_warning = false;

    for (label, program, args) in steps {
        let mut cmd = Command::new(program);
        cmd.args(&args);
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        match timeout(Duration::from_secs(60), cmd.output()).await {
            Ok(Ok(out)) => {
                let stdout = String::from_utf8_lossy(&out.stdout);
                let stderr = String::from_utf8_lossy(&out.stderr);
                match classify_network_step(program, &args, out.status.code(), &stdout, &stderr) {
                    StepOutcome::Ok(msg) => details.push(ToolDetail {
                        label: label.to_string(),
                        value: msg,
                    }),
                    StepOutcome::Warning(msg) => {
                        any_warning = true;
                        details.push(ToolDetail {
                            label: label.to_string(),
                            value: msg,
                        });
                    }
                    StepOutcome::Failed(msg) => {
                        all_ok = false;
                        details.push(ToolDetail {
                            label: label.to_string(),
                            value: format!("Lỗi: {msg}"),
                        });
                    }
                }
            }
            Ok(Err(err)) => {
                all_ok = false;
                details.push(ToolDetail {
                    label: label.to_string(),
                    value: format!("Không thể chạy: {err}"),
                });
            }
            Err(_) => {
                all_ok = false;
                details.push(ToolDetail {
                    label: label.to_string(),
                    value: "Quá thời gian chờ".to_string(),
                });
            }
        }
    }

    let success = all_ok && !any_warning;
    let message = if success {
        "Đã đặt lại cấu hình mạng. Hãy khởi động lại máy để áp dụng hoàn toàn."
    } else if all_ok && any_warning {
        "Đã đặt lại mạng (có 1 khóa TCP/IP hệ thống bỏ qua). Hãy khởi động lại máy để áp dụng hoàn toàn."
    } else {
        "Một số bước đặt lại mạng chưa hoàn tất. Hãy đảm bảo đang chạy với quyền quản trị."
    };

    Ok(ToolResult {
        success,
        message: message.to_string(),
        freed_bytes: None,
        output_path: None,
        details,
    })
}

fn classify_pnputil_restore_exit(code: Option<i32>) -> (bool, &'static str) {
    match code {
        Some(PNPUTIL_EXIT_SUCCESS) => (
            true,
            "Đã phục hồi các driver từ bản sao lưu. Khởi động lại máy để áp dụng đầy đủ.",
        ),
        Some(PNPUTIL_EXIT_REBOOT_REQUIRED) => (
            true,
            "Đã cài lại driver thành công. Cần khởi động lại máy để hoàn tất (mã 3010).",
        ),
        Some(PNPUTIL_EXIT_NO_MORE_ITEMS) => (
            false,
            "Các driver trong bản sao lưu đã tồn tại hoặc phiên bản hiện tại mới hơn (mã 259).",
        ),
        _ => (
            false,
            "Một số driver không thể cài lại hoặc cần kiểm tra quyền quản trị.",
        ),
    }
}

async fn backup_drivers(target_path: Option<String>) -> Result<ToolResult, String> {
    let folder = resolve_driver_backup_dir(target_path, true)?;
    tokio::fs::create_dir_all(&folder)
        .await
        .map_err(|err| format!("Không tạo được thư mục sao lưu driver: {err}"))?;

    let mut cmd = Command::new("pnputil");
    cmd.arg("/export-driver")
        .arg("*")
        .arg(folder.as_os_str());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = timeout(Duration::from_secs(300), cmd.output())
        .await
        .map_err(|_| "Quá thời gian sao lưu driver.".to_string())?
        .map_err(|err| format!("Không thể chạy công cụ sao lưu driver: {err}"))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        return Err(if detail.is_empty() {
            format!("Sao lưu driver thất bại (mã thoát {:?}).", out.status.code())
        } else {
            format!("Sao lưu driver thất bại: {detail}")
        });
    }

    let path_str = folder.to_string_lossy().to_string();
    let stdout = String::from_utf8_lossy(&out.stdout);
    let summary = stdout
        .lines()
        .map(str::trim)
        .rfind(|l| !l.is_empty())
        .unwrap_or("Hoàn tất")
        .to_string();

    Ok(ToolResult {
        success: true,
        message: "Đã sao lưu toàn bộ driver bên thứ ba thành công.".to_string(),
        freed_bytes: None,
        output_path: Some(path_str.clone()),
        details: vec![
            ToolDetail {
                label: "Thư mục lưu bản sao".to_string(),
                value: path_str,
            },
            ToolDetail {
                label: "Kết quả pnputil".to_string(),
                value: summary,
            },
        ],
    })
}

async fn restore_drivers(target_path: Option<String>) -> Result<ToolResult, String> {
    let folder = resolve_driver_backup_dir(target_path, false)?;
    if !folder.exists() {
        return Err(
            "Không tìm thấy thư mục sao lưu driver. Hãy sao lưu trước hoặc chọn đúng thư mục."
                .to_string(),
        );
    }

    let pattern = folder.join("*.inf");
    let mut cmd = Command::new("pnputil");
    cmd.arg("/add-driver")
        .arg(pattern.as_os_str())
        .arg("/subdirs")
        .arg("/install");
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = timeout(Duration::from_secs(300), cmd.output())
        .await
        .map_err(|_| "Quá thời gian phục hồi driver.".to_string())?
        .map_err(|err| format!("Không thể chạy công cụ phục hồi driver: {err}"))?;

    let code = out.status.code();
    let (success, message) = classify_pnputil_restore_exit(code);
    let path_str = folder.to_string_lossy().to_string();
    let stdout = String::from_utf8_lossy(&out.stdout);
    let summary = stdout
        .lines()
        .map(str::trim)
        .rfind(|l| !l.is_empty())
        .map(str::to_string);

    let mut details = vec![
        ToolDetail {
            label: "Thư mục nguồn".to_string(),
            value: path_str.clone(),
        },
        ToolDetail {
            label: "Mã thoát pnputil".to_string(),
            value: code
                .map(|c| c.to_string())
                .unwrap_or_else(|| "Không xác định".to_string()),
        },
    ];
    if let Some(last_line) = summary {
        details.push(ToolDetail {
            label: "Kết quả pnputil".to_string(),
            value: last_line,
        });
    }

    Ok(ToolResult {
        success,
        message: message.to_string(),
        freed_bytes: None,
        output_path: Some(path_str),
        details,
    })
}

fn resolve_driver_backup_dir(target_path: Option<String>, create_timestamp: bool) -> Result<PathBuf, String> {
    if let Some(raw) = target_path.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        return Ok(PathBuf::from(raw));
    }
    let docs = dirs::document_dir()
        .or_else(dirs::home_dir)
        .ok_or_else(|| "Không xác định được thư mục Documents để lưu driver.".to_string())?;
    let base = docs.join("WinKit").join("DriverBackup");
    if create_timestamp {
        Ok(base.join(Local::now().format("%Y%m%d-%H%M%S").to_string()))
    } else {
        Ok(latest_backup_subdir(&base).unwrap_or(base))
    }
}

fn latest_backup_subdir(base: &Path) -> Option<PathBuf> {
    let entries = std::fs::read_dir(base).ok()?;
    let mut dirs: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    dirs.sort();
    dirs.pop()
}

async fn run_powershell_with_output(
    script: &str,
    timeout_secs: u64,
) -> Result<(bool, String, String), String> {
    let mut cmd = Command::new("powershell");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        script,
    ]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = timeout(Duration::from_secs(timeout_secs), cmd.output())
        .await
        .map_err(|_| "Quá thời gian chờ thao tác hệ thống.".to_string())?
        .map_err(|err| format!("Không thể khởi chạy thao tác hệ thống: {err}"))?;

    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    Ok((out.status.success(), stdout, stderr))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_driver_backup_dir_prefers_explicit_path_with_spaces() {
        let dir = resolve_driver_backup_dir(Some("  D:\\My Backups\\Driver Set  ".into()), true)
            .expect("explicit path should resolve");
        assert_eq!(dir, PathBuf::from("D:\\My Backups\\Driver Set"));
    }

    #[test]
    fn resolve_driver_backup_dir_appends_timestamp_when_default_backup() {
        let dir = resolve_driver_backup_dir(None, true).expect("default path should resolve");
        let name = dir.file_name().and_then(|s| s.to_str()).unwrap_or("");
        assert_eq!(name.len(), 15, "expected YYYYMMDD-HHMMSS, got {name}");
        assert!(dir.to_string_lossy().contains("WinKit"));
    }

    #[test]
    fn classify_pnputil_exit_codes_handles_reboot_and_existing() {
        let (ok0, _) = classify_pnputil_restore_exit(Some(0));
        let (ok3010, msg3010) = classify_pnputil_restore_exit(Some(3010));
        let (ok259, msg259) = classify_pnputil_restore_exit(Some(259));
        let (ok1, _) = classify_pnputil_restore_exit(Some(1));
        assert!(ok0);
        assert!(ok3010 && msg3010.contains("3010"));
        assert!(!ok259 && msg259.contains("259"));
        assert!(!ok1);
    }

    #[test]
    fn classify_network_step_tolerates_single_win11_access_denied() {
        let stdout = "Resetting Interface, OK!\nResetting , failed.\nAccess is denied.\nRestart the computer to complete this action.";
        let outcome = classify_network_step("netsh", &["int", "ip", "reset"], Some(1), stdout, "");
        assert!(matches!(outcome, StepOutcome::Warning(_)));

        let ok = classify_network_step("ipconfig", &["/flushdns"], Some(0), "Successfully flushed", "");
        assert!(matches!(ok, StepOutcome::Ok(_)));

        let fail = classify_network_step("netsh", &["winsock", "reset"], Some(1), "The requested operation requires elevation.", "");
        assert!(matches!(fail, StepOutcome::Failed(_)));
    }
}
