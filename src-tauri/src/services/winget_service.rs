use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::time::Duration;

use tauri::AppHandle;
use tokio::fs::File;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use tokio::time::timeout;
use uuid::Uuid;

use crate::models::catalog::{AppItem, RuntimeItem};
use crate::models::job::{ActionResult, JobItemResult, JobKind, JobStatus};
use crate::services::{job_emitter, office_service};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const WINGET_LIST_TIMEOUT_SECS: u64 = 45;
const INSTALL_TIMEOUT_SECS: u64 = 900;
const HEAVY_INSTALL_TIMEOUT_SECS: u64 = 2400;
const DOWNLOAD_TIMEOUT_SECS: u64 = 180;
const APP_INSTALLER_URL: &str = "https://aka.ms/getwinget";
const VCLIBS_URL: &str = "https://aka.ms/Microsoft.VCLibs.x64.14.00.Desktop.appx";

pub async fn get_installed_apps_status(apps: &[AppItem]) -> Result<HashMap<String, bool>, String> {
    let mut cmd = Command::new("winget");
    cmd.args(["list", "--accept-source-agreements", "--disable-interactivity"]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = timeout(Duration::from_secs(WINGET_LIST_TIMEOUT_SECS), cmd.output())
        .await
        .map_err(|_| "Quá thời gian kiểm tra danh sách phần mềm đã cài.".to_string())?
        .map_err(|_| "Chưa thể gọi Winget để kiểm tra phần mềm đã cài.".to_string())?;

    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    )
    .to_ascii_lowercase();
    let installed_tokens: HashSet<&str> = combined.split_whitespace().collect();

    let mut status_map = HashMap::with_capacity(apps.len());
    for app in apps {
        if let Some(office_installed) = office_service::detect_installed_office_edition(app) {
            status_map.insert(app.id.clone(), office_installed);
            continue;
        }
        let id_lower = app.winget_id.to_ascii_lowercase();
        let found = installed_tokens.contains(id_lower.as_str()) || combined.contains(&id_lower);
        status_map.insert(app.id.clone(), found);
    }
    Ok(status_map)
}

pub async fn install_winget(app: &AppHandle) -> Result<ActionResult, String> {
    let job_id = Uuid::new_v4().to_string();
    let finish = |status: JobStatus, msg: &str, detail: Option<String>, ok: bool| {
        job_emitter::emit_done(app, &job_id, "winget", "Trình cài đặt Winget", JobKind::Winget, status, msg, detail.clone());
        Ok(ActionResult { success: ok, message: msg.to_string(), detail, path: None })
    };

    job_emitter::emit_running(app, &job_id, "winget", "Trình cài đặt Winget", JobKind::Winget, 15, "Đang kiểm tra trạng thái Winget hiện tại...");
    if is_winget_available().await {
        return finish(JobStatus::Success, "Winget đã sẵn sàng trên máy tính.", None, true);
    }

    job_emitter::emit_running(app, &job_id, "winget", "Trình cài đặt Winget", JobKind::Winget, 40, "Đang tải gói App Installer từ Microsoft...");
    let temp_dir = std::env::temp_dir().join(format!("winkit-winget-{}", Uuid::new_v4()));
    let _ = tokio::fs::create_dir_all(&temp_dir).await;
    let bundle_path = temp_dir.join("Microsoft.DesktopAppInstaller.msixbundle");
    let vclibs_path = temp_dir.join("Microsoft.VCLibs.x64.appx");

    let dl = async {
        download_https(VCLIBS_URL, &vclibs_path).await?;
        download_https(APP_INSTALLER_URL, &bundle_path).await
    }
    .await;

    if let Err(err) = dl {
        let _ = tokio::fs::remove_dir_all(&temp_dir).await;
        return finish(
            JobStatus::Error,
            "Không thể tải gói cài Winget tự động. Bạn có thể mở Microsoft Store và cài mục App Installer.",
            Some(err),
            false,
        );
    }

    job_emitter::emit_running(app, &job_id, "winget", "Trình cài đặt Winget", JobKind::Winget, 75, "Đang cài đặt gói Winget...");
    let ps_cmd = format!(
        "$ErrorActionPreference='Stop'; Add-AppxPackage -Path '{}' -ErrorAction SilentlyContinue; Add-AppxPackage -Path '{}'",
        vclibs_path.to_string_lossy().replace('\'', "''"),
        bundle_path.to_string_lossy().replace('\'', "''")
    );
    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &ps_cmd]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let exec_res = timeout(Duration::from_secs(180), cmd.output()).await;
    let _ = tokio::fs::remove_dir_all(&temp_dir).await;

    match exec_res {
        Ok(Ok(out)) if out.status.success() || is_winget_available().await => finish(
            JobStatus::Success,
            "Đã cài đặt Winget thành công. Hãy nhấn Kiểm tra lại để tiếp tục.",
            None,
            true,
        ),
        Ok(Ok(out)) => {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let detail = (!stderr.is_empty()).then_some(stderr);
            finish(
                JobStatus::Error,
                "Cài đặt Winget chưa hoàn tất. Vui lòng mở Microsoft Store, tìm 'App Installer' rồi nhấn Cập nhật/Cài đặt.",
                detail,
                false,
            )
        }
        _ => finish(
            JobStatus::Error,
            "Quá thời gian cài Winget. Bạn nên mở Microsoft Store và cài App Installer trực tiếp.",
            Some("timeout".to_string()),
            false,
        ),
    }
}

pub async fn install_single_app(app: &AppHandle, job_id: &str, item: &AppItem) -> JobItemResult {
    if let Some(spec) = office_service::resolve_office_profile(item) {
        return office_service::install_office_with_odt(app, job_id, item, &spec).await;
    }
    install_package_common(
        app, job_id, &item.id, &item.name, JobKind::App,
        Some(item.winget_id.as_str()), item.download_url.as_deref(), item.silent_args.as_deref(),
    ).await
}

pub async fn install_single_runtime(app: &AppHandle, job_id: &str, item: &RuntimeItem) -> JobItemResult {
    install_package_common(
        app, job_id, &item.id, &item.name, JobKind::Runtime,
        item.winget_id.as_deref(), item.download_url.as_deref(), item.silent_args.as_deref(),
    ).await
}

#[allow(clippy::too_many_arguments)]
async fn install_package_common(
    app: &AppHandle,
    job_id: &str,
    item_id: &str,
    item_name: &str,
    kind: JobKind,
    winget_id: Option<&str>,
    download_url: Option<&str>,
    silent_args: Option<&str>,
) -> JobItemResult {
    job_emitter::emit_running(app, job_id, item_id, item_name, kind.clone(), 20, format!("Đang chuẩn bị cài đặt {item_name}..."));
    let mut winget_error: Option<String> = None;

    if let Some(pkg_id) = winget_id.filter(|s| !s.trim().is_empty()) {
        job_emitter::emit_running(app, job_id, item_id, item_name, kind.clone(), 45, format!("Đang tải và cài đặt {item_name}..."));
        let timeout_secs = if is_heavy_package(pkg_id) {
            HEAVY_INSTALL_TIMEOUT_SECS
        } else {
            INSTALL_TIMEOUT_SECS
        };
        match run_winget_install(pkg_id, timeout_secs).await {
            Ok((status, msg, detail)) => {
                job_emitter::emit_done(app, job_id, item_id, item_name, kind, status.clone(), &msg, detail.clone());
                return JobItemResult { item_id: item_id.to_string(), item_name: item_name.to_string(), status, message: msg, error: detail };
            }
            Err(err) => winget_error = Some(err),
        }
    }

    if let Some(url) = download_url.filter(|s| s.starts_with("https://")) {
        job_emitter::emit_running(app, job_id, item_id, item_name, kind.clone(), 65, format!("Đang tải bộ cài dự phòng cho {item_name}..."));
        return match run_https_installer_fallback(url, silent_args).await {
            Ok(()) => {
                let msg = format!("Đã cài đặt {item_name} thành công.");
                job_emitter::emit_done(app, job_id, item_id, item_name, kind, JobStatus::Success, &msg, None);
                JobItemResult { item_id: item_id.to_string(), item_name: item_name.to_string(), status: JobStatus::Success, message: msg, error: None }
            }
            Err(err) => {
                let msg = format!("Không thể cài đặt {item_name}.");
                let detail = winget_error.map(|p| format!("{p} | Dự phòng: {err}")).unwrap_or(err);
                job_emitter::emit_done(app, job_id, item_id, item_name, kind, JobStatus::Error, &msg, Some(detail.clone()));
                JobItemResult { item_id: item_id.to_string(), item_name: item_name.to_string(), status: JobStatus::Error, message: msg, error: Some(detail) }
            }
        };
    }

    let msg = format!("Không thể cài đặt {item_name}.");
    let detail = winget_error.or_else(|| Some("Mục này chưa có nguồn cài đặt tự động.".to_string()));
    job_emitter::emit_done(app, job_id, item_id, item_name, kind, JobStatus::Error, &msg, detail.clone());
    JobItemResult { item_id: item_id.to_string(), item_name: item_name.to_string(), status: JobStatus::Error, message: msg, error: detail }
}

async fn run_winget_install(pkg_id: &str, timeout_secs: u64) -> Result<(JobStatus, String, Option<String>), String> {
    let mut cmd = Command::new("winget");
    cmd.args([
        "install", "--id", pkg_id, "--exact", "--silent",
        "--disable-interactivity", "--accept-package-agreements", "--accept-source-agreements",
    ]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = timeout(Duration::from_secs(timeout_secs), cmd.output())
        .await
        .map_err(|_| "Quá thời gian chờ cài đặt.".to_string())?
        .map_err(|err| format!("Không thể chạy trình cài đặt: {err}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    let combined_lower = format!("{stdout}\n{stderr}").to_ascii_lowercase();

    if output.status.success() {
        return Ok((JobStatus::Success, "Đã cài đặt thành công.".to_string(), None));
    }
    if output.status.code() == Some(-1978335189)
        || combined_lower.contains("already installed")
        || combined_lower.contains("no available upgrade found")
    {
        return Ok((JobStatus::Warning, "Đã được cài đặt sẵn ở phiên bản mới nhất.".to_string(), None));
    }

    let detail = if !stderr.is_empty() { stderr } else { stdout };
    Err(if detail.is_empty() { format!("Mã thoát: {:?}", output.status.code()) } else { detail })
}

async fn run_https_installer_fallback(url: &str, silent_args: Option<&str>) -> Result<(), String> {
    let ext = if url.to_ascii_lowercase().contains(".msi") { "msi" } else { "exe" };
    let temp_dir = std::env::temp_dir().join(format!("winkit-dl-{}", Uuid::new_v4()));
    tokio::fs::create_dir_all(&temp_dir).await.map_err(|err| format!("Không tạo được thư mục tạm: {err}"))?;
    let installer_path = temp_dir.join(format!("setup.{ext}"));

    let result = async {
        download_https(url, &installer_path).await?;
        let mut cmd = if ext == "msi" {
            let mut c = Command::new("msiexec");
            c.args(["/i", &installer_path.to_string_lossy(), "/qn", "/norestart"]);
            c
        } else {
            let mut c = Command::new(&installer_path);
            if let Some(args) = silent_args {
                for token in args.split_whitespace() { c.arg(token); }
            } else {
                c.arg("/S");
            }
            c
        };
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let out = timeout(Duration::from_secs(INSTALL_TIMEOUT_SECS), cmd.output())
            .await
            .map_err(|_| "Quá thời gian chạy bộ cài dự phòng.".to_string())?
            .map_err(|err| format!("Không thể chạy bộ cài dự phòng: {err}"))?;
        if !out.status.success() {
            return Err(format!("Bộ cài dự phòng trả về mã lỗi {:?}", out.status.code()));
        }
        Ok(())
    }
    .await;

    let _ = tokio::fs::remove_dir_all(&temp_dir).await;
    result
}

async fn download_https(url: &str, destination: &PathBuf) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Chỉ cho phép tải bộ cài qua kết nối HTTPS an toàn.".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(DOWNLOAD_TIMEOUT_SECS))
        .build()
        .map_err(|err| format!("Không khởi tạo được kết nối tải: {err}"))?;
    let response = client.get(url).send().await.map_err(|err| format!("Lỗi tải tệp cài đặt: {err}"))?;
    if !response.status().is_success() {
        return Err(format!("Máy chủ tải trả về lỗi HTTP {}", response.status()));
    }
    let bytes = response.bytes().await.map_err(|err| format!("Lỗi nhận dữ liệu tải về: {err}"))?;
    let mut file = File::create(destination).await.map_err(|err| format!("Không lưu được tệp tạm: {err}"))?;
    file.write_all(&bytes).await.map_err(|err| format!("Không ghi được tệp tạm: {err}"))?;
    file.flush().await.map_err(|err| format!("Lỗi hoàn tất ghi tệp tạm: {err}"))
}

async fn is_winget_available() -> bool {
    let mut cmd = Command::new("winget");
    cmd.arg("--version");
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    matches!(timeout(Duration::from_secs(8), cmd.output()).await, Ok(Ok(out)) if out.status.success())
}

fn is_heavy_package(pkg_id: &str) -> bool {
    let lower = pkg_id.to_ascii_lowercase();
    lower.contains("office")
        || lower.contains("visualstudio")
        || lower.contains("androidstudio")
        || lower.contains("cuda")
}
