use std::process::Stdio;
use tokio::process::Command;

use crate::models::config::{AppConfig, PreflightReport};
use crate::services::catalog_service::probe_catalog_reachability;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(target_os = "windows")]
pub fn is_process_elevated() -> bool {
    use std::ffi::c_void;
    use std::mem::size_of;
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::Security::{
        GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
    };
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    unsafe {
        let mut token = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }

        let mut elevation = TOKEN_ELEVATION::default();
        let mut returned_len: u32 = 0;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            Some((&mut elevation as *mut TOKEN_ELEVATION).cast::<c_void>()),
            size_of::<TOKEN_ELEVATION>() as u32,
            &mut returned_len,
        )
        .is_ok();

        let _ = CloseHandle(token);
        ok && elevation.TokenIsElevated != 0
    }
}

#[cfg(not(target_os = "windows"))]
pub fn is_process_elevated() -> bool {
    false
}

#[cfg(target_os = "windows")]
pub fn detect_windows_os() -> (bool, String, String, u32) {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let key = match hklm.open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion") {
        Ok(k) => k,
        Err(_) => {
            return (false, "Không xác định".to_string(), "0".to_string(), 0);
        }
    };

    let raw_product: String = key
        .get_value("ProductName")
        .unwrap_or_else(|_| "Windows".to_string());
    let display_version: String = key
        .get_value("DisplayVersion")
        .or_else(|_| key.get_value("ReleaseId"))
        .unwrap_or_else(|_| "".to_string());
    let build_str: String = key
        .get_value("CurrentBuildNumber")
        .or_else(|_| key.get_value("CurrentBuild"))
        .unwrap_or_else(|_| "0".to_string());
    let major: u32 = key.get_value("CurrentMajorVersionNumber").unwrap_or(0);
    let build: u32 = build_str.trim().parse().unwrap_or(0);

    // Windows 11 still reports "Windows 10 ..." in ProductName; build >= 22000 identifies Windows 11.
    let os_name = if build >= 22000 {
        raw_product.replace("Windows 10", "Windows 11")
    } else {
        raw_product
    };

    let os_supported = major >= 10 || build >= 10240;
    let version_label = if display_version.is_empty() {
        format!("Build {}", build)
    } else {
        format!("{} (Build {})", display_version, build)
    };

    (os_supported, os_name, version_label, build)
}

#[cfg(not(target_os = "windows"))]
pub fn detect_windows_os() -> (bool, String, String, u32) {
    (false, std::env::consts::OS.to_string(), "N/A".to_string(), 0)
}

pub async fn detect_winget() -> (bool, Option<String>) {
    let mut cmd = Command::new("winget");
    cmd.arg("--version")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    match tokio::time::timeout(std::time::Duration::from_secs(6), cmd.output()).await {
        Ok(Ok(output)) if output.status.success() => {
            let ver = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if ver.is_empty() {
                (true, None)
            } else {
                (true, Some(ver))
            }
        }
        _ => (false, None),
    }
}

pub async fn run_preflight(config: &AppConfig) -> PreflightReport {
    let (os_supported, os_name, os_version, os_build) = detect_windows_os();
    let is_admin = is_process_elevated();
    let (winget_installed, winget_version) = detect_winget().await;
    let (catalog_reachable, catalog_error) = probe_catalog_reachability(config).await;

    let ready = os_supported && is_admin && winget_installed && catalog_reachable;

    PreflightReport {
        os_supported,
        os_name,
        os_version,
        os_build,
        is_admin,
        winget_installed,
        winget_version,
        catalog_reachable,
        catalog_url: config.catalog_base_url.clone(),
        catalog_error,
        ready,
    }
}
