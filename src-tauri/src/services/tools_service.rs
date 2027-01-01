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
        roots.push(PathBuf::from(local_temp));
    }
    if let Ok(win_dir) = std::env::var("SystemRoot") {
        roots.push(PathBuf::from(&win_dir).join("Temp"));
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

        if meta.file_type().is_symlink() {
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

async fn repair_windows_update() -> Result<ToolResult, String> {
    let stamp = Local::now().format("%Y%m%d-%H%M%S").to_string();
    let script = format!(
        r#"
$ErrorActionPreference = 'SilentlyContinue'
$services = @('wuauserv', 'cryptSvc', 'bits', 'msiserver')
foreach ($s in $services) {{ Stop-Service -Name $s -Force -ErrorAction SilentlyContinue }}
$sd = Join-Path $env:SystemRoot 'SoftwareDistribution'
$cr = Join-Path $env:SystemRoot 'System32\catroot2'
if (Test-Path $sd) {{ Rename-Item -Path $sd -NewName "SoftwareDistribution.bak-{stamp}" -ErrorAction SilentlyContinue }}
if (Test-Path $cr) {{ Rename-Item -Path $cr -NewName "catroot2.bak-{stamp}" -ErrorAction SilentlyContinue }}
foreach ($s in $services) {{ Start-Service -Name $s -ErrorAction SilentlyContinue }}
Write-Output 'OK'
"#
    );

    let (ok, stderr) = run_powershell(&script, 120).await?;
    if !ok {
        return Err(format!(
            "Không thể làm mới dịch vụ cập nhật Windows. Chi tiết: {stderr}"
        ));
    }

    Ok(ToolResult {
        success: true,
        message: "Đã làm mới hàng đợi Windows Update. Bạn nên khởi động lại máy trước khi cập nhật."
            .to_string(),
        freed_bytes: None,
        output_path: None,
        details: vec![
            ToolDetail {
                label: "Trạng thái dịch vụ".to_string(),
                value: "Đã dừng, làm mới bộ nhớ đệm và khởi động lại".to_string(),
            },
            ToolDetail {
                label: "Khuyến nghị".to_string(),
                value: "Khởi động lại máy để hoàn tất".to_string(),
            },
        ],
    })
}

async fn reset_network() -> Result<ToolResult, String> {
    let steps = [
        ("Xóa bộ nhớ đệm DNS", "ipconfig", vec!["/flushdns"]),
        ("Đặt lại Winsock", "netsh", vec!["winsock", "reset"]),
        ("Đặt lại TCP/IP", "netsh", vec!["int", "ip", "reset"]),
    ];

    let mut details = Vec::with_capacity(steps.len());
    let mut all_ok = true;

    for (label, program, args) in steps {
        let mut cmd = Command::new(program);
        cmd.args(args);
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        match timeout(Duration::from_secs(60), cmd.output()).await {
            Ok(Ok(out)) if out.status.success() => {
                details.push(ToolDetail {
                    label: label.to_string(),
                    value: "Hoàn tất".to_string(),
                });
            }
            _ => {
                all_ok = false;
                details.push(ToolDetail {
                    label: label.to_string(),
                    value: "Cần thử lại".to_string(),
                });
            }
        }
    }

    let message = if all_ok {
        "Đã đặt lại cấu hình mạng. Hãy khởi động lại máy để áp dụng hoàn toàn."
    } else {
        "Một số bước đặt lại mạng chưa hoàn tất. Hãy đảm bảo đang chạy với quyền quản trị."
    };

    Ok(ToolResult {
        success: all_ok,
        message: message.to_string(),
        freed_bytes: None,
        output_path: None,
        details,
    })
}

async fn backup_drivers(target_path: Option<String>) -> Result<ToolResult, String> {
    let folder = resolve_driver_backup_dir(target_path, true)?;
    tokio::fs::create_dir_all(&folder)
        .await
        .map_err(|err| format!("Không tạo được thư mục sao lưu driver: {err}"))?;

    let mut cmd = Command::new("pnputil");
    cmd.args(["/export-driver", "*", &folder.to_string_lossy()]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = timeout(Duration::from_secs(300), cmd.output())
        .await
        .map_err(|_| "Quá thời gian sao lưu driver.".to_string())?
        .map_err(|err| format!("Không thể chạy công cụ sao lưu driver: {err}"))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "Sao lưu driver thất bại.".to_string()
        } else {
            format!("Sao lưu driver thất bại: {stderr}")
        });
    }

    let path_str = folder.to_string_lossy().to_string();
    Ok(ToolResult {
        success: true,
        message: "Đã sao lưu toàn bộ driver bên thứ ba thành công.".to_string(),
        freed_bytes: None,
        output_path: Some(path_str.clone()),
        details: vec![ToolDetail {
            label: "Thư mục lưu bản sao".to_string(),
            value: path_str,
        }],
    })
}

async fn restore_drivers(target_path: Option<String>) -> Result<ToolResult, String> {
    let folder = resolve_driver_backup_dir(target_path, false)?;
    if !folder.exists() {
        return Err("Không tìm thấy thư mục sao lưu driver. Hãy sao lưu trước hoặc chọn đúng thư mục.".to_string());
    }

    let pattern = folder.join("*.inf").to_string_lossy().to_string();
    let mut cmd = Command::new("pnputil");
    cmd.args(["/add-driver", &pattern, "/subdirs", "/install"]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = timeout(Duration::from_secs(300), cmd.output())
        .await
        .map_err(|_| "Quá thời gian phục hồi driver.".to_string())?
        .map_err(|err| format!("Không thể chạy công cụ phục hồi driver: {err}"))?;

    let path_str = folder.to_string_lossy().to_string();
    if !out.status.success() {
        return Ok(ToolResult {
            success: false,
            message: "Một số driver không thể cài lại hoặc đã có phiên bản mới hơn.".to_string(),
            freed_bytes: None,
            output_path: Some(path_str.clone()),
            details: vec![ToolDetail {
                label: "Thư mục nguồn".to_string(),
                value: path_str,
            }],
        });
    }

    Ok(ToolResult {
        success: true,
        message: "Đã phục hồi các driver từ bản sao lưu. Khởi động lại máy để áp dụng đầy đủ."
            .to_string(),
        freed_bytes: None,
        output_path: Some(path_str.clone()),
        details: vec![ToolDetail {
            label: "Thư mục nguồn".to_string(),
            value: path_str,
        }],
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

async fn run_powershell(script: &str, timeout_secs: u64) -> Result<(bool, String), String> {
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

    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    Ok((out.status.success(), stderr))
}
