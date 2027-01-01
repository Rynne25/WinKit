use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use vault_core::bulk::{
    find_duplicate_groups, parse_bulk_lines, render_csv_export, render_export_template,
};
use vault_core::migration::{decode_google_auth_migration, encode_google_auth_migration, MigratedOtpEntry};
use vault_core::models::{
    sanitize_tags, AccountPayload, AccountRecord, AccountStatus, AccountUpsertRequest,
    AccountVersion, AuditLogEntry, BulkActionKind, SecurityPrefs, ServiceType, SettingsOverview,
    SnapshotSummary, Space, SpaceInput,
};
use vault_core::qr::render_qr_svg;
use vault_core::security::{
    analyze_vault_health, decrypt_vault_archive, encrypt_vault_archive, VaultArchive,
};
use vault_core::totp::{build_otpauth_uri, clean_secret, sanitize_backup_codes};

use crate::services::snapshot_store;
use crate::services::vault_service::{ArchiveExportDto, ImportResultDto};

pub const LOCAL_VAULT_FILE: &str = "local-vault.enc";
const ENVELOPE_FORMAT: &str = "WINKIT_LOCAL_VAULT_V1";
const LOCAL_CRED_TARGET: &str = "WinKit/2FAVaultLocalSession";
const LOCAL_CRED_USERNAME: &str = "WinKit";
const MAX_CRED_BLOB_BYTES: usize = 2560;
const TRASH_RETENTION_MS: i64 = 30 * 24 * 60 * 60 * 1000;
const MAX_AUDIT_LOGS: usize = 500;
const MAX_VERSIONS_PER_ACCOUNT: usize = 50;
const MAX_LOCAL_SNAPSHOTS: usize = 50;

static LOCAL_VAULT_FILE_LOCK: Mutex<()> = Mutex::new(());

pub const CLOUD_ONLY_SHARE_CREATE_ERR: &str =
    "Tính năng tạo liên kết chia sẻ một lần chỉ khả dụng ở chế độ Cloud Worker (Remote).";
pub const CLOUD_ONLY_SHARE_CONSUME_ERR: &str =
    "Tính năng mở liên kết chia sẻ yêu cầu cấu hình URL Cloud Worker (Remote).";
pub const CLOUD_ONLY_TELEGRAM_ERR: &str =
    "Tính năng thông báo Telegram Bot chỉ khả dụng ở chế độ Cloud Worker (Remote).";

fn default_schema_version() -> u32 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSnapshotRecord {
    pub id: String,
    pub label: String,
    pub storage: String,
    pub account_count: i64,
    pub size_bytes: i64,
    pub created_at: i64,
    #[serde(default)]
    pub accounts: Vec<AccountRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalVaultData {
    #[serde(default = "default_schema_version")]
    pub version: u32,
    #[serde(default)]
    pub accounts: Vec<AccountRecord>,
    #[serde(default)]
    pub spaces: Vec<Space>,
    #[serde(default)]
    pub versions: HashMap<String, Vec<AccountVersion>>,
    #[serde(default)]
    pub security_prefs: SecurityPrefs,
    #[serde(default)]
    pub audit_logs: Vec<AuditLogEntry>,
    #[serde(default)]
    pub snapshots: Vec<LocalSnapshotRecord>,
    #[serde(default)]
    pub has_duress_pin: bool,
}

impl Default for LocalVaultData {
    fn default() -> Self {
        Self {
            version: default_schema_version(),
            accounts: Vec::new(),
            spaces: Vec::new(),
            versions: HashMap::new(),
            security_prefs: SecurityPrefs::default(),
            audit_logs: Vec::new(),
            snapshots: Vec::new(),
            has_duress_pin: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LocalDecoyData {
    #[serde(default)]
    pub accounts: Vec<AccountRecord>,
    #[serde(default)]
    pub spaces: Vec<Space>,
    #[serde(default)]
    pub auto_lock_minutes: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalVaultEnvelope {
    pub format: String,
    pub primary: VaultArchive,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duress: Option<VaultArchive>,
}

#[derive(Debug, Clone)]
pub struct LocalUnlockedVault {
    pub path: PathBuf,
    pub is_decoy: bool,
    primary_pin: Option<String>,
    pub data: LocalVaultData,
    pub decoy_data: LocalDecoyData,
    duress_archive: Option<VaultArchive>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedLocalCredential {
    pin: String,
}

fn now_unix_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn random_bytes<const N: usize>() -> [u8; N] {
    let mut out = [0u8; N];
    let mut offset = 0usize;
    while offset < N {
        let u = Uuid::new_v4();
        let bytes = u.as_bytes();
        let take = (N - offset).min(bytes.len());
        out[offset..offset + take].copy_from_slice(&bytes[..take]);
        offset += take;
    }
    out
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn default_vault_path() -> Result<PathBuf, String> {
    Ok(snapshot_store::data_dir()?.join(LOCAL_VAULT_FILE))
}

pub fn has_local_vault() -> bool {
    default_vault_path().map(|p| p.exists()).unwrap_or(false)
}

fn atomic_write_bytes(path: &Path, data: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Đường dẫn tệp Local Vault không hợp lệ.".to_string())?;
    if !parent.exists() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Không thể tạo thư mục Local Vault: {e}"))?;
    }

    let tmp_name = format!(
        ".{}.{}.tmp",
        path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("local-vault"),
        Uuid::new_v4()
    );
    let tmp_path = parent.join(tmp_name);

    {
        let mut file = fs::File::create(&tmp_path)
            .map_err(|e| format!("Không thể tạo tệp tạm Local Vault: {e}"))?;
        file.write_all(data)
            .map_err(|e| format!("Không thể ghi tệp tạm Local Vault: {e}"))?;
        file.sync_all()
            .map_err(|e| format!("Không thể đồng bộ Local Vault xuống ổ đĩa: {e}"))?;
    }

    #[cfg(target_os = "windows")]
    {
        if path.exists() {
            let backup = parent.join(format!(
                ".{}.bak",
                path.file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("local-vault")
            ));
            let _ = fs::remove_file(&backup);
            fs::rename(path, &backup)
                .map_err(|e| format!("Không thể xoay vòng tệp Local Vault cũ: {e}"))?;
            if let Err(err) = fs::rename(&tmp_path, path) {
                let _ = fs::rename(&backup, path);
                let _ = fs::remove_file(&tmp_path);
                return Err(format!("Không thể cập nhật tệp Local Vault: {err}"));
            }
            let _ = fs::remove_file(&backup);
            return Ok(());
        }
        fs::rename(&tmp_path, path).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            format!("Không thể lưu tệp Local Vault: {e}")
        })
    }

    #[cfg(not(target_os = "windows"))]
    {
        fs::rename(&tmp_path, path).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            format!("Không thể lưu tệp Local Vault: {e}")
        })
    }
}

fn read_envelope(path: &Path) -> Result<LocalVaultEnvelope, String> {
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Không thể đọc tệp Local Vault: {e}"))?;
    if let Ok(env) = serde_json::from_str::<LocalVaultEnvelope>(&raw) {
        if env.format == ENVELOPE_FORMAT {
            return Ok(env);
        }
    }
    if let Ok(archive) = serde_json::from_str::<VaultArchive>(&raw) {
        return Ok(LocalVaultEnvelope {
            format: ENVELOPE_FORMAT.to_string(),
            primary: archive,
            duress: None,
        });
    }
    Err("Tệp Local Vault không đúng định dạng hoặc đã bị hỏng.".to_string())
}

fn write_envelope(path: &Path, envelope: &LocalVaultEnvelope) -> Result<(), String> {
    let _guard = LOCAL_VAULT_FILE_LOCK
        .lock()
        .map_err(|_| "Lỗi khóa đồng bộ tệp Local Vault.".to_string())?;
    let bytes = serde_json::to_vec(envelope)
        .map_err(|e| format!("Không thể tuần tự hóa Local Vault: {e}"))?;
    atomic_write_bytes(path, &bytes)
}

fn wrap_pin_passphrase(pin: &str) -> String {
    format!("winkit-local-vault-v1:{pin}")
}

fn save_vault(vault: &LocalUnlockedVault) -> Result<(), String> {
    if vault.is_decoy {
        return Err("Không khả dụng trong phiên này".to_string());
    }
    let pin = vault
        .primary_pin
        .as_deref()
        .ok_or_else(|| "Phiên Local Vault chưa được mở khóa hợp lệ.".to_string())?;

    let plaintext = serde_json::to_string(&vault.data)
        .map_err(|e| format!("Không thể tuần tự hóa dữ liệu Local Vault: {e}"))?;
    let salt: [u8; 16] = random_bytes();
    let iv: [u8; 12] = random_bytes();
    let wrapped = wrap_pin_passphrase(pin);
    let primary = encrypt_vault_archive(&plaintext, &wrapped, &salt, &iv)?;
    let envelope = LocalVaultEnvelope {
        format: ENVELOPE_FORMAT.to_string(),
        primary,
        duress: vault.duress_archive.clone(),
    };
    write_envelope(&vault.path, &envelope)
}

// ---------------------------------------------------------------------------
// Windows Credential Manager helpers (DPAPI-backed, per-user storage)
// ---------------------------------------------------------------------------

#[cfg(windows)]
fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn read_remembered_local_credential() -> Result<Option<SavedLocalCredential>, String> {
    use windows::core::PCWSTR;
    use windows::Win32::Security::Credentials::{
        CredFree, CredReadW, CREDENTIALW, CRED_TYPE_GENERIC,
    };

    let target = to_wide_null(LOCAL_CRED_TARGET);
    let mut ptr: *mut CREDENTIALW = std::ptr::null_mut();

    let read_res = unsafe { CredReadW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, 0, &mut ptr) };
    if let Err(err) = read_res {
        if err.code().0 as u32 == 0x80070490 {
            return Ok(None);
        }
        return Ok(None);
    }

    if ptr.is_null() {
        return Ok(None);
    }

    let parsed = unsafe {
        let cred = &*ptr;
        let result = if cred.CredentialBlob.is_null() || cred.CredentialBlobSize == 0 {
            None
        } else {
            let slice =
                std::slice::from_raw_parts(cred.CredentialBlob, cred.CredentialBlobSize as usize);
            let mut buf = slice.to_vec();
            let parsed = serde_json::from_slice::<SavedLocalCredential>(&buf).ok();
            buf.fill(0);
            parsed
        };
        CredFree(ptr as *const std::ffi::c_void);
        result
    };

    Ok(parsed)
}

#[cfg(not(windows))]
fn read_remembered_local_credential() -> Result<Option<SavedLocalCredential>, String> {
    Ok(None)
}

#[cfg(windows)]
fn write_remembered_local_credential(pin: &str) -> Result<(), String> {
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Security::Credentials::{
        CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC,
    };

    let mut blob = serde_json::to_vec(&SavedLocalCredential {
        pin: pin.to_string(),
    })
    .map_err(|e| format!("Không thể mã hóa phiên Local Vault để ghi nhớ: {e}"))?;
    if blob.len() > MAX_CRED_BLOB_BYTES {
        blob.fill(0);
        return Err("Dữ liệu phiên vượt quá giới hạn Windows Credential Manager.".to_string());
    }

    let mut target = to_wide_null(LOCAL_CRED_TARGET);
    let mut username = to_wide_null(LOCAL_CRED_USERNAME);

    let cred = CREDENTIALW {
        Flags: Default::default(),
        Type: CRED_TYPE_GENERIC,
        TargetName: PWSTR(target.as_mut_ptr()),
        Comment: PWSTR::null(),
        LastWritten: Default::default(),
        CredentialBlobSize: blob.len() as u32,
        CredentialBlob: blob.as_mut_ptr(),
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        AttributeCount: 0,
        Attributes: std::ptr::null_mut(),
        TargetAlias: PWSTR::null(),
        UserName: PWSTR(username.as_mut_ptr()),
    };

    let result = unsafe { CredWriteW(&cred, 0) };
    let _ = PCWSTR(target.as_ptr());
    blob.fill(0);
    result.map_err(|e| format!("Không thể lưu phiên Local Vault vào Windows Credential Manager: {e}"))
}

#[cfg(not(windows))]
fn write_remembered_local_credential(_pin: &str) -> Result<(), String> {
    Ok(())
}

pub fn delete_remembered_local_credential() {
    #[cfg(windows)]
    {
        use windows::core::PCWSTR;
        use windows::Win32::Security::Credentials::{CredDeleteW, CRED_TYPE_GENERIC};

        let target = to_wide_null(LOCAL_CRED_TARGET);
        let _ = unsafe { CredDeleteW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, 0) };
    }
}

pub fn has_remembered_local_credential() -> bool {
    matches!(read_remembered_local_credential(), Ok(Some(_)))
}

pub fn try_load_remembered_pin() -> Option<String> {
    read_remembered_local_credential()
        .ok()
        .flatten()
        .map(|c| c.pin)
        .filter(|p| !p.is_empty())
}

pub fn store_remembered_pin(pin: &str) -> Result<(), String> {
    write_remembered_local_credential(pin)
}

// ---------------------------------------------------------------------------
// Internal record helpers
// ---------------------------------------------------------------------------

fn push_audit(
    data: &mut LocalVaultData,
    event_type: &str,
    target_id: Option<&str>,
    meta_json: &str,
    now: i64,
) {
    let entry = AuditLogEntry {
        id: Uuid::new_v4().to_string(),
        event_type: event_type.to_string(),
        target_id: target_id.map(str::to_string),
        ip_hash: Some("local".to_string()),
        user_agent: Some("WinKit Local Vault".to_string()),
        meta_json: meta_json.to_string(),
        created_at: now,
    };
    data.audit_logs.insert(0, entry);
    if data.audit_logs.len() > MAX_AUDIT_LOGS {
        data.audit_logs.truncate(MAX_AUDIT_LOGS);
    }
}

fn purge_expired_trash(data: &mut LocalVaultData, now: i64) -> bool {
    let cutoff = now - TRASH_RETENTION_MS;
    let mut removed_ids = Vec::new();
    let before = data.accounts.len();
    data.accounts.retain(|acc| {
        let expired = acc.deleted_at.map(|d| d < cutoff).unwrap_or(false);
        if expired {
            removed_ids.push(acc.id.clone());
        }
        !expired
    });
    for id in removed_ids {
        data.versions.remove(&id);
    }
    data.accounts.len() != before
}

fn recompute_duplicate_counts(accounts: &mut [AccountRecord]) {
    let mut counts: HashMap<String, usize> = HashMap::new();
    for acc in accounts.iter() {
        if acc.deleted_at.is_none() && !acc.is_decoy {
            *counts.entry(acc.email.trim().to_lowercase()).or_insert(0) += 1;
        }
    }
    for acc in accounts.iter_mut() {
        acc.duplicate_count = counts
            .get(&acc.email.trim().to_lowercase())
            .copied()
            .unwrap_or(1);
    }
}

#[allow(clippy::too_many_arguments)]
fn build_record_from_payload(
    id: String,
    payload: AccountPayload,
    pinned: bool,
    status: AccountStatus,
    tags: Vec<String>,
    space_id: Option<String>,
    service_type: ServiceType,
    is_decoy: bool,
    now: i64,
) -> AccountRecord {
    let cleaned = clean_secret(&payload.secret);
    let clean_sec = cleaned.cleaned;
    let stripped_chars = cleaned.stripped;
    let mut payload = payload;
    payload.secret = clean_sec.clone();
    payload.backup_codes = sanitize_backup_codes(&payload.backup_codes);
    payload.otp = payload.otp.sanitized();

    AccountRecord {
        id,
        email: payload.email,
        password: payload.password,
        secret: clean_sec.clone(),
        clean_secret: clean_sec,
        stripped_chars,
        note: payload.note,
        backup_codes: payload.backup_codes,
        recovery_email: payload.recovery_email,
        recovery_phone: payload.recovery_phone,
        birth_date: payload.birth_date,
        created_hint: payload.created_hint,
        source: payload.source,
        proxy_hint: payload.proxy_hint,
        app_passwords: payload.app_passwords,
        custom_fields: payload.custom_fields,
        otp: payload.otp,
        pinned,
        status,
        tags: sanitize_tags(&tags),
        space_id,
        service_type,
        is_decoy,
        last_checked_at: None,
        deleted_at: None,
        duplicate_count: 1,
        created_at: now,
        updated_at: now,
    }
}

fn record_to_payload(acc: &AccountRecord) -> AccountPayload {
    AccountPayload {
        email: acc.email.clone(),
        password: acc.password.clone(),
        secret: acc.secret.clone(),
        note: acc.note.clone(),
        backup_codes: acc.backup_codes.clone(),
        recovery_email: acc.recovery_email.clone(),
        recovery_phone: acc.recovery_phone.clone(),
        birth_date: acc.birth_date.clone(),
        created_hint: acc.created_hint.clone(),
        source: acc.source.clone(),
        proxy_hint: acc.proxy_hint.clone(),
        app_passwords: acc.app_passwords.clone(),
        custom_fields: acc.custom_fields.clone(),
        otp: acc.otp.clone(),
    }
}

fn save_account_version(
    data: &mut LocalVaultData,
    acc: &AccountRecord,
    reason: &str,
    now: i64,
) {
    let entry = AccountVersion {
        id: Uuid::new_v4().to_string(),
        account_id: acc.id.clone(),
        reason: reason.to_string(),
        status: acc.status.clone(),
        tags: acc.tags.clone(),
        payload: record_to_payload(acc),
        created_at: now,
    };
    let list = data.versions.entry(acc.id.clone()).or_default();
    list.insert(0, entry);
    if list.len() > MAX_VERSIONS_PER_ACCOUNT {
        list.truncate(MAX_VERSIONS_PER_ACCOUNT);
    }
}

fn create_local_snapshot_internal(
    data: &mut LocalVaultData,
    label: &str,
    now: i64,
) -> Result<SnapshotSummary, String> {
    let active: Vec<AccountRecord> = data
        .accounts
        .iter()
        .filter(|a| !a.is_decoy && a.deleted_at.is_none())
        .cloned()
        .collect();
    let json = serde_json::to_vec(&active)
        .map_err(|e| format!("Không thể tuần tự hóa bản chụp: {e}"))?;
    let id = Uuid::new_v4().to_string();
    let account_count = active.len() as i64;
    let size_bytes = json.len() as i64;
    let record = LocalSnapshotRecord {
        id: id.clone(),
        label: label.to_string(),
        storage: "local".to_string(),
        account_count,
        size_bytes,
        created_at: now,
        accounts: active,
    };
    data.snapshots.insert(0, record);
    if data.snapshots.len() > MAX_LOCAL_SNAPSHOTS {
        data.snapshots.truncate(MAX_LOCAL_SNAPSHOTS);
    }
    Ok(SnapshotSummary {
        id,
        label: label.to_string(),
        storage: "local".to_string(),
        account_count,
        size_bytes,
        created_at: now,
    })
}

fn require_primary(vault: &LocalUnlockedVault) -> Result<(), String> {
    if vault.is_decoy {
        return Err("Không khả dụng trong phiên này".to_string());
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Public Local Vault operations (testable on arbitrary Path)
// ---------------------------------------------------------------------------

pub fn unlock_or_init_at(path: &Path, pin: &str) -> Result<LocalUnlockedVault, String> {
    if pin.trim().is_empty() {
        return Err("Vui lòng nhập mã PIN để mở khóa 2FA Vault.".to_string());
    }

    let now = now_unix_millis();

    if !path.exists() {
        if pin.chars().count() < 4 {
            return Err("Mã PIN Local Vault tối thiểu 4 ký tự.".to_string());
        }
        let mut data = LocalVaultData::default();
        push_audit(&mut data, "local_vault_init", None, "{}", now);
        push_audit(&mut data, "login_ok", None, r#"{"mode":"local"}"#, now);
        let vault = LocalUnlockedVault {
            path: path.to_path_buf(),
            is_decoy: false,
            primary_pin: Some(pin.to_string()),
            data,
            decoy_data: LocalDecoyData::default(),
            duress_archive: None,
        };
        save_vault(&vault)?;
        return Ok(vault);
    }

    let envelope = read_envelope(path)?;
    let wrapped_pin = wrap_pin_passphrase(pin);
    if let Ok(plain) = decrypt_vault_archive(&envelope.primary, &wrapped_pin) {
        let mut data: LocalVaultData = serde_json::from_str(&plain)
            .map_err(|e| format!("Dữ liệu Local Vault không hợp lệ: {e}"))?;
        data.has_duress_pin = envelope.duress.is_some();
        let _purged = purge_expired_trash(&mut data, now);
        push_audit(&mut data, "login_ok", None, r#"{"mode":"local"}"#, now);
        let vault = LocalUnlockedVault {
            path: path.to_path_buf(),
            is_decoy: false,
            primary_pin: Some(pin.to_string()),
            data,
            decoy_data: LocalDecoyData::default(),
            duress_archive: envelope.duress,
        };
        save_vault(&vault)?;
        return Ok(vault);
    }

    if let Some(ref duress_arc) = envelope.duress {
        if let Ok(decoy_plain) = decrypt_vault_archive(duress_arc, &wrapped_pin) {
            let decoy_data: LocalDecoyData =
                serde_json::from_str(&decoy_plain).unwrap_or_default();
            return Ok(LocalUnlockedVault {
                path: path.to_path_buf(),
                is_decoy: true,
                primary_pin: None,
                data: LocalVaultData::default(),
                decoy_data,
                duress_archive: Some(duress_arc.clone()),
            });
        }
    }

    Err("Mã PIN không chính xác.".to_string())
}

pub fn list_accounts(vault: &LocalUnlockedVault, trash: bool) -> serde_json::Value {
    let now = now_unix_millis();
    if vault.is_decoy {
        let accounts = if trash {
            Vec::new()
        } else {
            vault.decoy_data.accounts.clone()
        };
        return serde_json::json!({
            "accounts": accounts,
            "isDecoy": true,
            "serverTime": now,
        });
    }

    let mut all = vault.data.accounts.clone();
    recompute_duplicate_counts(&mut all);

    let mut filtered: Vec<AccountRecord> = all
        .into_iter()
        .filter(|a| {
            !a.is_decoy
                && if trash {
                    a.deleted_at.is_some()
                } else {
                    a.deleted_at.is_none()
                }
        })
        .collect();

    filtered.sort_by(|a, b| {
        b.pinned
            .cmp(&a.pinned)
            .then_with(|| b.updated_at.cmp(&a.updated_at))
    });

    serde_json::json!({
        "accounts": filtered,
        "isDecoy": false,
        "serverTime": now,
    })
}

pub fn create_account(
    vault: &mut LocalUnlockedVault,
    body: AccountUpsertRequest,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let email = body.email.trim().to_string();
    if email.is_empty() || email.chars().count() > 256 {
        return Err("Email không được để trống".to_string());
    }

    let now = now_unix_millis();
    let id = Uuid::new_v4().to_string();
    let payload = AccountPayload {
        email,
        password: body.password.unwrap_or_default(),
        secret: body.secret.unwrap_or_default().trim().to_string(),
        note: body.note.unwrap_or_default().trim().chars().take(2000).collect(),
        backup_codes: sanitize_backup_codes(&body.backup_codes.unwrap_or_default()),
        recovery_email: body.recovery_email.unwrap_or_default(),
        recovery_phone: body.recovery_phone.unwrap_or_default(),
        birth_date: body.birth_date.unwrap_or_default(),
        created_hint: body.created_hint.unwrap_or_default(),
        source: body.source.unwrap_or_default(),
        proxy_hint: body.proxy_hint.unwrap_or_default(),
        app_passwords: body.app_passwords.unwrap_or_default(),
        custom_fields: body.custom_fields.unwrap_or_default(),
        otp: body.otp.unwrap_or_default().sanitized(),
    };
    let space_id = body.space_id.filter(|s| !s.trim().is_empty());
    let record = build_record_from_payload(
        id.clone(),
        payload,
        body.pinned.unwrap_or(false),
        body.status.unwrap_or_default(),
        body.tags.unwrap_or_default(),
        space_id,
        body.service_type.unwrap_or_default(),
        body.is_decoy.unwrap_or(false),
        now,
    );

    vault.data.accounts.insert(0, record);
    push_audit(&mut vault.data, "account_create", Some(&id), "{}", now);
    save_vault(vault)?;
    Ok(serde_json::json!({ "ok": true, "id": id }))
}

pub fn update_account(
    vault: &mut LocalUnlockedVault,
    id: &str,
    body: AccountUpsertRequest,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let now = now_unix_millis();
    let idx = vault
        .data
        .accounts
        .iter()
        .position(|a| a.id == id)
        .ok_or_else(|| "Không tìm thấy tài khoản".to_string())?;

    let existing = vault.data.accounts[idx].clone();
    save_account_version(&mut vault.data, &existing, "update", now);

    let payload = AccountPayload {
        email: if body.email.trim().is_empty() {
            existing.email.clone()
        } else {
            body.email.trim().to_string()
        },
        password: body.password.unwrap_or(existing.password),
        secret: body.secret.unwrap_or(existing.secret),
        note: body.note.unwrap_or(existing.note),
        backup_codes: sanitize_backup_codes(&body.backup_codes.unwrap_or(existing.backup_codes)),
        recovery_email: body.recovery_email.unwrap_or(existing.recovery_email),
        recovery_phone: body.recovery_phone.unwrap_or(existing.recovery_phone),
        birth_date: body.birth_date.unwrap_or(existing.birth_date),
        created_hint: body.created_hint.unwrap_or(existing.created_hint),
        source: body.source.unwrap_or(existing.source),
        proxy_hint: body.proxy_hint.unwrap_or(existing.proxy_hint),
        app_passwords: body.app_passwords.unwrap_or(existing.app_passwords),
        custom_fields: body.custom_fields.unwrap_or(existing.custom_fields),
        otp: body.otp.unwrap_or(existing.otp).sanitized(),
    };
    let pinned = body.pinned.unwrap_or(existing.pinned);
    let status = body.status.unwrap_or(existing.status);
    let tags = sanitize_tags(&body.tags.unwrap_or(existing.tags));
    let space_id = match body.space_id.as_deref() {
        Some("") => None,
        Some(s) => Some(s.to_string()),
        None => existing.space_id,
    };
    let service_type = body.service_type.unwrap_or(existing.service_type);
    let is_decoy = body.is_decoy.unwrap_or(existing.is_decoy);

    let mut updated = build_record_from_payload(
        existing.id,
        payload,
        pinned,
        status,
        tags,
        space_id,
        service_type,
        is_decoy,
        now,
    );
    updated.created_at = existing.created_at;
    updated.last_checked_at = existing.last_checked_at;
    updated.deleted_at = existing.deleted_at;

    vault.data.accounts[idx] = updated;
    push_audit(&mut vault.data, "account_update", Some(id), "{}", now);
    save_vault(vault)?;
    Ok(serde_json::json!({ "ok": true, "id": id }))
}

pub fn delete_account(
    vault: &mut LocalUnlockedVault,
    id: &str,
    hard: bool,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let now = now_unix_millis();
    let idx = vault
        .data
        .accounts
        .iter()
        .position(|a| a.id == id)
        .ok_or_else(|| "Không tìm thấy tài khoản".to_string())?;

    if hard {
        vault.data.accounts.remove(idx);
        vault.data.versions.remove(id);
    } else {
        vault.data.accounts[idx].deleted_at = Some(now);
        vault.data.accounts[idx].updated_at = now;
    }

    push_audit(
        &mut vault.data,
        if hard {
            "account_hard_delete"
        } else {
            "account_trash"
        },
        Some(id),
        "{}",
        now,
    );
    save_vault(vault)?;
    Ok(serde_json::json!({ "ok": true, "id": id }))
}

pub fn restore_account(
    vault: &mut LocalUnlockedVault,
    id: &str,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let now = now_unix_millis();
    let acc = vault
        .data
        .accounts
        .iter_mut()
        .find(|a| a.id == id)
        .ok_or_else(|| "Không tìm thấy tài khoản".to_string())?;
    acc.deleted_at = None;
    acc.updated_at = now;
    push_audit(&mut vault.data, "account_restore", Some(id), "{}", now);
    save_vault(vault)?;
    Ok(serde_json::json!({ "ok": true }))
}

pub fn mark_checked(
    vault: &mut LocalUnlockedVault,
    id: &str,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let now = now_unix_millis();
    let acc = vault
        .data
        .accounts
        .iter_mut()
        .find(|a| a.id == id)
        .ok_or_else(|| "Không tìm thấy tài khoản".to_string())?;
    acc.last_checked_at = Some(now);
    acc.updated_at = now;
    save_vault(vault)?;
    Ok(serde_json::json!({ "ok": true }))
}

pub fn get_account_qr(
    vault: &LocalUnlockedVault,
    id: &str,
) -> Result<serde_json::Value, String> {
    let source_list = if vault.is_decoy {
        &vault.decoy_data.accounts
    } else {
        &vault.data.accounts
    };
    let acc = source_list
        .iter()
        .find(|a| a.id == id)
        .ok_or_else(|| "Không tìm thấy tài khoản".to_string())?;
    if acc.secret.trim().is_empty() {
        return Err("Tài khoản chưa có mã bí mật 2FA".to_string());
    }
    let uri = build_otpauth_uri(&acc.email, &acc.secret, &acc.service_type, &acc.otp)?;
    let svg = render_qr_svg(&uri, 2)?;
    Ok(serde_json::json!({
        "svg": svg,
        "uri": uri,
        "cleanSecret": clean_secret(&acc.secret).cleaned,
    }))
}

pub fn get_account_versions(
    vault: &LocalUnlockedVault,
    id: &str,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let versions = vault
        .data
        .versions
        .get(id)
        .cloned()
        .unwrap_or_default();
    Ok(serde_json::json!({ "versions": versions }))
}

pub fn list_spaces(vault: &LocalUnlockedVault) -> Vec<Space> {
    if vault.is_decoy {
        return vault.decoy_data.spaces.clone();
    }
    let mut spaces = vault.data.spaces.clone();
    spaces.sort_by(|a, b| {
        a.sort_order
            .cmp(&b.sort_order)
            .then_with(|| a.created_at.cmp(&b.created_at))
    });
    spaces
}

pub fn create_space(vault: &mut LocalUnlockedVault, input: SpaceInput) -> Result<Space, String> {
    require_primary(vault)?;
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err("Tên không gian (Space) không được để trống.".to_string());
    }
    let now = now_unix_millis();
    let space = Space {
        id: Uuid::new_v4().to_string(),
        name,
        icon: if input.icon.trim().is_empty() {
            "shield".to_string()
        } else {
            input.icon.trim().to_string()
        },
        color: if input.color.trim().is_empty() {
            "#9156ff".to_string()
        } else {
            input.color.trim().to_string()
        },
        sort_order: input.sort_order,
        created_at: now,
    };
    vault.data.spaces.push(space.clone());
    save_vault(vault)?;
    Ok(space)
}

pub fn delete_space(
    vault: &mut LocalUnlockedVault,
    id: &str,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    vault.data.spaces.retain(|s| s.id != id);
    for acc in &mut vault.data.accounts {
        if acc.space_id.as_deref() == Some(id) {
            acc.space_id = None;
        }
    }
    save_vault(vault)?;
    Ok(serde_json::json!({ "ok": true }))
}

pub fn import_accounts(
    vault: &mut LocalUnlockedVault,
    accounts: Vec<AccountUpsertRequest>,
) -> Result<ImportResultDto, String> {
    require_primary(vault)?;
    let now = now_unix_millis();
    let mut imported = 0usize;
    let mut failed = 0usize;
    let mut errors = Vec::new();

    for (idx, body) in accounts.into_iter().enumerate() {
        let email = body.email.trim().to_string();
        if email.is_empty() || email.chars().count() > 256 {
            failed += 1;
            errors.push(format!("#{}: Email không được để trống.", idx + 1));
            continue;
        }
        let id = Uuid::new_v4().to_string();
        let payload = AccountPayload {
            email,
            password: body.password.unwrap_or_default(),
            secret: body.secret.unwrap_or_default().trim().to_string(),
            note: body.note.unwrap_or_default().trim().chars().take(2000).collect(),
            backup_codes: sanitize_backup_codes(&body.backup_codes.unwrap_or_default()),
            recovery_email: body.recovery_email.unwrap_or_default(),
            recovery_phone: body.recovery_phone.unwrap_or_default(),
            birth_date: body.birth_date.unwrap_or_default(),
            created_hint: body.created_hint.unwrap_or_default(),
            source: body.source.unwrap_or_default(),
            proxy_hint: body.proxy_hint.unwrap_or_default(),
            app_passwords: body.app_passwords.unwrap_or_default(),
            custom_fields: body.custom_fields.unwrap_or_default(),
            otp: body.otp.unwrap_or_default().sanitized(),
        };
        let space_id = body.space_id.filter(|s| !s.trim().is_empty());
        let record = build_record_from_payload(
            id,
            payload,
            body.pinned.unwrap_or(false),
            body.status.unwrap_or_default(),
            body.tags.unwrap_or_default(),
            space_id,
            body.service_type.unwrap_or_default(),
            body.is_decoy.unwrap_or(false),
            now,
        );
        vault.data.accounts.insert(0, record);
        imported += 1;
    }

    if imported > 0 {
        push_audit(
            &mut vault.data,
            "bulk_import",
            None,
            &format!(r#"{{"imported":{imported}}}"#),
            now,
        );
        save_vault(vault)?;
    }

    Ok(ImportResultDto {
        imported,
        failed,
        errors,
    })
}

pub fn import_bulk(
    vault: &mut LocalUnlockedVault,
    text: String,
    tags: Vec<String>,
    space_id: Option<String>,
    replace_all: bool,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("Danh sách import trống".to_string());
    }

    let now = now_unix_millis();
    if replace_all {
        let _ = create_local_snapshot_internal(&mut vault.data, "auto-before-import-replace", now);
        for acc in &mut vault.data.accounts {
            if !acc.is_decoy && acc.deleted_at.is_none() {
                acc.deleted_at = Some(now);
                acc.updated_at = now;
            }
        }
    }

    let base_tags = sanitize_tags(&tags);
    let clean_space_id = space_id.filter(|s| !s.trim().is_empty());
    let mut imported = 0usize;

    if trimmed.starts_with("otpauth-migration://") {
        let entries = decode_google_auth_migration(trimmed)?;
        for entry in entries {
            let payload = AccountPayload {
                email: entry.name,
                secret: entry.secret,
                otp: entry.otp,
                ..Default::default()
            };
            let record = build_record_from_payload(
                Uuid::new_v4().to_string(),
                payload,
                false,
                AccountStatus::Live,
                base_tags.clone(),
                clean_space_id.clone(),
                ServiceType::Google,
                false,
                now,
            );
            vault.data.accounts.insert(0, record);
            imported += 1;
        }
    } else {
        for line in parse_bulk_lines(trimmed) {
            let payload = AccountPayload {
                email: line.email,
                password: line.password,
                secret: line.secret,
                note: line.note,
                recovery_email: line.recovery_email,
                otp: line.otp,
                ..Default::default()
            };
            let record = build_record_from_payload(
                Uuid::new_v4().to_string(),
                payload,
                false,
                AccountStatus::Live,
                base_tags.clone(),
                clean_space_id.clone(),
                line.service_type,
                false,
                now,
            );
            vault.data.accounts.insert(0, record);
            imported += 1;
        }
    }

    push_audit(
        &mut vault.data,
        "bulk_import",
        None,
        &format!(r#"{{"imported":{imported}}}"#),
        now,
    );
    save_vault(vault)?;
    Ok(serde_json::json!({ "ok": true, "imported": imported }))
}

pub fn bulk_action(
    vault: &mut LocalUnlockedVault,
    ids: Vec<String>,
    action: BulkActionKind,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let now = now_unix_millis();
    if matches!(
        action,
        BulkActionKind::SoftDelete | BulkActionKind::HardDelete
    ) && ids.len() >= 3
    {
        let _ = create_local_snapshot_internal(&mut vault.data, "auto-before-bulk-delete", now);
    }

    let id_set: HashSet<String> = ids.iter().cloned().collect();
    let mut affected = 0usize;

    match &action {
        BulkActionKind::HardDelete => {
            let before = vault.data.accounts.len();
            vault.data.accounts.retain(|a| !id_set.contains(&a.id));
            affected = before - vault.data.accounts.len();
            for id in &ids {
                vault.data.versions.remove(id);
            }
        }
        _ => {
            for acc in &mut vault.data.accounts {
                if !id_set.contains(&acc.id) {
                    continue;
                }
                match &action {
                    BulkActionKind::SoftDelete => {
                        acc.deleted_at = Some(now);
                        acc.updated_at = now;
                        affected += 1;
                    }
                    BulkActionKind::Restore => {
                        acc.deleted_at = None;
                        acc.updated_at = now;
                        affected += 1;
                    }
                    BulkActionKind::MarkChecked => {
                        acc.last_checked_at = Some(now);
                        acc.updated_at = now;
                        affected += 1;
                    }
                    BulkActionKind::SetStatus { status } => {
                        acc.status = AccountStatus::from_lossy(status);
                        acc.updated_at = now;
                        affected += 1;
                    }
                    BulkActionKind::Pin { pinned } => {
                        acc.pinned = *pinned;
                        acc.updated_at = now;
                        affected += 1;
                    }
                    BulkActionKind::MoveSpace { space_id } => {
                        acc.space_id = space_id.clone().filter(|s| !s.trim().is_empty());
                        acc.updated_at = now;
                        affected += 1;
                    }
                    BulkActionKind::AddTag { tag } => {
                        let mut tags = acc.tags.clone();
                        tags.push(tag.clone());
                        acc.tags = sanitize_tags(&tags);
                        acc.updated_at = now;
                        affected += 1;
                    }
                    BulkActionKind::RemoveTag { tag } => {
                        let lower = tag.trim().to_lowercase();
                        acc.tags.retain(|t| t.to_lowercase() != lower);
                        acc.updated_at = now;
                        affected += 1;
                    }
                    BulkActionKind::HardDelete => {}
                }
            }
        }
    }

    if affected > 0 {
        save_vault(vault)?;
    }
    Ok(serde_json::json!({ "ok": true, "affected": affected }))
}

pub fn export_data(
    vault: &mut LocalUnlockedVault,
    format: String,
    template: String,
    passphrase: String,
    ids: Vec<String>,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let mut accounts: Vec<AccountRecord> = vault
        .data
        .accounts
        .iter()
        .filter(|a| !a.is_decoy && a.deleted_at.is_none())
        .cloned()
        .collect();
    if !ids.is_empty() {
        let id_set: HashSet<String> = ids.into_iter().collect();
        accounts.retain(|a| id_set.contains(&a.id));
    }

    let content = match format.as_str() {
        "csv" => render_csv_export(&accounts),
        "json" => serde_json::to_string_pretty(&accounts)
            .map_err(|e| format!("Không thể xuất JSON: {e}"))?,
        "migration" => {
            let entries: Vec<MigratedOtpEntry> = accounts
                .iter()
                .filter(|a| !a.clean_secret.is_empty())
                .map(|a| MigratedOtpEntry {
                    name: a.email.clone(),
                    issuer: a.service_type.issuer_label().into(),
                    secret: a.clean_secret.clone(),
                    otp: a.otp.clone(),
                })
                .collect();
            encode_google_auth_migration(&entries)?
        }
        "encrypted" => {
            if passphrase.chars().count() < 6 {
                return Err("Mật khẩu file backup tối thiểu 6 ký tự".to_string());
            }
            let plain = serde_json::to_string(&accounts)
                .map_err(|e| format!("Không thể tuần tự hóa dữ liệu backup: {e}"))?;
            let salt: [u8; 16] = random_bytes();
            let iv: [u8; 12] = random_bytes();
            let enc = encrypt_vault_archive(&plain, &passphrase, &salt, &iv)?;
            serde_json::to_string_pretty(&enc)
                .map_err(|e| format!("Không thể xuất bản sao lưu mã hóa: {e}"))?
        }
        _ => render_export_template(&accounts, &template),
    };

    let now = now_unix_millis();
    push_audit(
        &mut vault.data,
        "export",
        None,
        &format!(r#"{{"format":"{format}","count":{}}}"#, accounts.len()),
        now,
    );
    save_vault(vault)?;
    Ok(serde_json::json!({
        "ok": true,
        "format": format,
        "content": content,
    }))
}

pub fn export_archive(
    vault: &LocalUnlockedVault,
    passphrase: String,
    include_trash: bool,
) -> Result<ArchiveExportDto, String> {
    require_primary(vault)?;
    if passphrase.chars().count() < 6 {
        return Err("Mật khẩu file backup tối thiểu 6 ký tự.".to_string());
    }

    let combined: Vec<AccountRecord> = vault
        .data
        .accounts
        .iter()
        .filter(|a| !a.is_decoy && (include_trash || a.deleted_at.is_none()))
        .cloned()
        .collect();

    let count = combined.len();
    let plaintext = serde_json::to_string(&combined)
        .map_err(|e| format!("Không thể tuần tự hóa danh sách tài khoản: {e}"))?;
    let salt: [u8; 16] = random_bytes();
    let iv: [u8; 12] = random_bytes();
    let archive = encrypt_vault_archive(&plaintext, &passphrase, &salt, &iv)?;
    let json = serde_json::to_string_pretty(&archive)
        .map_err(|e| format!("Không thể xuất file sao lưu JSON: {e}"))?;

    Ok(ArchiveExportDto { json, count })
}

pub fn get_health_report(vault: &LocalUnlockedVault) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let active: Vec<AccountRecord> = vault
        .data
        .accounts
        .iter()
        .filter(|a| !a.is_decoy && a.deleted_at.is_none())
        .cloned()
        .collect();
    let report = analyze_vault_health(&active, now_unix_millis());
    serde_json::to_value(&report)
        .map_err(|e| format!("Không thể tạo báo cáo sức khỏe bảo mật: {e}"))
}

pub fn get_duplicates(vault: &LocalUnlockedVault) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let active: Vec<AccountRecord> = vault
        .data
        .accounts
        .iter()
        .filter(|a| !a.is_decoy && a.deleted_at.is_none())
        .cloned()
        .collect();
    let groups = find_duplicate_groups(&active);
    Ok(serde_json::json!({ "groups": groups }))
}

pub fn get_audit(vault: &LocalUnlockedVault) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let logs: Vec<AuditLogEntry> = vault.data.audit_logs.iter().take(100).cloned().collect();
    Ok(serde_json::json!({ "logs": logs }))
}

pub fn list_snapshots(vault: &LocalUnlockedVault) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let snapshots: Vec<SnapshotSummary> = vault
        .data
        .snapshots
        .iter()
        .map(|s| SnapshotSummary {
            id: s.id.clone(),
            label: s.label.clone(),
            storage: s.storage.clone(),
            account_count: s.account_count,
            size_bytes: s.size_bytes,
            created_at: s.created_at,
        })
        .collect();
    Ok(serde_json::json!({ "snapshots": snapshots }))
}

pub fn create_snapshot(vault: &mut LocalUnlockedVault) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let now = now_unix_millis();
    let summary = create_local_snapshot_internal(&mut vault.data, "manual", now)?;
    push_audit(
        &mut vault.data,
        "snapshot_created",
        Some(&summary.id),
        &format!(r#"{{"count":{}}}"#, summary.account_count),
        now,
    );
    save_vault(vault)?;
    Ok(serde_json::json!({ "ok": true, "snapshot": summary }))
}

pub fn delete_snapshot(
    vault: &mut LocalUnlockedVault,
    id: &str,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let before = vault.data.snapshots.len();
    vault.data.snapshots.retain(|s| s.id != id);
    if vault.data.snapshots.len() == before {
        return Err("Không tìm thấy bản chụp".to_string());
    }
    save_vault(vault)?;
    Ok(serde_json::json!({ "ok": true }))
}

pub fn get_settings(vault: &LocalUnlockedVault) -> Result<SettingsOverview, String> {
    require_primary(vault)?;
    Ok(SettingsOverview {
        prefs: vault.data.security_prefs.clone(),
        duress_configured: vault.duress_archive.is_some() || vault.data.has_duress_pin,
        telegram_enabled: false,
        telegram_token_configured: false,
        telegram_chat_id_masked: String::new(),
        telegram_notify_login_ok: false,
        telegram_notify_login_fail: false,
        telegram_notify_backup: false,
        r2_configured: false,
    })
}

pub fn update_prefs(
    vault: &mut LocalUnlockedVault,
    mut prefs: SecurityPrefs,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    prefs.auto_lock_minutes = prefs.auto_lock_minutes.clamp(1, 120);
    prefs.clipboard_clear_seconds = prefs.clipboard_clear_seconds.clamp(10, 300);
    vault.data.security_prefs = prefs.clone();
    save_vault(vault)?;
    Ok(serde_json::json!({ "ok": true, "prefs": prefs }))
}

pub fn update_duress(
    vault: &mut LocalUnlockedVault,
    pin: String,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let trimmed = pin.trim();
    if !trimmed.is_empty() && trimmed.chars().count() < 4 {
        return Err("Duress PIN tối thiểu 4 ký tự".to_string());
    }
    if let Some(ref primary) = vault.primary_pin {
        if !trimmed.is_empty() && constant_time_eq(trimmed.as_bytes(), primary.as_bytes()) {
            return Err("Duress PIN không được trùng với mã PIN chính.".to_string());
        }
    }

    let now = now_unix_millis();
    if trimmed.is_empty() {
        vault.duress_archive = None;
        vault.data.has_duress_pin = false;
    } else {
        let decoy_accounts: Vec<AccountRecord> = vault
            .data
            .accounts
            .iter()
            .filter(|a| a.is_decoy && a.deleted_at.is_none())
            .cloned()
            .collect();
        let decoy_payload = LocalDecoyData {
            accounts: decoy_accounts,
            spaces: Vec::new(),
            auto_lock_minutes: vault.data.security_prefs.auto_lock_minutes,
        };
        let decoy_json = serde_json::to_string(&decoy_payload)
            .map_err(|e| format!("Không thể tuần tự hóa dữ liệu giả: {e}"))?;
        let salt: [u8; 16] = random_bytes();
        let iv: [u8; 12] = random_bytes();
        let wrapped_duress = wrap_pin_passphrase(trimmed);
        let archive = encrypt_vault_archive(&decoy_json, &wrapped_duress, &salt, &iv)?;
        vault.duress_archive = Some(archive);
        vault.data.has_duress_pin = true;
    }

    push_audit(&mut vault.data, "duress_pin_updated", None, "{}", now);
    save_vault(vault)?;
    Ok(serde_json::json!({
        "ok": true,
        "configured": !trimmed.is_empty(),
    }))
}

pub fn change_pin(
    vault: &mut LocalUnlockedVault,
    current_pin: String,
    new_pin: String,
) -> Result<serde_json::Value, String> {
    require_primary(vault)?;
    let trimmed_new = new_pin.trim();
    if trimmed_new.chars().count() < 4 || trimmed_new.chars().count() > 64 {
        return Err("PIN mới phải từ 4 đến 64 ký tự".to_string());
    }

    let expected = vault
        .primary_pin
        .as_deref()
        .ok_or_else(|| "Phiên Local Vault chưa được mở khóa hợp lệ.".to_string())?;
    if !constant_time_eq(current_pin.as_bytes(), expected.as_bytes()) {
        return Err("PIN hiện tại không chính xác".to_string());
    }

    if let Some(ref duress_arc) = vault.duress_archive {
        if decrypt_vault_archive(duress_arc, &wrap_pin_passphrase(trimmed_new)).is_ok() {
            return Err("PIN mới không được trùng với Duress PIN.".to_string());
        }
    }

    let now = now_unix_millis();
    vault.primary_pin = Some(trimmed_new.to_string());
    push_audit(&mut vault.data, "pin_changed", None, "{}", now);
    save_vault(vault)?;

    if has_remembered_local_credential() {
        let _ = store_remembered_pin(trimmed_new);
    }

    Ok(serde_json::json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use vault_core::models::{OtpAlgorithm, OtpConfig};

    fn temp_vault_path(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!("winkit_local_vault_{label}_{}.enc", Uuid::new_v4()))
    }

    fn sample_upsert(email: &str, secret: &str) -> AccountUpsertRequest {
        AccountUpsertRequest {
            email: email.to_string(),
            password: Some("Str0ng!Pass#2026".to_string()),
            secret: Some(secret.to_string()),
            note: Some("note".to_string()),
            backup_codes: None,
            recovery_email: Some("rec@example.com".to_string()),
            recovery_phone: None,
            birth_date: None,
            created_hint: None,
            source: None,
            proxy_hint: None,
            app_passwords: None,
            custom_fields: None,
            otp: Some(OtpConfig {
                algorithm: OtpAlgorithm::Sha1,
                digits: 6,
                period: 30,
                is_hotp: false,
                counter: 0,
                issuer: "Google".to_string(),
            }),
            pinned: Some(false),
            status: Some(AccountStatus::Live),
            tags: Some(vec!["work".to_string()]),
            space_id: None,
            service_type: Some(ServiceType::Google),
            is_decoy: Some(false),
        }
    }

    #[test]
    fn local_vault_init_unlock_and_wrong_pin_rejected() {
        let path = temp_vault_path("init");
        assert!(unlock_or_init_at(&path, "12").is_err());
        assert!(!path.exists());

        let vault = unlock_or_init_at(&path, "2468").unwrap();
        assert!(!vault.is_decoy);
        assert!(path.exists());

        assert!(unlock_or_init_at(&path, "9999").is_err());

        let unlocked = unlock_or_init_at(&path, "2468").unwrap();
        assert!(!unlocked.is_decoy);
        assert_eq!(unlocked.data.audit_logs.len(), 3);

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn local_vault_duress_pin_opens_decoy_and_blocks_mutations() {
        let path = temp_vault_path("duress");
        let mut vault = unlock_or_init_at(&path, "1234").unwrap();
        create_account(&mut vault, sample_upsert("real@gmail.com", "JBSWY3DPEHPK3PXP")).unwrap();

        let res = update_duress(&mut vault, "5678".to_string()).unwrap();
        assert_eq!(res["configured"], true);

        let decoy = unlock_or_init_at(&path, "5678").unwrap();
        assert!(decoy.is_decoy);
        let listed = list_accounts(&decoy, false);
        assert_eq!(listed["isDecoy"], true);
        assert_eq!(listed["accounts"].as_array().unwrap().len(), 0);

        let mut decoy_mut = decoy;
        assert!(create_account(&mut decoy_mut, sample_upsert("x@gmail.com", "JBSWY3DPEHPK3PXP")).is_err());
        assert!(get_settings(&decoy_mut).is_err());
        assert!(change_pin(&mut decoy_mut, "5678".into(), "4321".into()).is_err());

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn local_vault_crud_soft_delete_restore_and_versions() {
        let path = temp_vault_path("crud");
        let mut vault = unlock_or_init_at(&path, "1234").unwrap();

        let created = create_account(&mut vault, sample_upsert("alice@gmail.com", "jbsw y3dp ehpk 3pxp")).unwrap();
        let id = created["id"].as_str().unwrap().to_string();

        let active = list_accounts(&vault, false);
        assert_eq!(active["accounts"].as_array().unwrap().len(), 1);
        assert_eq!(active["accounts"][0]["cleanSecret"], "JBSWY3DPEHPK3PXP");

        let mut upd = sample_upsert("alice+new@gmail.com", "JBSWY3DPEHPK3PXP");
        upd.pinned = Some(true);
        update_account(&mut vault, &id, upd).unwrap();

        let versions = get_account_versions(&vault, &id).unwrap();
        assert_eq!(versions["versions"].as_array().unwrap().len(), 1);
        assert_eq!(versions["versions"][0]["payload"]["email"], "alice@gmail.com");

        delete_account(&mut vault, &id, false).unwrap();
        assert_eq!(list_accounts(&vault, false)["accounts"].as_array().unwrap().len(), 0);
        assert_eq!(list_accounts(&vault, true)["accounts"].as_array().unwrap().len(), 1);

        restore_account(&mut vault, &id).unwrap();
        assert_eq!(list_accounts(&vault, false)["accounts"].as_array().unwrap().len(), 1);

        mark_checked(&mut vault, &id).unwrap();
        let qr = get_account_qr(&vault, &id).unwrap();
        assert!(qr["svg"].as_str().unwrap().contains("<svg"));

        delete_account(&mut vault, &id, true).unwrap();
        assert_eq!(list_accounts(&vault, false)["accounts"].as_array().unwrap().len(), 0);
        assert_eq!(list_accounts(&vault, true)["accounts"].as_array().unwrap().len(), 0);

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn local_vault_spaces_health_duplicates_bulk_import_and_snapshots() {
        let path = temp_vault_path("bulk");
        let mut vault = unlock_or_init_at(&path, "1234").unwrap();

        let space = create_space(
            &mut vault,
            SpaceInput {
                name: "Work".to_string(),
                icon: "briefcase".to_string(),
                color: "#22c55e".to_string(),
                sort_order: 1,
            },
        )
        .unwrap();
        assert_eq!(list_spaces(&vault).len(), 1);

        let bulk_res = import_bulk(
            &mut vault,
            "u1@gmail.com|weak|JBSWY3DPEHPK3PXP\nu1@gmail.com|weak|JBSWY3DPEHPK3PXP".to_string(),
            vec!["batch".to_string()],
            Some(space.id.clone()),
            false,
        )
        .unwrap();
        assert_eq!(bulk_res["imported"], 2);

        let health = get_health_report(&vault).unwrap();
        assert!(!health["issues"].as_array().unwrap().is_empty());

        let dups = get_duplicates(&vault).unwrap();
        assert!(!dups["groups"].as_array().unwrap().is_empty());

        let snap = create_snapshot(&mut vault).unwrap();
        let snap_id = snap["snapshot"]["id"].as_str().unwrap().to_string();
        assert_eq!(list_snapshots(&vault).unwrap()["snapshots"].as_array().unwrap().len(), 1);
        delete_snapshot(&mut vault, &snap_id).unwrap();
        assert_eq!(list_snapshots(&vault).unwrap()["snapshots"].as_array().unwrap().len(), 0);

        delete_space(&mut vault, &space.id).unwrap();
        assert!(list_spaces(&vault).is_empty());
        assert!(list_accounts(&vault, false)["accounts"][0]["spaceId"].is_null());

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn local_vault_change_pin_reencrypts_and_preserves_data() {
        let path = temp_vault_path("changepin");
        let mut vault = unlock_or_init_at(&path, "1234").unwrap();
        create_account(&mut vault, sample_upsert("keep@gmail.com", "JBSWY3DPEHPK3PXP")).unwrap();

        assert!(change_pin(&mut vault, "0000".into(), "4321".into()).is_err());
        change_pin(&mut vault, "1234".into(), "4321".into()).unwrap();

        assert!(unlock_or_init_at(&path, "1234").is_err());
        let reopened = unlock_or_init_at(&path, "4321").unwrap();
        let accounts = list_accounts(&reopened, false);
        assert_eq!(accounts["accounts"].as_array().unwrap().len(), 1);
        assert_eq!(accounts["accounts"][0]["email"], "keep@gmail.com");

        let _ = fs::remove_file(&path);
    }
}
