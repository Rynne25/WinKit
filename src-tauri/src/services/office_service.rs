use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use reqwest::Client;
use tauri::AppHandle;
use tokio::fs::File;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use uuid::Uuid;
use winreg::enums::HKEY_LOCAL_MACHINE;
use winreg::RegKey;

use crate::models::catalog::AppItem;
use crate::models::job::{JobItemResult, JobKind, JobStatus};
use crate::services::job_emitter;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const ODT_SETUP_URL: &str = "https://officecdn.microsoft.com/pr/wsus/setup.exe";
const ODT_DOWNLOAD_TIMEOUT_SECS: u64 = 180;
const OFFICE_INSTALL_TIMEOUT_SECS: u64 = 2400; // 40 minutes for slow connections
const OFFICE_POLL_INTERVAL_MS: u64 = 2500;

#[derive(Debug, Clone)]
pub struct OfficeProfileSpec {
    pub profile_id: &'static str,
    pub product_id: &'static str,
    pub channel: &'static str,
    pub pid_key: Option<&'static str>,
    pub exclude_apps: &'static [&'static str],
    pub required_free_gb: u64,
    pub estimated_mb: u64,
}

const EXCLUDE_LITE: &[&str] = &[
    "Access",
    "Bing",
    "Groove",
    "Lync",
    "OneDrive",
    "OneNote",
    "Outlook",
    "Publisher",
    "Teams",
];

const EXCLUDE_STANDARD: &[&str] = &["Bing", "Groove", "Lync", "OneDrive", "Teams"];

pub fn resolve_office_profile(item: &AppItem) -> Option<OfficeProfileSpec> {
    let key = item
        .office_profile
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(item.id.as_str());

    match key {
        "m365-lite" | "microsoft-365-lite" => Some(OfficeProfileSpec {
            profile_id: "m365-lite",
            product_id: "O365ProPlusRetail",
            channel: "Current",
            pid_key: None,
            exclude_apps: EXCLUDE_LITE,
            required_free_gb: 4,
            estimated_mb: 1900,
        }),
        "m365-full" | "microsoft-365" => Some(OfficeProfileSpec {
            profile_id: "m365-full",
            product_id: "O365ProPlusRetail",
            channel: "Current",
            pid_key: None,
            exclude_apps: EXCLUDE_STANDARD,
            required_free_gb: 6,
            estimated_mb: 3400,
        }),
        "ltsc-2024-lite" | "office-ltsc-2024-lite" => Some(OfficeProfileSpec {
            profile_id: "ltsc-2024-lite",
            product_id: "ProPlus2024Volume",
            channel: "PerpetualVL2024",
            pid_key: Some("XJ2XN-FW8RK-P4HMP-DKDBV-GCVGB"),
            exclude_apps: EXCLUDE_LITE,
            required_free_gb: 4,
            estimated_mb: 1900,
        }),
        "ltsc-2024" | "office-ltsc-2024" => Some(OfficeProfileSpec {
            profile_id: "ltsc-2024",
            product_id: "ProPlus2024Volume",
            channel: "PerpetualVL2024",
            pid_key: Some("XJ2XN-FW8RK-P4HMP-DKDBV-GCVGB"),
            exclude_apps: EXCLUDE_STANDARD,
            required_free_gb: 6,
            estimated_mb: 3200,
        }),
        "ltsc-2021" | "office-ltsc-2021" => Some(OfficeProfileSpec {
            profile_id: "ltsc-2021",
            product_id: "ProPlus2021Volume",
            channel: "PerpetualVL2021",
            pid_key: Some("FXYTK-NJJ8C-GB6DW-3DYQT-6F7TH"),
            exclude_apps: EXCLUDE_STANDARD,
            required_free_gb: 5,
            estimated_mb: 3000,
        }),
        "ltsc-2019" | "office-ltsc-2019" => Some(OfficeProfileSpec {
            profile_id: "ltsc-2019",
            product_id: "ProPlus2019Volume",
            channel: "PerpetualVL2019",
            pid_key: Some("NMMKJ-6RK4F-KMJVX-8D9MJ-6MWKP"),
            exclude_apps: EXCLUDE_STANDARD,
            required_free_gb: 5,
            estimated_mb: 2800,
        }),
        _ => None,
    }
}

pub fn detect_installed_office_edition(item: &AppItem) -> Option<bool> {
    let spec = resolve_office_profile(item)?;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let c2r = hklm
        .open_subkey("SOFTWARE\\Microsoft\\Office\\ClickToRun\\Configuration")
        .ok();

    let Some(c2r_key) = c2r else {
        return Some(false);
    };

    let release_ids: String = c2r_key.get_value("ProductReleaseIds").unwrap_or_default();
    let lower_ids = release_ids.to_ascii_lowercase();

    let has_word = office_binary_exists("WINWORD.EXE");
    let has_access = office_binary_exists("MSACCESS.EXE");

    let matched = match spec.profile_id {
        "m365-lite" => {
            (lower_ids.contains("o365") || lower_ids.contains("mondo")) && has_word
        }
        "m365-full" => {
            (lower_ids.contains("o365") || lower_ids.contains("mondo")) && has_word && has_access
        }
        "ltsc-2024-lite" => lower_ids.contains("proplus2024") && has_word,
        "ltsc-2024" => lower_ids.contains("proplus2024") && has_word && has_access,
        "ltsc-2021" => lower_ids.contains("proplus2021") && has_word,
        "ltsc-2019" => lower_ids.contains("proplus2019") && has_word,
        _ => false,
    };

    Some(matched)
}

fn office_binary_exists(exe_name: &str) -> bool {
    let candidates = [
        format!("C:\\Program Files\\Microsoft Office\\root\\Office16\\{exe_name}"),
        format!("C:\\Program Files (x86)\\Microsoft Office\\root\\Office16\\{exe_name}"),
    ];
    candidates.iter().any(|p| Path::new(p).exists())
}

pub async fn install_office_with_odt(
    app: &AppHandle,
    job_id: &str,
    item: &AppItem,
    spec: &OfficeProfileSpec,
) -> JobItemResult {
    let fail = |msg: String, detail: Option<String>| {
        job_emitter::emit_done(
            app,
            job_id,
            &item.id,
            &item.name,
            JobKind::App,
            JobStatus::Error,
            &msg,
            detail.clone(),
        );
        JobItemResult {
            item_id: item.id.clone(),
            item_name: item.name.clone(),
            status: JobStatus::Error,
            message: msg,
            error: detail,
        }
    };

    job_emitter::emit_running(
        app,
        job_id,
        &item.id,
        &item.name,
        JobKind::App,
        5,
        format!("Đang kiểm tra dung lượng ổ đĩa và trạng thái Office cho {}...", item.name),
    );

    if let Some(busy_msg) = check_c2r_busy().await {
        return fail(
            format!("Không thể cài đặt {} vì Click-to-Run đang bận.", item.name),
            Some(busy_msg),
        );
    }

    if let Err(space_err) = check_system_drive_space(spec.required_free_gb).await {
        return fail(
            format!("Không đủ dung lượng ổ đĩa để cài đặt {}.", item.name),
            Some(space_err),
        );
    }

    let edition_arch = detect_target_office_edition_bits();
    let temp_dir = std::env::temp_dir().join(format!("winkit-odt-{}", Uuid::new_v4()));
    if let Err(err) = tokio::fs::create_dir_all(&temp_dir).await {
        return fail(
            format!("Không thể tạo thư mục tạm để cài đặt {}.", item.name),
            Some(err.to_string()),
        );
    }

    let setup_path = temp_dir.join("setup.exe");
    let config_path = temp_dir.join("configuration.xml");

    let xml_content = build_odt_configuration_xml(spec, edition_arch);
    if let Err(err) = tokio::fs::write(&config_path, xml_content.as_bytes()).await {
        let _ = tokio::fs::remove_dir_all(&temp_dir).await;
        return fail(
            format!("Không thể tạo tệp cấu hình cài đặt {}.", item.name),
            Some(err.to_string()),
        );
    }

    job_emitter::emit_running(
        app,
        job_id,
        &item.id,
        &item.name,
        JobKind::App,
        10,
        "Đang tải Office Deployment Tool (setup.exe) từ CDN Microsoft...",
    );

    if let Err(err) = download_odt_with_progress(app, job_id, item, &setup_path).await {
        let _ = tokio::fs::remove_dir_all(&temp_dir).await;
        return fail(
            format!("Không thể tải bộ khởi chạy Office từ Microsoft cho {}.", item.name),
            Some(err),
        );
    }

    let baseline_bytes = measure_office_footprint_bytes();

    job_emitter::emit_running(
        app,
        job_id,
        &item.id,
        &item.name,
        JobKind::App,
        20,
        format!(
            "Đang khởi chạy cài đặt {} ({}-bit). Quá trình tải dữ liệu từ Microsoft có thể mất 5–20 phút...",
            item.name, edition_arch
        ),
    );

    let mut cmd = Command::new(&setup_path);
    cmd.arg("/configure").arg(&config_path);
    cmd.current_dir(&temp_dir);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) => {
            let _ = tokio::fs::remove_dir_all(&temp_dir).await;
            return fail(
                format!("Không thể khởi chạy bộ cài đặt {}.", item.name),
                Some(err.to_string()),
            );
        }
    };

    let started = Instant::now();
    let max_duration = Duration::from_secs(OFFICE_INSTALL_TIMEOUT_SECS);
    let mut last_percent: u8 = 20;

    let exit_result = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => {
                if started.elapsed() >= max_duration {
                    let _ = child.kill().await;
                    break Err("Quá thời gian chờ cài đặt Office (40 phút). Kiểm tra kết nối mạng hoặc dung lượng ổ đĩa.".to_string());
                }

                tokio::time::sleep(Duration::from_millis(OFFICE_POLL_INTERVAL_MS)).await;

                let elapsed_secs = started.elapsed().as_secs();
                let current_bytes = tokio::task::spawn_blocking(measure_office_footprint_bytes)
                    .await
                    .unwrap_or(baseline_bytes);
                let delta_mb = current_bytes.saturating_sub(baseline_bytes) / (1024 * 1024);

                let ratio = (delta_mb as f64 / spec.estimated_mb.max(1) as f64).clamp(0.0, 1.0);
                let computed = 20 + (ratio * 73.0).round() as u8;
                let time_nudge = 20 + ((elapsed_secs / 15) as u8).min(60);
                let pct = computed.max(time_nudge).max(last_percent).min(94);
                last_percent = pct;

                let mm = elapsed_secs / 60;
                let ss = elapsed_secs % 60;
                let phase = if delta_mb < 120 {
                    "Đang kết nối CDN Microsoft và tải gói nền tảng"
                } else if pct < 70 {
                    "Đang tải và giải nén dữ liệu Office"
                } else {
                    "Đang cấu hình ứng dụng và tích hợp hệ thống"
                };

                job_emitter::emit_running(
                    app,
                    job_id,
                    &item.id,
                    &item.name,
                    JobKind::App,
                    pct,
                    format!("{phase} ({delta_mb} MB · {mm:02}:{ss:02})..."),
                );
            }
            Err(err) => break Err(format!("Lỗi theo dõi tiến trình cài đặt Office: {err}")),
        }
    };

    let _ = tokio::fs::remove_dir_all(&temp_dir).await;

    match exit_result {
        Ok(status) if status.success() => {
            let elapsed_secs = started.elapsed().as_secs();
            let mm = elapsed_secs / 60;
            let ss = elapsed_secs % 60;
            let msg = format!(
                "Đã cài đặt {} thành công ({mm:02}:{ss:02}). Có thể kích hoạt bản quyền trong mục Công cụ.",
                item.name
            );
            job_emitter::emit_done(
                app,
                job_id,
                &item.id,
                &item.name,
                JobKind::App,
                JobStatus::Success,
                &msg,
                None,
            );
            JobItemResult {
                item_id: item.id.clone(),
                item_name: item.name.clone(),
                status: JobStatus::Success,
                message: msg,
                error: None,
            }
        }
        Ok(status) => {
            let code = status.code().unwrap_or(-1);
            let detail = format!("Office setup.exe trả về mã thoát {code}. Hãy kiểm tra kết nối mạng hoặc thử tắt các ứng dụng Office đang chạy.");
            fail(format!("Cài đặt {} chưa hoàn tất.", item.name), Some(detail))
        }
        Err(err) => fail(format!("Cài đặt {} bị gián đoạn.", item.name), Some(err)),
    }
}

pub fn build_odt_configuration_xml(spec: &OfficeProfileSpec, edition_bits: &str) -> String {
    let mut xml = String::new();
    xml.push_str("<Configuration>\n");
    xml.push_str(&format!(
        "  <Add OfficeClientEdition=\"{edition_bits}\" Channel=\"{}\">\n",
        spec.channel
    ));
    if let Some(pid_key) = spec.pid_key {
        xml.push_str(&format!(
            "    <Product ID=\"{}\" PIDKEY=\"{}\">\n",
            spec.product_id, pid_key
        ));
    } else {
        xml.push_str(&format!("    <Product ID=\"{}\">\n", spec.product_id));
    }
    xml.push_str("      <Language ID=\"en-us\" />\n");
    xml.push_str("      <Language ID=\"MatchOS\" />\n");
    for excluded in spec.exclude_apps {
        xml.push_str(&format!("      <ExcludeApp ID=\"{excluded}\" />\n"));
    }
    xml.push_str("    </Product>\n");
    xml.push_str("  </Add>\n");
    xml.push_str("  <Updates Enabled=\"TRUE\" />\n");
    xml.push_str("  <Display Level=\"None\" AcceptEULA=\"TRUE\" />\n");
    xml.push_str("  <Property Name=\"FORCEAPPSHUTDOWN\" Value=\"TRUE\" />\n");
    xml.push_str("  <Property Name=\"AUTOACTIVATE\" Value=\"0\" />\n");
    xml.push_str("</Configuration>\n");
    xml
}

fn detect_target_office_edition_bits() -> &'static str {
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    if let Ok(c2r) = hklm.open_subkey("SOFTWARE\\Microsoft\\Office\\ClickToRun\\Configuration") {
        if let Ok(platform) = c2r.get_value::<String, _>("Platform") {
            if platform.eq_ignore_ascii_case("x86") {
                return "32";
            }
            if platform.eq_ignore_ascii_case("x64") {
                return "64";
            }
        }
    }
    if std::env::consts::ARCH == "x86" {
        "32"
    } else {
        "64"
    }
}

async fn check_c2r_busy() -> Option<String> {
    let script = r#"
        $procs = Get-Process -Name 'OfficeClickToRun','setup' -ErrorAction SilentlyContinue
        $cfg = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration' -ErrorAction SilentlyContinue
        $exec = if ($cfg -and $cfg.ExecutingScenario) { "$($cfg.ExecutingScenario)".Trim() } else { "" }
        if ($exec -and $exec -ne "NONE") {
            Write-Output "Click-to-Run đang thực thi tác vụ nền ($exec). Vui lòng đợi tác vụ hiện tại kết thúc."
        }
    "#;
    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    if let Ok(Ok(out)) = tokio::time::timeout(Duration::from_secs(8), cmd.output()).await {
        let msg = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if !msg.is_empty() {
            return Some(msg);
        }
    }
    None
}

async fn check_system_drive_space(required_gb: u64) -> Result<(), String> {
    let drive_letter = std::env::var("SystemDrive")
        .unwrap_or_else(|_| "C:".to_string())
        .chars()
        .next()
        .unwrap_or('C');

    let script = format!(
        "[math]::Floor((Get-PSDrive -Name '{drive_letter}' -ErrorAction Stop).Free / 1GB)"
    );
    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &script]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    if let Ok(Ok(out)) = tokio::time::timeout(Duration::from_secs(8), cmd.output()).await {
        if out.status.success() {
            let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if let Ok(free_gb) = txt.parse::<u64>() {
                if free_gb < required_gb {
                    return Err(format!(
                        "Ổ đĩa {drive_letter}: hiện chỉ còn {free_gb} GB trống, cần tối thiểu {required_gb} GB để tải và cài đặt Office ổn định."
                    ));
                }
            }
        }
    }
    Ok(())
}

async fn download_odt_with_progress(
    app: &AppHandle,
    job_id: &str,
    item: &AppItem,
    destination: &PathBuf,
) -> Result<(), String> {
    let client = Client::builder()
        .timeout(Duration::from_secs(ODT_DOWNLOAD_TIMEOUT_SECS))
        .user_agent("WinKit/0.1")
        .build()
        .map_err(|err| format!("Không thể khởi tạo kết nối tải ODT: {err}"))?;

    let mut resp = client
        .get(ODT_SETUP_URL)
        .send()
        .await
        .map_err(|err| format!("Lỗi tải Office Deployment Tool: {err}"))?;

    if !resp.status().is_success() {
        return Err(format!("CDN Microsoft trả về HTTP {}.", resp.status().as_u16()));
    }

    let total = resp.content_length().unwrap_or(7_200_000).max(1);
    let mut file = File::create(destination)
        .await
        .map_err(|err| format!("Không thể lưu setup.exe tạm: {err}"))?;

    let mut downloaded: u64 = 0;
    let mut last_pct: u8 = 10;

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|err| format!("Lỗi đọc luồng tải setup.exe: {err}"))?
    {
        file.write_all(&chunk)
            .await
            .map_err(|err| format!("Lỗi ghi setup.exe xuống ổ đĩa: {err}"))?;
        downloaded += chunk.len() as u64;
        let pct = 10 + ((downloaded as f64 / total as f64) * 9.0).round().min(9.0) as u8;
        if pct > last_pct {
            last_pct = pct;
            let mb = downloaded as f64 / (1024.0 * 1024.0);
            job_emitter::emit_running(
                app,
                job_id,
                &item.id,
                &item.name,
                JobKind::App,
                pct,
                format!("Đang tải Office Deployment Tool ({mb:.1} MB)..."),
            );
        }
    }

    file.flush()
        .await
        .map_err(|err| format!("Lỗi hoàn tất ghi setup.exe: {err}"))?;
    Ok(())
}

fn measure_office_footprint_bytes() -> u64 {
    let dirs = [
        "C:\\Program Files\\Microsoft Office",
        "C:\\Program Files (x86)\\Microsoft Office",
        "C:\\Program Files\\Common Files\\Microsoft Shared\\ClickToRun",
    ];
    dirs.iter().map(|d| dir_size_bounded(Path::new(d), 4)).sum()
}

fn dir_size_bounded(path: &Path, max_depth: usize) -> u64 {
    if !path.exists() {
        return 0;
    }
    let mut total: u64 = 0;
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    for entry in entries.flatten() {
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.is_file() {
            total = total.saturating_add(meta.len());
        } else if meta.is_dir() && max_depth > 0 {
            total = total.saturating_add(dir_size_bounded(&entry.path(), max_depth - 1));
        }
    }
    total
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_app(id: &str, profile: Option<&str>) -> AppItem {
        AppItem {
            id: id.to_string(),
            name: "Office".to_string(),
            summary: "Summary".to_string(),
            category: "Văn phòng".to_string(),
            winget_id: "Microsoft.Office".to_string(),
            icon_url: None,
            download_url: None,
            silent_args: None,
            office_profile: profile.map(str::to_string),
        }
    }

    #[test]
    fn resolves_lite_and_ltsc_profiles() {
        let lite = resolve_office_profile(&sample_app("microsoft-365-lite", Some("m365-lite"))).unwrap();
        assert_eq!(lite.product_id, "O365ProPlusRetail");
        assert!(lite.exclude_apps.contains(&"Outlook"));
        assert!(lite.exclude_apps.contains(&"Access"));

        let ltsc = resolve_office_profile(&sample_app("office-ltsc-2024", None)).unwrap();
        assert_eq!(ltsc.product_id, "ProPlus2024Volume");
        assert_eq!(ltsc.channel, "PerpetualVL2024");
        assert!(ltsc.pid_key.is_some());
    }

    #[test]
    fn builds_valid_odt_xml() {
        let spec = resolve_office_profile(&sample_app("office-ltsc-2024-lite", None)).unwrap();
        let xml = build_odt_configuration_xml(&spec, "64");
        assert!(xml.contains("OfficeClientEdition=\"64\""));
        assert!(xml.contains("Channel=\"PerpetualVL2024\""));
        assert!(xml.contains("Product ID=\"ProPlus2024Volume\""));
        assert!(xml.contains("PIDKEY=\"XJ2XN-FW8RK-P4HMP-DKDBV-GCVGB\""));
        assert!(xml.contains("<ExcludeApp ID=\"Outlook\" />"));
        assert!(xml.contains("<Display Level=\"None\" AcceptEULA=\"TRUE\" />"));
    }
}
