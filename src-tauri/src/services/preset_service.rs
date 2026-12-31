use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use uuid::Uuid;

use crate::models::catalog::PresetItem;
use crate::models::job::ActionResult;
use crate::services::snapshot_store::data_dir;

fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('_');
    if trimmed.is_empty() {
        "winkit_preset".to_string()
    } else {
        trimmed.chars().take(48).collect()
    }
}

fn dedupe_non_empty(items: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in items {
        let trimmed = item.trim();
        if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
            out.push(trimmed.to_string());
        }
    }
    out
}

pub fn validate_preset(mut preset: PresetItem) -> Result<PresetItem, String> {
    preset.name = preset.name.trim().to_string();
    preset.summary = preset.summary.trim().to_string();
    if preset.name.is_empty() {
        return Err("Tên preset không được để trống.".to_string());
    }
    if preset.id.trim().is_empty() {
        preset.id = format!("custom-{}", &Uuid::new_v4().to_string()[..8]);
    } else {
        preset.id = preset.id.trim().to_string();
    }

    preset.app_ids = dedupe_non_empty(&preset.app_ids);
    preset.tweak_ids = dedupe_non_empty(&preset.tweak_ids);
    preset.runtime_ids = dedupe_non_empty(&preset.runtime_ids);

    if preset.app_ids.is_empty() && preset.tweak_ids.is_empty() && preset.runtime_ids.is_empty() {
        return Err("Preset phải chứa ít nhất một phần mềm, tùy chỉnh tối ưu hoặc runtime.".to_string());
    }

    Ok(preset)
}

fn resolve_export_path(preset: &PresetItem, output_path: Option<String>) -> Result<PathBuf, String> {
    if let Some(raw) = output_path {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            if p.extension().and_then(|e| e.to_str()).unwrap_or("") != "json" {
                return Err("Tệp xuất preset phải có phần mở rộng .json.".to_string());
            }
            return Ok(p);
        }
    }

    let presets_dir = data_dir()?.join("presets");
    if !presets_dir.exists() {
        fs::create_dir_all(&presets_dir)
            .map_err(|e| format!("Không thể tạo thư mục lưu preset: {}", e))?;
    }
    let filename = format!("{}.json", sanitize_filename(&preset.id));
    Ok(presets_dir.join(filename))
}

pub fn export_preset(preset: PresetItem, output_path: Option<String>) -> Result<ActionResult, String> {
    let valid = validate_preset(preset)?;
    let target_path = resolve_export_path(&valid, output_path)?;

    if let Some(parent) = target_path.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Không thể tạo thư mục đích: {}", e))?;
        }
    }

    let json = serde_json::to_string_pretty(&valid)
        .map_err(|e| format!("Không thể mã hóa preset thành JSON: {}", e))?;

    fs::write(&target_path, json)
        .map_err(|e| format!("Không thể ghi tệp preset {}: {}", target_path.display(), e))?;

    let path_str = target_path.display().to_string();
    Ok(ActionResult {
        success: true,
        message: format!("Đã xuất preset '{}' thành công.", valid.name),
        detail: None,
        path: Some(path_str),
    })
}

pub fn import_preset(
    raw_json: Option<String>,
    file_path: Option<String>,
) -> Result<PresetItem, String> {
    let content = if let Some(raw) = raw_json.filter(|s| !s.trim().is_empty()) {
        raw
    } else if let Some(path_str) = file_path.filter(|s| !s.trim().is_empty()) {
        let p = Path::new(path_str.trim());
        if !p.is_file() {
            return Err(format!("Không tìm thấy tệp preset: {}", p.display()));
        }
        fs::read_to_string(p)
            .map_err(|e| format!("Không thể đọc tệp preset {}: {}", p.display(), e))?
    } else {
        return Err("Cần cung cấp nội dung JSON hoặc đường dẫn tệp preset để nhập.".to_string());
    };

    let parsed: PresetItem = serde_json::from_str(&content)
        .map_err(|e| format!("Dữ liệu preset sai cấu trúc JSON: {}", e))?;

    validate_preset(parsed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_and_dedupes_preset() {
        let preset = PresetItem {
            id: "".to_string(),
            name: "  Văn phòng  ".to_string(),
            summary: "Cơ bản".to_string(),
            app_ids: vec!["chrome".to_string(), "chrome".to_string(), "  ".to_string()],
            tweak_ids: vec![],
            runtime_ids: vec!["vcpp".to_string()],
        };
        let valid = validate_preset(preset).unwrap();
        assert_eq!(valid.name, "Văn phòng");
        assert!(valid.id.starts_with("custom-"));
        assert_eq!(valid.app_ids, vec!["chrome".to_string()]);
    }

    #[test]
    fn rejects_empty_preset() {
        let preset = PresetItem {
            id: "empty".to_string(),
            name: "Trống".to_string(),
            summary: "".to_string(),
            app_ids: vec![],
            tweak_ids: vec![],
            runtime_ids: vec![],
        };
        assert!(validate_preset(preset).is_err());
    }
}
