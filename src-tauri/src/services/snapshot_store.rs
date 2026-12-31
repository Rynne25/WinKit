use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::Utc;
use uuid::Uuid;

use crate::models::history::{HistoryEntry, TweakSnapshot};

const HISTORY_FILE: &str = "history.json";
const SNAPSHOTS_FILE: &str = "snapshots.json";
const MAX_HISTORY_ENTRIES: usize = 500;

static STORE_LOCK: Mutex<()> = Mutex::new(());

pub fn data_dir() -> Result<PathBuf, String> {
    let base = dirs::data_local_dir()
        .or_else(dirs::config_dir)
        .ok_or_else(|| "Không xác định được thư mục lưu trữ cục bộ (LOCALAPPDATA).".to_string())?;
    let dir = base.join("WinKit");
    if !dir.exists() {
        fs::create_dir_all(&dir)
            .map_err(|e| format!("Không thể tạo thư mục dữ liệu WinKit: {}", e))?;
    }
    Ok(dir)
}

fn atomic_write_json<T: serde::Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Đường dẫn tệp lưu trữ không hợp lệ.".to_string())?;
    if !parent.exists() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Không thể tạo thư mục lưu trữ: {}", e))?;
    }

    let serialized = serde_json::to_vec_pretty(value)
        .map_err(|e| format!("Không thể mã hóa dữ liệu JSON: {}", e))?;

    let tmp_name = format!(
        ".{}.{}.tmp",
        path.file_name().and_then(|n| n.to_str()).unwrap_or("data"),
        Uuid::new_v4()
    );
    let tmp_path = parent.join(tmp_name);

    {
        let mut file = fs::File::create(&tmp_path)
            .map_err(|e| format!("Không thể tạo tệp tạm để lưu dữ liệu: {}", e))?;
        file.write_all(&serialized)
            .map_err(|e| format!("Không thể ghi dữ liệu tạm: {}", e))?;
        file.sync_all()
            .map_err(|e| format!("Không thể đồng bộ dữ liệu xuống ổ đĩa: {}", e))?;
    }

    // On Windows, fs::rename may fail if the destination already exists; rotate via backup under STORE_LOCK.
    #[cfg(target_os = "windows")]
    {
        if path.exists() {
            let backup = parent.join(format!(
                ".{}.bak",
                path.file_name().and_then(|n| n.to_str()).unwrap_or("data")
            ));
            let _ = fs::remove_file(&backup);
            fs::rename(path, &backup)
                .map_err(|e| format!("Không thể xoay vòng tệp dữ liệu cũ: {}", e))?;
            if let Err(err) = fs::rename(&tmp_path, path) {
                let _ = fs::rename(&backup, path);
                let _ = fs::remove_file(&tmp_path);
                return Err(format!("Không thể cập nhật tệp dữ liệu: {}", err));
            }
            let _ = fs::remove_file(&backup);
            return Ok(());
        }
        return fs::rename(&tmp_path, path).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            format!("Không thể cập nhật tệp dữ liệu: {}", e)
        });
    }

    #[cfg(not(target_os = "windows"))]
    fs::rename(&tmp_path, path).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!("Không thể cập nhật tệp dữ liệu: {}", e)
    })
}

fn read_json_vec<T: serde::de::DeserializeOwned>(path: &Path) -> Result<Vec<T>, String> {
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Không thể đọc tệp {}: {}", path.display(), e))?;
    if raw.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str::<Vec<T>>(&raw)
        .map_err(|e| format!("Tệp {} bị lỗi định dạng JSON: {}", path.display(), e))
}

pub fn load_history() -> Result<Vec<HistoryEntry>, String> {
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| "Lỗi khóa đồng bộ lịch sử thao tác.".to_string())?;
    let path = data_dir()?.join(HISTORY_FILE);
    read_json_vec(&path)
}

pub fn append_history(mut entry: HistoryEntry) -> Result<HistoryEntry, String> {
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| "Lỗi khóa đồng bộ lịch sử thao tác.".to_string())?;
    let path = data_dir()?.join(HISTORY_FILE);
    let mut entries: Vec<HistoryEntry> = read_json_vec(&path).unwrap_or_default();

    if entry.id.trim().is_empty() {
        entry.id = Uuid::new_v4().to_string();
    }
    if entry.timestamp.trim().is_empty() {
        entry.timestamp = Utc::now().to_rfc3339();
    }

    entries.insert(0, entry.clone());
    if entries.len() > MAX_HISTORY_ENTRIES {
        entries.truncate(MAX_HISTORY_ENTRIES);
    }

    atomic_write_json(&path, &entries)?;
    Ok(entry)
}

pub fn mark_tweak_reverted(tweak_id: &str) -> Result<(), String> {
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| "Lỗi khóa đồng bộ lịch sử thao tác.".to_string())?;
    let path = data_dir()?.join(HISTORY_FILE);
    let mut entries: Vec<HistoryEntry> = read_json_vec(&path).unwrap_or_default();
    let mut changed = false;

    for entry in entries.iter_mut() {
        if entry.item_id == tweak_id && entry.can_revert && !entry.reverted {
            entry.reverted = true;
            changed = true;
        }
    }

    if changed {
        atomic_write_json(&path, &entries)?;
    }
    Ok(())
}

pub fn load_snapshots() -> Result<Vec<TweakSnapshot>, String> {
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| "Lỗi khóa đồng bộ ảnh chụp khôi phục.".to_string())?;
    let path = data_dir()?.join(SNAPSHOTS_FILE);
    read_json_vec(&path)
}

pub fn get_snapshot(tweak_id: &str) -> Result<Option<TweakSnapshot>, String> {
    let snapshots = load_snapshots()?;
    Ok(snapshots.into_iter().find(|s| s.tweak_id == tweak_id))
}

pub fn save_snapshot(snapshot: TweakSnapshot) -> Result<(), String> {
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| "Lỗi khóa đồng bộ ảnh chụp khôi phục.".to_string())?;
    let path = data_dir()?.join(SNAPSHOTS_FILE);
    let mut snapshots: Vec<TweakSnapshot> = read_json_vec(&path).unwrap_or_default();

    // Preserve the earliest pre-change snapshot if one already exists for this tweak.
    if !snapshots.iter().any(|s| s.tweak_id == snapshot.tweak_id) {
        snapshots.push(snapshot);
        atomic_write_json(&path, &snapshots)?;
    }
    Ok(())
}

pub fn remove_snapshot(tweak_id: &str) -> Result<(), String> {
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| "Lỗi khóa đồng bộ ảnh chụp khôi phục.".to_string())?;
    let path = data_dir()?.join(SNAPSHOTS_FILE);
    let mut snapshots: Vec<TweakSnapshot> = read_json_vec(&path).unwrap_or_default();
    let before = snapshots.len();
    snapshots.retain(|s| s.tweak_id != tweak_id);
    if snapshots.len() != before {
        atomic_write_json(&path, &snapshots)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomic_write_and_read_roundtrip() {
        let dir = std::env::temp_dir().join(format!("winkit_store_test_{}", Uuid::new_v4()));
        let file = dir.join("items.json");
        let payload = vec!["alpha".to_string(), "beta".to_string()];
        atomic_write_json(&file, &payload).unwrap();
        let loaded: Vec<String> = read_json_vec(&file).unwrap();
        assert_eq!(loaded, payload);
        let _ = fs::remove_dir_all(&dir);
    }
}
