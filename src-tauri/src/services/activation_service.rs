use std::time::Duration;
use tauri::AppHandle;
use tokio::process::Command;
use tokio::time::timeout;

use crate::models::job::{JobKind, ToolDetail, ToolResult};
use crate::services::job_emitter;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum OfficeChannel {
    RetailOrSubscription,
    Volume,
    Mixed,
    Unknown,
}

fn classify_office_channel(release_ids: &str, license_descriptions: &str) -> OfficeChannel {
    let rel = release_ids.to_ascii_lowercase();
    let desc = license_descriptions.to_ascii_lowercase();

    let is_retail_rel = rel.contains("retail")
        || rel.contains("o365")
        || rel.contains("homebusiness")
        || rel.contains("homestudent")
        || rel.contains("personal");
    let is_volume_rel = rel.contains("volume") || rel.contains("ltsc") || rel.contains("vl");

    let has_retail_desc =
        desc.contains("timebased_sub") || desc.contains("retail") || desc.contains("oem");
    let has_volume_desc = desc.contains("volume_kmsclient") || desc.contains("volume_mak");

    let has_retail = is_retail_rel || has_retail_desc;
    let has_volume = is_volume_rel || has_volume_desc;

    match (has_retail, has_volume) {
        (true, true) => OfficeChannel::Mixed,
        (true, false) => OfficeChannel::RetailOrSubscription,
        (false, true) => OfficeChannel::Volume,
        (false, false) => OfficeChannel::Unknown,
    }
}

fn extract_ospp_summary(raw: &str) -> String {
    let interesting_prefixes = [
        "LICENSE NAME:",
        "LICENSE STATUS:",
        "ERROR CODE:",
        "ERROR DESCRIPTION:",
        "REMAINING GRACE:",
        "DNS auto-discovery:",
        "KMS machine name",
        "<Product activation successful>",
    ];

    let lines: Vec<String> = raw
        .lines()
        .map(str::trim)
        .filter(|line| {
            let upper = line.to_ascii_uppercase();
            interesting_prefixes
                .iter()
                .any(|p| upper.starts_with(&p.to_ascii_uppercase()))
                || upper.contains("0X")
                || upper.contains("NO KEY MANAGEMENT SERVICE")
                || upper.contains("SUCCESSFUL")
        })
        .take(10)
        .map(|l| l.chars().take(180).collect::<String>())
        .collect();

    if lines.is_empty() {
        raw.lines()
            .map(str::trim)
            .filter(|l| !l.is_empty() && !l.starts_with("---"))
            .take(4)
            .collect::<Vec<_>>()
            .join(" | ")
    } else {
        lines.join(" | ")
    }
}

fn parse_windows_activation_result(parsed: &serde_json::Value) -> ToolResult {
    let success = parsed["Success"].as_bool().unwrap_or(false);
    let already = parsed["AlreadyLicensed"].as_bool().unwrap_or(false);
    let caption = parsed["Caption"].as_str().unwrap_or("Windows").to_string();
    let method = parsed["Method"].as_str().unwrap_or("SLMgr").to_string();
    let partial = parsed["PartialKey"].as_str().unwrap_or("Không có").to_string();
    let channel = parsed["Channel"].as_str().unwrap_or("").trim().to_string();
    let grace_minutes = parsed["GraceMinutes"].as_i64().unwrap_or(0);
    let output_msg = parsed["Output"].as_str().unwrap_or("").trim().to_string();

    let status_label = if success {
        if already && grace_minutes == 0 {
            "Đã kích hoạt sẵn (Vĩnh viễn)".to_string()
        } else if already {
            let days = grace_minutes / 1440;
            format!("Đã kích hoạt sẵn (còn ~{days} ngày gia hạn)")
        } else {
            "Đã kích hoạt (Licensed)".to_string()
        }
    } else {
        "Chưa kích hoạt được".to_string()
    };

    let mut details = vec![
        ToolDetail {
            label: "Hệ điều hành".to_string(),
            value: caption,
        },
        ToolDetail {
            label: "Trạng thái".to_string(),
            value: status_label,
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
    if !channel.is_empty() {
        details.push(ToolDetail {
            label: "Kênh giấy phép".to_string(),
            value: channel,
        });
    }
    if !output_msg.is_empty() && !already {
        details.push(ToolDetail {
            label: "Chi tiết chẩn đoán".to_string(),
            value: output_msg.chars().take(360).collect(),
        });
    }

    let message = if success {
        if already && grace_minutes == 0 {
            "Windows hiện đã có bản quyền vĩnh viễn hợp lệ.".to_string()
        } else if already {
            "Windows hiện đã được kích hoạt hợp lệ.".to_string()
        } else {
            "Kích hoạt bản quyền Windows thành công.".to_string()
        }
    } else if output_msg.is_empty() {
        "Chưa kích hoạt được Windows (không tìm thấy khóa OEM/Digital hoặc máy chủ KMS hợp lệ)."
            .to_string()
    } else {
        format!(
            "Chưa kích hoạt được Windows: {}",
            output_msg.chars().take(180).collect::<String>()
        )
    };

    ToolResult {
        success,
        message,
        freed_bytes: None,
        output_path: None,
        details,
    }
}

fn parse_office_activation_result(parsed: &serde_json::Value) -> ToolResult {
    let installed = parsed["Installed"].as_bool().unwrap_or(false);
    let success = parsed["Success"].as_bool().unwrap_or(false);
    let release_ids = parsed["ReleaseIds"].as_str().unwrap_or("Không rõ").to_string();
    let ospp_path = parsed["OsppPath"].as_str().unwrap_or("Không tìm thấy").to_string();
    let status_text = parsed["StatusText"].as_str().unwrap_or("Không rõ").to_string();
    let channel_text = parsed["Channel"].as_str().unwrap_or("").trim().to_string();
    let detected_channel = classify_office_channel(&release_ids, &channel_text);
    let guidance = parsed["Guidance"].as_str().unwrap_or("").trim().to_string();
    let raw_output = parsed["Output"].as_str().unwrap_or("").trim();
    let diag_summary = extract_ospp_summary(raw_output);

    let channel_display = match (detected_channel, channel_text.is_empty()) {
        (OfficeChannel::RetailOrSubscription, false) => format!("Retail/M365 · {channel_text}"),
        (OfficeChannel::RetailOrSubscription, true) => "Retail/M365".to_string(),
        (OfficeChannel::Mixed, false) => format!("Hỗn hợp Retail + Volume · {channel_text}"),
        (OfficeChannel::Mixed, true) => "Hỗn hợp Retail + Volume".to_string(),
        (OfficeChannel::Volume, false) => format!("Volume/LTSC · {channel_text}"),
        (OfficeChannel::Volume, true) => "Volume/LTSC".to_string(),
        (OfficeChannel::Unknown, false) => channel_text,
        (OfficeChannel::Unknown, true) => String::new(),
    };

    let mut details = vec![
        ToolDetail {
            label: "Gói Office phát hiện".to_string(),
            value: release_ids,
        },
        ToolDetail {
            label: "Trạng thái".to_string(),
            value: status_text,
        },
        ToolDetail {
            label: "Trình quản lý".to_string(),
            value: ospp_path,
        },
    ];
    if !channel_display.is_empty() {
        details.push(ToolDetail {
            label: "Kênh giấy phép".to_string(),
            value: channel_display,
        });
    }
    if !diag_summary.is_empty() {
        details.push(ToolDetail {
            label: "Chi tiết OSPP".to_string(),
            value: diag_summary,
        });
    }
    if !guidance.is_empty() {
        details.push(ToolDetail {
            label: "Khuyến nghị".to_string(),
            value: guidance,
        });
    }

    let message = parsed["Message"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            if !installed {
                "Chưa tìm thấy Microsoft Office trên máy. Hãy cài Office ở mục Phần mềm trước."
                    .to_string()
            } else if success {
                "Office hiện đã có bản quyền hợp lệ.".to_string()
            } else {
                "Office chưa được kích hoạt. Xem chi tiết OSPP và khuyến nghị bên dưới."
                    .to_string()
            }
        });

    ToolResult {
        success,
        message,
        freed_bytes: None,
        output_path: None,
        details,
    }
}

fn parse_all_activation_status(parsed: &serde_json::Value) -> ToolResult {
    let win_edition = parsed["WindowsEdition"].as_str().unwrap_or("Windows").to_string();
    let win_status = parsed["WindowsStatus"].as_str().unwrap_or("Không rõ").to_string();
    let win_key = parsed["WindowsKey"].as_str().unwrap_or("Không có").to_string();
    let win_channel = parsed["WindowsChannel"].as_str().unwrap_or("").trim().to_string();
    let office_edition = parsed["OfficeEdition"]
        .as_str()
        .unwrap_or("Chưa cài đặt")
        .to_string();
    let office_status = parsed["OfficeStatus"].as_str().unwrap_or("Không rõ").to_string();
    let ospp_path = parsed["OsppPath"].as_str().unwrap_or("").trim().to_string();

    let mut details = vec![
        ToolDetail {
            label: "Phiên bản Windows".to_string(),
            value: win_edition,
        },
        ToolDetail {
            label: "Bản quyền Windows".to_string(),
            value: format!("{win_status} ({win_key})"),
        },
    ];
    if !win_channel.is_empty() {
        details.push(ToolDetail {
            label: "Kênh Windows".to_string(),
            value: win_channel,
        });
    }
    details.push(ToolDetail {
        label: "Phiên bản Office".to_string(),
        value: office_edition,
    });
    details.push(ToolDetail {
        label: "Bản quyền Office".to_string(),
        value: office_status.clone(),
    });
    if !ospp_path.is_empty() {
        details.push(ToolDetail {
            label: "OSPP.VBS".to_string(),
            value: ospp_path,
        });
    }

    if let Some(licenses) = parsed["OfficeLicenses"].as_array() {
        for (idx, lic) in licenses.iter().enumerate() {
            let name = lic["Name"].as_str().unwrap_or("Office License");
            let status = lic["Status"].as_str().unwrap_or("Không rõ");
            let key = lic["PartialKey"].as_str().unwrap_or("N/A");
            let desc = lic["Description"].as_str().unwrap_or("");
            let grace_days = lic["GraceDays"].as_i64().unwrap_or(0);
            let grace_note = if grace_days > 0 {
                format!(" · còn {grace_days} ngày")
            } else {
                String::new()
            };
            details.push(ToolDetail {
                label: format!("Giấy phép Office #{}", idx + 1),
                value: format!("{status}{grace_note} · *****-{key} · {name} ({desc})"),
            });
        }
    }

    ToolResult {
        success: true,
        message: format!("Windows: {win_status} | Office: {office_status}"),
        freed_bytes: None,
        output_path: None,
        details,
    }
}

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
        [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
        $winAppId = '55c92734-d682-4d71-983e-d6ec3f16059f'
        $os = Get-CimInstance Win32_OperatingSystem
        $sku = [int]$os.OperatingSystemSKU
        $caption = "$($os.Caption)"

        function Get-WinLicense {
            Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationId='$winAppId' AND PartialProductKey IS NOT NULL" |
                Select-Object -First 1 Name, Description, LicenseStatus, PartialProductKey, GracePeriodRemaining
        }

        $lic = Get-WinLicense
        if ($lic -and $lic.LicenseStatus -eq 1) {
            [PSCustomObject]@{
                Success = $true
                AlreadyLicensed = $true
                Caption = $caption
                LicenseName = "$($lic.Name)"
                Channel = "$($lic.Description)"
                PartialKey = "$($lic.PartialProductKey)"
                GraceMinutes = [int64]$lic.GracePeriodRemaining
                Method = if ([int64]$lic.GracePeriodRemaining -eq 0) { "Bản quyền số / OEM vĩnh viễn hiện có" } else { "Giấy phép đang hoạt động" }
                Output = "Windows đã được kích hoạt."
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

        $method = "Digital / SLMgr"
        $logs = @()

        # Prefer firmware OA3x OEM key when present; otherwise do not overwrite an existing non-empty key.
        $sls = Get-CimInstance SoftwareLicensingService -ErrorAction SilentlyContinue
        if ($sls -and $sls.OA3xOriginalProductKey) {
            $logs += (& cscript //nologo "$env:windir\system32\slmgr.vbs" /ipk $sls.OA3xOriginalProductKey 2>&1) -join ' '
            $logs += (& clipup -v -o 2>&1) -join ' '
            $method = "Firmware OEM OA3x + ClipUp"
        } elseif (-not $lic -and $gvlkMap.ContainsKey($sku)) {
            $gvlk = $gvlkMap[$sku]
            $logs += (& cscript //nologo "$env:windir\system32\slmgr.vbs" /ipk $gvlk 2>&1) -join ' '
            $method = "KMS GVLK (SKU $sku)"
        } else {
            $method = "SLMgr /ato (giữ nguyên khóa hiện có)"
        }

        $logs += (& cscript //nologo "$env:windir\system32\slmgr.vbs" /ato 2>&1) -join ' '
        $licAfter = Get-WinLicense
        $isLicensed = ($licAfter -and $licAfter.LicenseStatus -eq 1)

        [PSCustomObject]@{
            Success = [bool]$isLicensed
            AlreadyLicensed = $false
            Caption = $caption
            LicenseName = if ($licAfter) { "$($licAfter.Name)" } else { $caption }
            Channel = if ($licAfter) { "$($licAfter.Description)" } else { "" }
            PartialKey = if ($licAfter) { "$($licAfter.PartialProductKey)" } else { "Không có" }
            GraceMinutes = if ($licAfter) { [int64]$licAfter.GracePeriodRemaining } else { 0 }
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

    Ok(parse_windows_activation_result(&parsed))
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
        "Đang kiểm tra phiên bản và kênh bản quyền Microsoft Office...",
    );

    let script = r#"
        $ErrorActionPreference = 'SilentlyContinue'
        [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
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

        $allLics = @(Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationId='$officeAppId' AND PartialProductKey IS NOT NULL" |
            Select-Object Name, Description, LicenseStatus, PartialProductKey, GracePeriodRemaining)

        if (-not $ospp -and [string]::IsNullOrWhiteSpace($releaseIds) -and $allLics.Count -eq 0) {
            [PSCustomObject]@{
                Installed = $false
                Success = $false
                ReleaseIds = "Chưa cài đặt"
                OsppPath = "Không tìm thấy"
                Channel = ""
                StatusText = "Chưa cài đặt Microsoft Office"
                Message = "Chưa tìm thấy Microsoft Office trên máy. Hãy cài Office ở mục Phần mềm trước."
                Guidance = "Cài Microsoft Office hoặc Microsoft 365 trước khi kích hoạt."
                Output = "Không tìm thấy OSPP.VBS hoặc cấu hình Office Click-to-Run."
            } | ConvertTo-Json -Compress
            return
        }

        $licensed = $allLics | Where-Object { $_.LicenseStatus -eq 1 } | Select-Object -First 1
        if ($licensed) {
            [PSCustomObject]@{
                Installed = $true
                Success = $true
                ReleaseIds = if ($releaseIds) { $releaseIds } else { "$($licensed.Name)" }
                OsppPath = if ($ospp) { $ospp } else { "WMI Licensing" }
                Channel = "$($licensed.Description)"
                StatusText = "Đã cấp phép ($($licensed.Name))"
                Message = "Microsoft Office hiện đã có bản quyền hợp lệ."
                Guidance = ""
                Output = "Office hiện đã có bản quyền hợp lệ."
            } | ConvertTo-Json -Compress
            return
        }

        $dstatus = if ($ospp) { (& cscript //nologo $ospp /dstatus 2>&1) -join "`n" } else { "" }
        $descCombined = ($allLics | ForEach-Object { "$($_.Description)" }) -join " | "
        $relLower = $releaseIds.ToLowerInvariant()
        $descLower = $descCombined.ToLowerInvariant()

        $isRetailOrEdu = ($relLower -match "retail|o365|homebusiness|homestudent|personal") -or ($descLower -match "timebased_sub|retail|oem")
        $hasVolumeKey = ($descLower -match "volume_kmsclient|volume_mak")
        $isExplicitVolumeRel = ($relLower -match "volume|ltsc")

        # Never overwrite a Retail/EduCloud/M365 SKU with an unroutable MondoVL GVLK.
        if ($isRetailOrEdu -and -not $isExplicitVolumeRel) {
            $statusLabel = if ($hasVolumeKey) {
                "Bản Retail/M365 đang trộn khóa Volume KMS (chưa kích hoạt)"
            } else {
                "Chưa kích hoạt (Gói Microsoft 365 / Retail)"
            }
            $guidance = if ($hasVolumeKey) {
                "Phát hiện cả giấy phép Retail/EduCloud lẫn khóa Volume KMS trên cùng bộ Office. Nếu dùng tài khoản Microsoft 365/Edu, hãy đăng nhập trong Word/Excel; hoặc cấu hình máy chủ KMS nội bộ hợp lệ của tổ chức bằng ospp.vbs /sethst."
            } else {
                "Gói $releaseIds dùng bản quyền theo tài khoản (Microsoft 365 / Education) hoặc Retail key, không phải Volume KMS. Hãy đăng nhập tài khoản Microsoft hợp lệ trong ứng dụng Office."
            }
            [PSCustomObject]@{
                Installed = $true
                Success = $false
                ReleaseIds = if ($releaseIds) { $releaseIds } else { "Office Retail/M365" }
                OsppPath = if ($ospp) { $ospp } else { "Không tìm thấy OSPP.VBS" }
                Channel = if ($descCombined) { $descCombined } else { "Retail / Subscription" }
                StatusText = $statusLabel
                Message = "Không ghi đè khóa Volume KMS lên bản $releaseIds. Cần đăng nhập tài khoản Microsoft 365/Edu hoặc cấu hình KMS host của tổ chức."
                Guidance = $guidance
                Output = $dstatus
            } | ConvertTo-Json -Compress
            return
        }

        if (-not $ospp) {
            [PSCustomObject]@{
                Installed = $true
                Success = $false
                ReleaseIds = $releaseIds
                OsppPath = "Không tìm thấy OSPP.VBS"
                Channel = $descCombined
                StatusText = "Thiếu công cụ OSPP.VBS"
                Message = "Không tìm thấy OSPP.VBS để xác thực giấy phép Volume Office."
                Guidance = "Cài lại bộ Office Volume hoặc kiểm tra thư mục Office16."
                Output = "Không tìm thấy OSPP.VBS trong thư mục Office."
            } | ConvertTo-Json -Compress
            return
        }

        $logs = @()
        # Only install Volume KMS client certs & GVLK on an explicit Volume SKU without an existing Volume key.
        if ($isExplicitVolumeRel -and -not $hasVolumeKey) {
            $licDirs = @(
                "$env:ProgramFiles\Microsoft Office\root\Licenses16",
                "${env:ProgramFiles(x86)}\Microsoft Office\root\Licenses16"
            )
            $licDir = $licDirs | Where-Object { Test-Path $_ } | Select-Object -First 1
            if ($licDir) {
                $pattern = $null
                $gvlk = $null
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
                if ($pattern -and $gvlk) {
                    $certs = Get-ChildItem -Path $licDir -Filter $pattern -ErrorAction SilentlyContinue
                    foreach ($cert in $certs) {
                        $logs += (& cscript //nologo $ospp /inslic:$($cert.FullName) 2>&1) -join ' '
                    }
                    $logs += (& cscript //nologo $ospp /inpkey:$gvlk 2>&1) -join ' '
                }
            }
        }

        $act = (& cscript //nologo $ospp /act 2>&1) -join "`n"
        $dstatusAfter = (& cscript //nologo $ospp /dstatus 2>&1) -join "`n"
        $logs += $act
        $logs += $dstatusAfter
        $licensedAfter = ($dstatusAfter -match "LICENSE STATUS:\s*---LICENSED---") -or (
            [bool](Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationId='$officeAppId' AND LicenseStatus=1" | Select-Object -First 1)
        )

        [PSCustomObject]@{
            Installed = $true
            Success = [bool]$licensedAfter
            ReleaseIds = if ($releaseIds) { $releaseIds } else { "Office Volume" }
            OsppPath = $ospp
            Channel = if ($descCombined) { $descCombined } else { "Volume" }
            StatusText = if ($licensedAfter) { "Đã kích hoạt (Licensed)" } else { "Chưa kích hoạt được (thiếu máy chủ KMS hoặc MAK key)" }
            Message = if ($licensedAfter) { "Kích hoạt bản quyền Microsoft Office thành công." } else { "Chưa xác thực được giấy phép Office Volume (kiểm tra máy chủ KMS của tổ chức hoặc khóa MAK)." }
            Guidance = if ($licensedAfter) { "" } else { "Thiết lập máy chủ KMS nội bộ bằng 'cscript ospp.vbs /sethst:<kms-host>' hoặc nhập khóa MAK hợp lệ bằng '/inpkey:<key>'." }
            Output = ($logs -join "`n")
        } | ConvertTo-Json -Compress
    "#;

    job_emitter::emit_running(
        app,
        job_id,
        item_id,
        item_name,
        JobKind::Tool,
        60,
        "Đang kiểm tra trạng thái OSPP và kênh giấy phép Office...",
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

    Ok(parse_office_activation_result(&parsed))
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
        [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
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

        $osppPaths = @(
            "$env:ProgramFiles\Microsoft Office\root\Office16\OSPP.VBS",
            "${env:ProgramFiles(x86)}\Microsoft Office\root\Office16\OSPP.VBS",
            "$env:ProgramFiles\Microsoft Office\Office16\OSPP.VBS",
            "${env:ProgramFiles(x86)}\Microsoft Office\Office16\OSPP.VBS",
            "$env:ProgramFiles\Microsoft Office\Office15\OSPP.VBS",
            "${env:ProgramFiles(x86)}\Microsoft Office\Office15\OSPP.VBS"
        )
        $ospp = $osppPaths | Where-Object { Test-Path $_ } | Select-Object -First 1

        $offLics = @(Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationId='$officeAppId' AND PartialProductKey IS NOT NULL" |
            ForEach-Object {
                $s = [int]$_.LicenseStatus
                $label = if ($statusNames.ContainsKey($s)) { $statusNames[$s] } else { "Trạng thái $s" }
                $graceDays = if ($_.GracePeriodRemaining) { [int][math]::Floor([int64]$_.GracePeriodRemaining / 1440) } else { 0 }
                [PSCustomObject]@{
                    Name = "$($_.Name)"
                    Description = "$($_.Description)"
                    LicenseStatus = $s
                    Status = $label
                    PartialKey = "$($_.PartialProductKey)"
                    GraceDays = $graceDays
                }
            })

        $primaryOffLic = ($offLics | Where-Object { $_.LicenseStatus -eq 1 } | Select-Object -First 1)
        if (-not $primaryOffLic -and $offLics.Count -gt 0) {
            $primaryOffLic = $offLics[0]
        }

        $officeStatus = if ([string]::IsNullOrWhiteSpace($officeReleases) -and $offLics.Count -eq 0) {
            "Chưa cài đặt"
        } elseif ($primaryOffLic) {
            if ($offLics.Count -gt 1) {
                "$($primaryOffLic.Status) · $($primaryOffLic.Name) (+$($offLics.Count - 1) giấy phép khác)"
            } else {
                "$($primaryOffLic.Status) · $($primaryOffLic.Name)"
            }
        } else {
            "Đã cài ($officeReleases), chưa nạp khóa bản quyền"
        }

        [PSCustomObject]@{
            WindowsEdition = "$($os.Caption)"
            WindowsStatus = $winStatus
            WindowsKey = if ($winLic) { "*****-$($winLic.PartialProductKey)" } else { "Không có" }
            WindowsChannel = if ($winLic) { "$($winLic.Description)" } else { "" }
            OfficeEdition = if ($officeReleases) { "$officeReleases ($officeVersion)" } else { "Chưa cài đặt" }
            OfficeStatus = $officeStatus
            OsppPath = if ($ospp) { $ospp } else { "Không tìm thấy" }
            OfficeLicenses = $offLics
        } | ConvertTo-Json -Depth 4 -Compress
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

    Ok(parse_all_activation_status(&parsed))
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
    use serde_json::json;

    #[test]
    fn classify_office_channel_distinguishes_retail_volume_and_mixed() {
        assert_eq!(
            classify_office_channel("O365EduCloudRetail", "Office 16, TIMEBASED_SUB channel"),
            OfficeChannel::RetailOrSubscription
        );
        assert_eq!(
            classify_office_channel(
                "O365EduCloudRetail",
                "TIMEBASED_SUB channel | VOLUME_KMSCLIENT channel"
            ),
            OfficeChannel::Mixed
        );
        assert_eq!(
            classify_office_channel("ProPlus2021Volume", "Office 16, VOLUME_KMSCLIENT channel"),
            OfficeChannel::Volume
        );
        assert_eq!(
            classify_office_channel("ProPlus2024LTSC", ""),
            OfficeChannel::Volume
        );
        assert_eq!(
            classify_office_channel("", ""),
            OfficeChannel::Unknown
        );
    }

    #[test]
    fn extract_ospp_summary_keeps_status_and_error_codes() {
        let raw = r#"
---Processing--------------------------
---------------------------------------
PRODUCT ID: 00387-70000-00000-AA611
LICENSE NAME: Office 16, Office16O365EduCloudEDUR_Subscription edition
LICENSE STATUS:  ---NOTIFICATIONS---
ERROR CODE: 0xC004F009
ERROR DESCRIPTION: The Software Licensing Service reported that the grace period expired.
DNS auto-discovery: KMS name not available
---Exiting-----------------------------
"#;
        let summary = extract_ospp_summary(raw);
        assert!(summary.contains("NOTIFICATIONS"));
        assert!(summary.contains("0xC004F009"));
        assert!(summary.contains("DNS auto-discovery"));
    }

    #[test]
    fn parse_windows_status_handles_already_licensed_oem() {
        let data = json!({
            "Success": true,
            "AlreadyLicensed": true,
            "Caption": "Microsoft Windows 11 Home Single Language",
            "Channel": "Windows(R) Operating System, OEM_DM channel",
            "PartialKey": "4C2TB",
            "GraceMinutes": 0,
            "Method": "Bản quyền số / OEM vĩnh viễn hiện có",
            "Output": "Windows đã được kích hoạt."
        });
        let res = parse_windows_activation_result(&data);
        assert!(res.success);
        assert!(res.message.contains("vĩnh viễn"));
        assert!(res.details.iter().any(|d| d.value == "4C2TB"));
        assert!(res.details.iter().any(|d| d.label == "Kênh giấy phép"));
    }

    #[test]
    fn parse_office_status_surfaces_ospp_diagnostics_and_guidance() {
        let data = json!({
            "Installed": true,
            "Success": false,
            "ReleaseIds": "O365EduCloudRetail",
            "OsppPath": "C:\\Program Files\\Microsoft Office\\root\\Office16\\OSPP.VBS",
            "Channel": "TIMEBASED_SUB channel | VOLUME_KMSCLIENT channel",
            "StatusText": "Bản Retail/M365 đang trộn khóa Volume KMS (chưa kích hoạt)",
            "Message": "Không ghi đè khóa Volume KMS lên bản O365EduCloudRetail.",
            "Guidance": "Đăng nhập tài khoản Microsoft 365/Edu hợp lệ.",
            "Output": "LICENSE STATUS: ---NOTIFICATIONS---\nERROR CODE: 0xC004F009"
        });
        let res = parse_office_activation_result(&data);
        assert!(!res.success);
        assert!(res.details.iter().any(|d| d.label == "Chi tiết OSPP" && d.value.contains("0xC004F009")));
        assert!(res.details.iter().any(|d| d.label == "Khuyến nghị"));
    }

    #[test]
    fn parse_all_activation_status_lists_multiple_office_licenses() {
        let data = json!({
            "WindowsEdition": "Microsoft Windows 11 Home Single Language",
            "WindowsStatus": "Licensed (Đã kích hoạt)",
            "WindowsKey": "*****-4C2TB",
            "WindowsChannel": "OEM_DM channel",
            "OfficeEdition": "O365EduCloudRetail (16.0.20625.20254)",
            "OfficeStatus": "Notification · Office16O365EduCloudEDUR_Subscription (+1 giấy phép khác)",
            "OsppPath": "C:\\Program Files\\Microsoft Office\\root\\Office16\\OSPP.VBS",
            "OfficeLicenses": [
                {
                    "Name": "Office 16, Office16O365EduCloudEDUR_Subscription edition",
                    "Description": "TIMEBASED_SUB channel",
                    "Status": "Notification (Hết hạn / Cần kích hoạt)",
                    "PartialKey": "JQMTH",
                    "GraceDays": 0
                },
                {
                    "Name": "Office 16, Office16MondoVL_KMS_Client edition",
                    "Description": "VOLUME_KMSCLIENT channel",
                    "Status": "OOBGrace (Đang dùng thử)",
                    "PartialKey": "XQBR2",
                    "GraceDays": 29
                }
            ]
        });
        let res = parse_all_activation_status(&data);
        assert!(res.success);
        assert!(res.details.iter().any(|d| d.label == "Giấy phép Office #1" && d.value.contains("JQMTH")));
        assert!(res.details.iter().any(|d| d.label == "Giấy phép Office #2" && d.value.contains("XQBR2")));
    }
}
