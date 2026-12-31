use std::process::Stdio;
use std::time::Duration;

use tokio::process::Command;

use crate::models::job::ActionResult;
use crate::services::preflight_service::is_process_elevated;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn sanitize_ps_single_quoted(input: &str) -> String {
    input.replace('\'', "''")
}

pub async fn create_restore_point(description: Option<String>) -> Result<ActionResult, String> {
    if !is_process_elevated() {
        return Err(
            "Cần chạy WinKit với quyền quản trị (Administrator) để tạo điểm khôi phục hệ thống."
                .to_string(),
        );
    }

    let raw_desc = description
        .unwrap_or_else(|| "WinKit - Điểm khôi phục tự động".to_string())
        .trim()
        .to_string();
    let safe_desc = if raw_desc.is_empty() {
        "WinKit - Điểm khôi phục tự động".to_string()
    } else {
        raw_desc.chars().take(120).collect()
    };

    let ps_script = format!(
        "$ErrorActionPreference = 'Stop'; \
         Checkpoint-Computer -Description '{}' -RestorePointType 'MODIFY_SETTINGS'",
        sanitize_ps_single_quoted(&safe_desc)
    );

    let mut cmd = Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", &ps_script])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = tokio::time::timeout(Duration::from_secs(90), cmd.output())
        .await
        .map_err(|_| "Quá thời gian tạo điểm khôi phục hệ thống (90 giây).".to_string())?
        .map_err(|e| format!("Không thể gọi PowerShell để tạo điểm khôi phục: {}", e))?;

    if output.status.success() {
        return Ok(ActionResult {
            success: true,
            message: format!("Đã tạo điểm khôi phục hệ thống: {}", safe_desc),
            detail: None,
            path: None,
        });
    }

    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let combined = if !stderr.is_empty() { stderr } else { stdout };
    let lower = combined.to_lowercase();

    let friendly_message = if lower.contains("1440") || lower.contains("already been created") || lower.contains("frequency") {
        "Windows chỉ cho phép tạo một điểm khôi phục mỗi 24 giờ theo mặc định. Bạn vẫn có thể tiếp tục."
            .to_string()
    } else if lower.contains("disabled") || lower.contains("system restore") || lower.contains("0x80042302") {
        "Tính năng System Restore đang bị tắt trên ổ hệ thống. Hãy bật trong System Protection nếu muốn tạo điểm khôi phục."
            .to_string()
    } else if lower.contains("access") || lower.contains("privilege") || lower.contains("administrator") {
        "Không đủ quyền để tạo điểm khôi phục. Hãy chạy WinKit với quyền Administrator.".to_string()
    } else if combined.is_empty() {
        "Không thể tạo điểm khôi phục hệ thống. Hãy kiểm tra dịch vụ System Restore.".to_string()
    } else {
        format!("Không thể tạo điểm khôi phục: {}", combined)
    };

    Ok(ActionResult {
        success: false,
        message: friendly_message,
        detail: if combined.is_empty() {
            None
        } else {
            Some(combined)
        },
        path: None,
    })
}
