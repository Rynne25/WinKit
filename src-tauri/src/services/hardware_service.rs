use std::collections::BTreeSet;
use std::time::Duration;

use serde::Deserialize;
use tokio::process::Command;
use tokio::time::timeout;

use crate::models::hardware::{GpuInfo, HardwareInfo};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const PROBE_TIMEOUT_SECS: u64 = 25;

#[derive(Debug, Deserialize)]
struct RawGpu {
    name: Option<String>,
    driver_version: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawHardware {
    cpu_name: Option<String>,
    ram_total_gb: Option<f64>,
    os_name: Option<String>,
    os_build: Option<u32>,
    motherboard: Option<String>,
    disk_free_gb: Option<f64>,
    disk_total_gb: Option<f64>,
    disk_summary: Option<String>,
    gpus: Option<Vec<RawGpu>>,
}

const HARDWARE_SCRIPT: &str = r#"
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$os = Get-CimInstance Win32_OperatingSystem | Select-Object -First 1
$cs = Get-CimInstance Win32_ComputerSystem | Select-Object -First 1
$bb = Get-CimInstance Win32_BaseBoard | Select-Object -First 1
$sysDrive = if ($env:SystemDrive) { $env:SystemDrive } else { 'C:' }
$disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$sysDrive'" | Select-Object -First 1
$gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object {
    [ordered]@{
        name = [string]$_.Name
        driver_version = [string]$_.DriverVersion
    }
})
$ramGb = if ($cs.TotalPhysicalMemory) { [math]::Round($cs.TotalPhysicalMemory / 1GB, 1) } else { 0 }
$freeGb = if ($disk.FreeSpace) { [math]::Round($disk.FreeSpace / 1GB, 1) } else { 0 }
$totalGb = if ($disk.Size) { [math]::Round($disk.Size / 1GB, 1) } else { 0 }
$boardParts = @($bb.Manufacturer, $bb.Product) | Where-Object { $_ -and $_.Trim() -ne '' }
$board = if ($boardParts.Count -gt 0) { $boardParts -join ' ' } else { 'Không xác định' }
$osBuild = 0
if ($os.BuildNumber) { [int]::TryParse([string]$os.BuildNumber, [ref]$osBuild) | Out-Null }
$payload = [ordered]@{
    cpu_name = if ($cpu.Name) { ([string]$cpu.Name).Trim() } else { 'Không xác định' }
    ram_total_gb = $ramGb
    os_name = if ($os.Caption) { ([string]$os.Caption).Trim() } else { 'Windows' }
    os_build = $osBuild
    motherboard = $board
    disk_free_gb = $freeGb
    disk_total_gb = $totalGb
    disk_summary = "Ổ $sysDrive còn trống $freeGb / $totalGb GB"
    gpus = $gpus
}
$payload | ConvertTo-Json -Depth 4 -Compress
"#;

pub async fn detect_hardware() -> Result<HardwareInfo, String> {
    let mut cmd = Command::new("powershell");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        HARDWARE_SCRIPT,
    ]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = timeout(Duration::from_secs(PROBE_TIMEOUT_SECS), cmd.output())
        .await
        .map_err(|_| "Quá thời gian chờ khi đọc thông tin phần cứng.".to_string())?
        .map_err(|err| format!("Không thể khởi chạy kiểm tra phần cứng: {err}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "Không thể thu thập thông tin phần cứng máy tính.".to_string()
        } else {
            format!("Lỗi đọc thông tin phần cứng: {stderr}")
        });
    }

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let raw: RawHardware = serde_json::from_str(&stdout)
        .map_err(|err| format!("Dữ liệu phần cứng trả về không hợp lệ: {err}"))?;

    let mut vendors = BTreeSet::new();
    let mut gpus = Vec::new();
    for entry in raw.gpus.unwrap_or_default() {
        let name = entry.name.unwrap_or_default().trim().to_string();
        if name.is_empty() {
            continue;
        }
        let vendor = classify_vendor(&name);
        if vendor != "other" {
            vendors.insert(vendor.to_string());
        }
        let driver_version = entry
            .driver_version
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());
        gpus.push(GpuInfo {
            name,
            vendor: vendor.to_string(),
            driver_version,
        });
    }

    let cpu_name = raw
        .cpu_name
        .unwrap_or_else(|| "Không xác định".to_string());
    let motherboard = raw
        .motherboard
        .unwrap_or_else(|| "Không xác định".to_string());

    // Include chipset/CPU vendor so matched driver links also surface AMD/Intel platforms.
    let cpu_vendor = classify_vendor(&cpu_name);
    if cpu_vendor == "amd" || cpu_vendor == "intel" {
        vendors.insert(cpu_vendor.to_string());
    }
    let board_vendor = classify_vendor(&motherboard);
    if board_vendor == "amd" || board_vendor == "intel" {
        vendors.insert(board_vendor.to_string());
    }

    let disk_free_gb = raw.disk_free_gb.unwrap_or(0.0);
    let disk_total_gb = raw.disk_total_gb.unwrap_or(0.0);
    let disk_summary = raw
        .disk_summary
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("Còn trống {disk_free_gb:.1} / {disk_total_gb:.1} GB"));

    Ok(HardwareInfo {
        cpu_name,
        ram_total_gb: raw.ram_total_gb.unwrap_or(0.0),
        os_name: raw.os_name.unwrap_or_else(|| "Windows".to_string()),
        os_build: raw.os_build.unwrap_or(0),
        motherboard,
        disk_summary,
        disk_free_gb,
        disk_total_gb,
        gpus,
        matched_driver_vendors: vendors.into_iter().collect(),
    })
}

pub fn classify_vendor(name: &str) -> &'static str {
    let lower = name.to_ascii_lowercase();
    if lower.contains("nvidia") || lower.contains("geforce") || lower.contains("quadro") || lower.contains("rtx") {
        "nvidia"
    } else if lower.contains("amd") || lower.contains("radeon") || lower.contains("ryzen") {
        "amd"
    } else if lower.contains("intel") || lower.contains("iris") || lower.contains("uhd") || lower.contains("arc ") || lower.contains("core(") {
        "intel"
    } else {
        "other"
    }
}

pub fn vendor_driver_url(vendor: &str) -> Option<&'static str> {
    match vendor.to_ascii_lowercase().as_str() {
        "nvidia" => Some("https://www.nvidia.com/Download/index.aspx"),
        "amd" => Some("https://www.amd.com/en/support/download/drivers.html"),
        "intel" => Some("https://www.intel.com/content/www/us/en/support/detect.html"),
        _ => None,
    }
}
