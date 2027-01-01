use std::time::Duration;
use tauri::AppHandle;
use tokio::process::Command;
use tokio::time::timeout;

use crate::models::job::{JobKind, ToolDetail, ToolResult};
use crate::services::job_emitter;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub async fn activate_os(
    app: &AppHandle,
    job_id: &str,
    item_id: &str,
    item_name: &str,
) -> Result<ToolResult, String> {
    job_emitter::emit_running(
        app,
        job_id,
        item_id,
        item_name,
        JobKind::Tool,
        20,
        "Đang kiểm tra trạng thái bản quyền Windows hiện tại...",
    );

    let script = r#"
        $ErrorActionPreference = 'Stop'
        $winAppId = '55c92734-d682-4d71-983e-d6ec3f16059f'
        $os = Get-CimInstance Win32_OperatingSystem
        $sku = [int]$os.OperatingSystemSKU
        $caption = "$($os.Caption)"

        function Get-WinLicense {
            Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationId='$winAppId' AND PartialProductKey IS NOT NULL" |
                Select-Object -First 1 Name, Description, LicenseStatus, PartialProductKey, GracePeriodRemaining
        }

        $lic = Get-WinLicense
        if ($lic -and $lic.LicenseStatus -eq 1 -and $lic.GracePeriodRemaining -eq 0) {
            [PSCustomObject]@{
                Success = $true
                AlreadyLicensed = $true
                Caption = $caption
                LicenseName = "$($lic.Name)"
                PartialKey = "$($lic.PartialProductKey)"
                Method = "Bản quyền số / OEM vĩnh viễn hiện có"
                Output = "Windows đã được kích hoạt vĩnh viễn."
            } | ConvertTo-Json -Compress
            return
        }

        $gvlkMap = @{
            48  = 'W269N-WFGWX-YVC9B-4J6C9-T83GX' # Pro
            49  = 'MH37W-N47XK-V7XM9-C7227-GCQG9' # Pro N
            161 = 'NRG8B-VKK3Q-CXVCJ-9G2XF-6Q84J' # Pro for Workstations
            121 = 'NW6C2-QMPVW-D7KKK-3GKT6-VCFB2' # Education
            4   = 'NPPR9-FWDCX-D2C8J-H872K-2YT43' # Enterprise
            125 = 'M7XTQ-FN8P6-TTKYV-9D4CC-J462D' # Enterprise LTSC
            126 = '92NFX-8DJQP-P6BBQ-THF9C-7CG2H' # Enterprise N LTSC
            191 = 'KBN8V-HFGQ4-MGXVD-347P6-PDQGT' # IoT Enterprise LTSC
            7   = 'VDYBN-27WPP-V4HQT-9VMD4-VMK7H' # Server Standard
            8   = 'WX4NM-KYWYW-QJJR4-XV3QB-6XY3H' # Server Datacenter
        }

        $method = "Digital / OEM"
        $logs = @()

        # Try firmware OA3x key first if present and no active license
        $sls = Get-CimInstance SoftwareLicensingService -ErrorAction SilentlyContinue
        if ($sls -and $sls.OA3xOriginalProductKey) {
            $logs += (& cscript //nologo "$env:windir\system32\slmgr.vbs" /ipk $sls.OA3xOriginalProductKey 2>&1) -join ' '
            $logs += (& clipup -v -o 2>&1) -join ' '
            $method = "Firmware OEM OA3x + ClipUp"
        } elseif ($gvlkMap.ContainsKey($sku)) {
            $gvlk = $gvlkMap[$sku]
            $logs += (& cscript //nologo "$env:windir\system32\slmgr.vbs" /ipk $gvlk 2>&1) -join ' '
            $method = "KMS GVLK ($sku)"
        }

        $logs += (& cscript //nologo "$env:windir\system32\slmgr.vbs" /ato 2>&1) -join ' '
        $licAfter = Get-WinLicense
        $isLicensed = ($licAfter -and $licAfter.LicenseStatus -eq 1)

        [PSCustomObject]@{
            Success = [bool]$isLicensed
            AlreadyLicensed = $false
            Caption = $caption
            LicenseName = if ($licAfter) { "$($licAfter.Name)" } else { $caption }
            PartialKey = if ($licAfter) { "$($licAfter.PartialProductKey)" } else { "Không có" }
            Method = $method
            Output = ($logs -join " | ")
        } | ConvertTo-Json -Compress
    "#;

    job_emitter::emit_running(
        app,
        job_id,
        item_id,
        item_name,
        JobKind::Tool,
        60,
        "Đang xác thực giấy phép Windows...",
    );

    let (ok, stdout, stderr) = run_powershell_with_output(script, 120).await?;
    if !ok && stdout.is_empty() {
        return Err(if stderr.is_empty() {
            "Không thể chạy trình kích hoạt Windows.".to_string()
        } else {
            stderr
        });
    }

    let parsed: serde_json::Value = serde_json::from_str(&stdout).map_err(|_| {
        format!(
            "Phản hồi từ trình kích hoạt Windows không hợp lệ: {}",
            stdout.chars().take(200).collect::<String>()
        )
    })?;

    let success = parsed["Success"].as_bool().unwrap_or(false);
    let already = parsed["AlreadyLicensed"].as_bool().unwrap_or(false);
    let caption = parsed["Caption"].as_str().unwrap_or("Windows").to_string();
    let method = parsed["Method"].as_str().unwrap_or("SLMgr").to_string();
    let partial = parsed["PartialKey"].as_str().unwrap_or("N/A").to_string();
    let output_msg = parsed["Output"].as_str().unwrap_or("").trim().to_string();

    let details = vec![
        ToolDetail {
            label: "Hệ điều hành".to_string(),
            value: caption,
        },
        ToolDetail {
            label: "Trạng thái".to_string(),
            value: if success {
                if already {
                    "Đã kích hoạt sẵn (Vĩnh viễn)".to_string()
                } else {
                    "Đã kích hoạt (Licensed)".to_string()
                }
            } else {
                "Chưa kích hoạt được".to_string()
            },
        },
        ToolDetail {
            label: "Phương thức".to_string(),
            value: method,
        },
        ToolDetail {
            label: "Khóa cuối (Partial Key)".to_string(),
            value: partial,
        },
    ];

    Ok(ToolResult {
        success,
        message: if success {
            if already {
                "Windows hiện đã có bản quyền vĩnh viễn hợp lệ.".to_string()
            } else {
                "Kích hoạt bản quyền Windows thành công.".to_string()
            }
        } else if output_msg.is_empty() {
            "Không thể kích hoạt Windows (chưa tìm thấy KMS host hoặc giấy phép số hợp lệ).".to_string()
        } else {
            format!("Chưa kích hoạt được Windows: {output_msg}")
        },
        freed_bytes: None,
        output_path: None,
        details,
    })
}

pub async fn activate_office_suite(
    app: &AppHandle,
    job_id: &str,
    item_id: &str,
    item_name: &str,
) -> Result<ToolResult, String> {
    job_emitter::emit_running(
        app,
        job_id,
        item_id,
        item_name,
        JobKind::Tool,
        20,
        "Đang tìm kiếm bộ Microsoft Office và tệp chứng chỉ bản quyền...",
    );

    let script = r#"
        $ErrorActionPreference = 'SilentlyContinue'
        $officeAppId = '0ff1ce15-a989-479d-af46-f275c6370663'

        $osppPaths = @(
            "$env:ProgramFiles\Microsoft Office\root\Office16\OSPP.VBS",
            "${env:ProgramFiles(x86)}\Microsoft Office\root\Office16\OSPP.VBS",
            "$env:ProgramFiles\Microsoft Office\Office16\OSPP.VBS",
            "${env:ProgramFiles(x86)}\Microsoft Office\Office16\OSPP.VBS",
            "$env:ProgramFiles\Microsoft Office\Office15\OSPP.VBS",
            "${env:ProgramFiles(x86)}\Microsoft Office\Office15\OSPP.VBS"
        )
        $ospp = $osppPaths | Where-Object { Test-Path $_ } | Select-Object -First 1

        $c2r = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration' -ErrorAction SilentlyContinue
        $releaseIds = if ($c2r -and $c2r.ProductReleaseIds) { "$($c2r.ProductReleaseIds)" } else { "" }

        if (-not $ospp -and [string]::IsNullOrWhiteSpace($releaseIds)) {
            [PSCustomObject]@{
                Installed = $false
                Success = $false
                ReleaseIds = "Chưa cài đặt"
                OsppPath = "Không tìm thấy"
                StatusText = "Chưa cài đặt Microsoft Office"
                Output = "Không tìm thấy OSPP.VBS hoặc cấu hình Office Click-to-Run."
            } | ConvertTo-Json -Compress
            return
        }

        $licDirs = @(
            "$env:ProgramFiles\Microsoft Office\root\Licenses16",
            "${env:ProgramFiles(x86)}\Microsoft Office\root\Licenses16"
        )
        $licDir = $licDirs | Where-Object { Test-Path $_ } | Select-Object -First 1

        $logs = @()
        # Check if already licensed
        $existingLic = Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationId='$officeAppId' AND LicenseStatus=1" | Select-Object -First 1
        if ($existingLic) {
            [PSCustomObject]@{
                Installed = $true
                Success = $true
                ReleaseIds = if ($releaseIds) { $releaseIds } else { "$($existingLic.Name)" }
                OsppPath = if ($ospp) { $ospp } else { "WMI Licensing" }
                StatusText = "Đã cấp phép ($($existingLic.Name))"
                Output = "Office hiện đã có bản quyền hợp lệ."
            } | ConvertTo-Json -Compress
            return
        }

        # Install Volume KMS client certificates & GVLK when Office is C2R / VL
        if ($ospp -and $licDir) {
            $pattern = "MondoVL_KMS_Client*.xrm-ms"
            $gvlk = "HFTND-W9MK4-8B7MJ-B6C4G-XQBR2" # MondoVL / M365 KMS client key
            if ($releaseIds -match "ProPlus2024") {
                $pattern = "ProPlus2024VL_KMS_Client_AE*.xrm-ms"
                $gvlk = "XJ2XN-FW8RK-P4HMP-DKDBV-GCVGB"
            } elseif ($releaseIds -match "ProPlus2021") {
                $pattern = "ProPlus2021VL_KMS_Client_AE*.xrm-ms"
                $gvlk = "FXYTK-NJJ8C-GB6DW-3DYQT-6F7TH"
            } elseif ($releaseIds -match "ProPlus2019") {
                $pattern = "ProPlus2019VL_KMS_Client_AE*.xrm-ms"
                $gvlk = "NMMKJ-6RK4F-KMJVX-8D9MJ-6MWKP"
            }

            $certs = Get-ChildItem -Path $licDir -Filter $pattern -ErrorAction SilentlyContinue
            foreach ($cert in $certs) {
                $logs += (& cscript //nologo $ospp /inslic:$($cert.FullName) 2>&1) -join ' '
            }
            $logs += (& cscript //nologo $ospp /inpkey:$gvlk 2>&1) -join ' '
        }

        if ($ospp) {
            $act = (& cscript //nologo $ospp /act 2>&1) -join "`n"
            $dstatus = (& cscript //nologo $ospp /dstatus 2>&1) -join "`n"
            $logs += $act
            $licensedAfter = ($dstatus -match "LICENSE STATUS:\s*---LICENSED---") -or (
                [bool](Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationId='$officeAppId' AND LicenseStatus=1" | Select-Object -First 1)
            )
            [PSCustomObject]@{
                Installed = $true
                Success = [bool]$licensedAfter
                ReleaseIds = if ($releaseIds) { $releaseIds } else { "Office Desktop" }
                OsppPath = $ospp
                StatusText = if ($licensedAfter) { "Đã kích hoạt (Licensed)" } else { "Chưa kích hoạt (Cần máy chủ KMS hoặc tài khoản M365)" }
                Output = ($logs -join " | ")
            } | ConvertTo-Json -Compress
        } else {
            [PSCustomObject]@{
                Installed = $true
                Success = $false
                ReleaseIds = $releaseIds
                OsppPath = "Không tìm thấy OSPP.VBS"
                StatusText = "Thiếu OSPP.VBS"
                Output = "Không tìm thấy công cụ OSPP.VBS trong thư mục Office."
            } | ConvertTo-Json -Compress
        }
    "#;

    job_emitter::emit_running(
        app,
        job_id,
        item_id,
        item_name,
        JobKind::Tool,
        60,
        "Đang nạp chứng chỉ Volume và xác thực bản quyền Office...",
    );

    let (ok, stdout, stderr) = run_powershell_with_output(script, 180).await?;
    if !ok && stdout.is_empty() {
        return Err(if stderr.is_empty() {
            "Không thể chạy trình kích hoạt Office.".to_string()
        } else {
            stderr
        });
    }

    let parsed: serde_json::Value = serde_json::from_str(&stdout).map_err(|_| {
        format!(
            "Phản hồi từ trình kích hoạt Office không hợp lệ: {}",
            stdout.chars().take(200).collect::<String>()
        )
    })?;

    let installed = parsed["Installed"].as_bool().unwrap_or(false);
    let success = parsed["Success"].as_bool().unwrap_or(false);
    let release_ids = parsed["ReleaseIds"].as_str().unwrap_or("Không rõ").to_string();
    let ospp_path = parsed["OsppPath"].as_str().unwrap_or("N/A").to_string();
    let status_text = parsed["StatusText"].as_str().unwrap_or("Không rõ").to_string();

    let details = vec![
        ToolDetail {
            label: "Gói Office phát hiện".to_string(),
            value: release_ids,
        },
        ToolDetail {
            label: "Trạng thái".to_string(),
            value: status_text.clone(),
        },
        ToolDetail {
            label: "Trình quản lý".to_string(),
            value: ospp_path,
        },
    ];

    let message = if !installed {
        "Chưa tìm thấy Microsoft Office trên máy. Hãy cài Office ở mục Phần mềm trước.".to_string()
    } else if success {
        "Kích hoạt bản quyền Microsoft Office thành công.".to_string()
    } else {
        "Đã cài chứng chỉ Volume cho Office nhưng chưa xác thực xong giấy phép (kiểm tra máy chủ KMS hoặc tài khoản).".to_string()
    };

    Ok(ToolResult {
        success,
        message,
        freed_bytes: None,
        output_path: None,
        details,
    })
}

pub async fn check_all_activation_status(
    app: &AppHandle,
    job_id: &str,
    item_id: &str,
    item_name: &str,
) -> Result<ToolResult, String> {
    job_emitter::emit_running(
        app,
        job_id,
        item_id,
        item_name,
        JobKind::Tool,
        30,
        "Đang thu thập thông tin bản quyền Windows và Microsoft Office...",
    );

    let script = r#"
        $ErrorActionPreference = 'SilentlyContinue'
        $winAppId = '55c92734-d682-4d71-983e-d6ec3f16059f'
        $officeAppId = '0ff1ce15-a989-479d-af46-f275c6370663'

        $os = Get-CimInstance Win32_OperatingSystem
        $winLic = Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationId='$winAppId' AND PartialProductKey IS NOT NULL" | Select-Object -First 1

        $statusNames = @{
            0 = 'Unlicensed (Chưa kích hoạt)'
            1 = 'Licensed (Đã kích hoạt)'
            2 = 'OOBGrace (Đang dùng thử)'
            3 = 'OOTGrace (Hết hạn ân hạn)'
            4 = 'NonGenuineGrace'
            5 = 'Notification (Hết hạn / Cần kích hoạt)'
            6 = 'ExtendedGrace'
        }

        $winStatus = if ($winLic) {
            $s = [int]$winLic.LicenseStatus
            if ($statusNames.ContainsKey($s)) { $statusNames[$s] } else { "Trạng thái $s" }
        } else {
            "Chưa có khóa bản quyền"
        }

        $c2r = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration' -ErrorAction SilentlyContinue
        $officeReleases = if ($c2r -and $c2r.ProductReleaseIds) { "$($c2r.ProductReleaseIds)" } else { "" }
        $officeVersion = if ($c2r -and $c2r.VersionToReport) { "$($c2r.VersionToReport)" } else { "" }

        $offLic = Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationId='$officeAppId' AND PartialProductKey IS NOT NULL" | Select-Object -First 1
        $officeStatus = if ([string]::IsNullOrWhiteSpace($officeReleases) -and -not $offLic) {
            "Chưa cài đặt"
        } elseif ($offLic) {
            $s = [int]$offLic.LicenseStatus
            $label = if ($statusNames.ContainsKey($s)) { $statusNames[$s] } else { "Trạng thái $s" }
            "$label · $($offLic.Name)"
        } else {
            "Đã cài ($officeReleases), chưa nạp khóa bản quyền"
        }

        [PSCustomObject]@{
            WindowsEdition = "$($os.Caption)"
            WindowsStatus = $winStatus
            WindowsKey = if ($winLic) { "*****-$($winLic.PartialProductKey)" } else { "Không có" }
            OfficeEdition = if ($officeReleases) { "$officeReleases ($officeVersion)" } else { "Chưa cài đặt" }
            OfficeStatus = $officeStatus
        } | ConvertTo-Json -Compress
    "#;

    job_emitter::emit_running(
        app,
        job_id,
        item_id,
        item_name,
        JobKind::Tool,
        70,
        "Đang tổng hợp báo cáo bản quyền...",
    );

    let (ok, stdout, stderr) = run_powershell_with_output(script, 45).await?;
    if !ok && stdout.is_empty() {
        return Err(if stderr.is_empty() {
            "Không thể kiểm tra trạng thái bản quyền.".to_string()
        } else {
            stderr
        });
    }

    let parsed: serde_json::Value = serde_json::from_str(&stdout).map_err(|_| {
        format!(
            "Không đọc được dữ liệu bản quyền từ hệ thống: {}",
            stdout.chars().take(200).collect::<String>()
        )
    })?;

    let win_edition = parsed["WindowsEdition"].as_str().unwrap_or("Windows").to_string();
    let win_status = parsed["WindowsStatus"].as_str().unwrap_or("Không rõ").to_string();
    let win_key = parsed["WindowsKey"].as_str().unwrap_or("N/A").to_string();
    let office_edition = parsed["OfficeEdition"].as_str().unwrap_or("Chưa cài đặt").to_string();
    let office_status = parsed["OfficeStatus"].as_str().unwrap_or("Không rõ").to_string();

    let details = vec![
        ToolDetail {
            label: "Phiên bản Windows".to_string(),
            value: win_edition,
        },
        ToolDetail {
            label: "Bản quyền Windows".to_string(),
            value: format!("{win_status} ({win_key})"),
        },
        ToolDetail {
            label: "Phiên bản Office".to_string(),
            value: office_edition,
        },
        ToolDetail {
            label: "Bản quyền Office".to_string(),
            value: office_status.clone(),
        },
    ];

    Ok(ToolResult {
        success: true,
        message: format!("Windows: {win_status} | Office: {office_status}"),
        freed_bytes: None,
        output_path: None,
        details,
    })
}

async fn run_powershell_with_output(script: &str, timeout_secs: u64) -> Result<(bool, String, String), String> {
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
