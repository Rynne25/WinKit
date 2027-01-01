use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::header::{HeaderMap, COOKIE, SET_COOKIE};
use reqwest::{Client, Method, StatusCode};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use vault_core::migration::{
    decode_google_auth_migration, encode_google_auth_migration, MigratedOtpEntry,
};
use vault_core::models::{
    AccountUpsertRequest, BulkActionKind, BulkActionRequest, OtpConfig, SecurityPrefs,
    ServiceType, ShareCreateRequest, Space, SpaceInput, TelegramConfig,
};
use vault_core::security::{
    decrypt_vault_archive, encrypt_vault_archive, estimate_password_strength,
    generate_password_from_entropy, PasswordOptions, VaultArchive,
};
use vault_core::totp::{build_otpauth_uri, generate_otp, parse_otpauth_uri};

use crate::services::config_service;
use crate::services::local_vault_service::{
    self, LocalUnlockedVault, CLOUD_ONLY_SHARE_CONSUME_ERR, CLOUD_ONLY_SHARE_CREATE_ERR,
    CLOUD_ONLY_TELEGRAM_ERR,
};
use crate::services::snapshot_store;

pub const AUTO_LOCK_SECONDS: u64 = 300;
const VAULT_SETTINGS_FILE: &str = "vault_settings.json";
const CRED_TARGET: &str = "WinKit/2FAVaultSession";
const CRED_USERNAME: &str = "WinKit";
const MAX_CRED_BLOB_BYTES: usize = 2560;
const REQUEST_TIMEOUT_SECONDS: u64 = 15;
const CONNECT_TIMEOUT_SECONDS: u64 = 10;

static VAULT_SETTINGS_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum VaultMode {
    #[default]
    Remote,
    Local,
}

#[derive(Debug, Clone)]
struct VaultSession {
    mode: VaultMode,
    active_url: String,
    cookie: Option<String>,
    local_vault: Option<LocalUnlockedVault>,
    is_decoy: bool,
    remembered: bool,
    server_time: i64,
    session_expires_at: Option<i64>,
    auto_lock_seconds: u64,
}

impl Default for VaultSession {
    fn default() -> Self {
        Self {
            mode: VaultMode::Remote,
            active_url: String::new(),
            cookie: None,
            local_vault: None,
            is_decoy: false,
            remembered: false,
            server_time: 0,
            session_expires_at: None,
            auto_lock_seconds: AUTO_LOCK_SECONDS,
        }
    }
}

pub struct VaultState {
    session: Mutex<VaultSession>,
    client: Client,
}

impl Default for VaultState {
    fn default() -> Self {
        Self::new()
    }
}

impl VaultState {
    pub fn new() -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECONDS))
            .connect_timeout(Duration::from_secs(CONNECT_TIMEOUT_SECONDS))
            .redirect(reqwest::redirect::Policy::none())
            .user_agent(format!("WinKit/{}", env!("CARGO_PKG_VERSION")))
            .build()
            .unwrap_or_else(|_| Client::new());

        Self {
            session: Mutex::new(VaultSession::default()),
            client,
        }
    }

    fn lock_session(&self) -> std::sync::MutexGuard<'_, VaultSession> {
        self.session.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn clear_ram_session(&self) {
        let mut guard = self.lock_session();
        guard.mode = VaultMode::Remote;
        guard.active_url.clear();
        guard.cookie = None;
        guard.local_vault = None;
        guard.is_decoy = false;
        guard.remembered = false;
        guard.server_time = 0;
        guard.session_expires_at = None;
        guard.auto_lock_seconds = AUTO_LOCK_SECONDS;
    }

    fn set_auto_lock_minutes(&self, minutes: u32) {
        let secs = (minutes.clamp(1, 120) as u64) * 60;
        let mut guard = self.lock_session();
        guard.auto_lock_seconds = secs;
    }

    fn status_snapshot(&self, configured_url: String) -> VaultSessionStatus {
        let guard = self.lock_session();
        let has_local_vault = local_vault_service::has_local_vault();
        let has_cookie = guard.cookie.is_some();
        let is_local_authed = guard.mode == VaultMode::Local && guard.local_vault.is_some();
        let is_remote_authed =
            guard.mode == VaultMode::Remote && has_cookie && !guard.active_url.is_empty();
        let has_saved = match guard.mode {
            VaultMode::Local => {
                guard.remembered || local_vault_service::has_remembered_local_credential()
            }
            VaultMode::Remote => guard.remembered || has_remembered_credential(),
        };
        let default_mode = if is_local_authed {
            VaultMode::Local
        } else if is_remote_authed {
            VaultMode::Remote
        } else if configured_url.trim().is_empty() && has_local_vault {
            VaultMode::Local
        } else {
            VaultMode::Remote
        };
        VaultSessionStatus {
            configured_url,
            active_url: guard.active_url.clone(),
            authenticated: is_local_authed || is_remote_authed,
            has_cookie,
            is_decoy: guard.is_decoy,
            remembered: has_saved,
            server_time: guard.server_time,
            session_expires_at: guard.session_expires_at,
            auto_lock_seconds: guard.auto_lock_seconds,
            mode: if is_local_authed || is_remote_authed {
                guard.mode
            } else {
                default_mode
            },
            has_local_vault,
        }
    }

    fn is_local_active(&self) -> bool {
        let guard = self.lock_session();
        guard.mode == VaultMode::Local && guard.local_vault.is_some()
    }

    fn with_local_vault<T>(
        &self,
        f: impl FnOnce(&LocalUnlockedVault) -> Result<T, String>,
    ) -> Result<T, String> {
        let guard = self.lock_session();
        let vault = guard
            .local_vault
            .as_ref()
            .ok_or_else(|| "Phiên Local Vault chưa mở khóa.".to_string())?;
        f(vault)
    }

    fn with_local_vault_mut<T>(
        &self,
        f: impl FnOnce(&mut LocalUnlockedVault) -> Result<T, String>,
    ) -> Result<T, String> {
        let mut guard = self.lock_session();
        let vault = guard
            .local_vault
            .as_mut()
            .ok_or_else(|| "Phiên Local Vault chưa mở khóa.".to_string())?;
        f(vault)
    }

    fn active_credentials(&self) -> Result<(String, String), String> {
        let guard = self.lock_session();
        if guard.active_url.is_empty() {
            return Err("Phiên 2FA Vault chưa đăng nhập.".to_string());
        }
        let cookie = guard
            .cookie
            .clone()
            .ok_or_else(|| "Phiên 2FA Vault đã hết hạn. Vui lòng đăng nhập lại.".to_string())?;
        Ok((guard.active_url.clone(), cookie))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultSessionStatus {
    pub configured_url: String,
    pub active_url: String,
    pub authenticated: bool,
    pub has_cookie: bool,
    pub is_decoy: bool,
    pub remembered: bool,
    pub server_time: i64,
    pub session_expires_at: Option<i64>,
    pub auto_lock_seconds: u64,
    pub mode: VaultMode,
    pub has_local_vault: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveApiUrlDto {
    pub ok: bool,
    pub configured_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MigratedOtpEntryDto {
    pub name: String,
    pub issuer: String,
    pub secret: String,
    pub otp: OtpConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MigratedOtpEntryInput {
    pub name: String,
    #[serde(default)]
    pub issuer: String,
    pub secret: String,
    #[serde(default)]
    pub otp: OtpConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct VaultSettingsFile {
    #[serde(default)]
    api_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpRefreshItem {
    pub id: String,
    pub secret: String,
    #[serde(default)]
    pub otp: OtpConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpCodeDto {
    pub code: String,
    pub formatted: String,
    pub remaining_seconds: u64,
    pub period: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedPasswordDto {
    pub password: String,
    pub strength: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedOtpAuthDto {
    pub email: String,
    pub issuer: String,
    pub secret: String,
    pub otp: OtpConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UriDto {
    pub uri: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveExportDto {
    pub json: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveDecryptDto {
    pub accounts: Vec<AccountUpsertRequest>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResultDto {
    pub imported: usize,
    pub failed: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedCredential {
    api_url: String,
    cookie: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginResponseBody {
    #[serde(default)]
    is_decoy: bool,
    #[serde(default)]
    server_time: i64,
    #[serde(default, alias = "expiresAt")]
    session_expires_at: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AuthStatusBody {
    #[serde(default)]
    authenticated: bool,
    #[serde(default)]
    is_decoy: bool,
    #[serde(default)]
    server_time: i64,
    #[serde(default, alias = "expiresAt")]
    session_expires_at: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct SpacesListResponse {
    #[serde(default)]
    spaces: Vec<Space>,
}

#[derive(Debug, Deserialize)]
struct SpaceCreateResponse {
    space: Space,
}

#[derive(Debug, Deserialize)]
struct WorkerErrorBody {
    error: Option<String>,
    message: Option<String>,
}

fn vault_settings_path() -> Result<PathBuf, String> {
    Ok(snapshot_store::data_dir()?.join(VAULT_SETTINGS_FILE))
}

fn atomic_write_settings_json(path: &Path, settings: &VaultSettingsFile) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Đường dẫn tệp cài đặt Vault không hợp lệ.".to_string())?;
    if !parent.exists() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Không thể tạo thư mục cài đặt Vault: {e}"))?;
    }

    let serialized = serde_json::to_vec_pretty(settings)
        .map_err(|e| format!("Không thể mã hóa cài đặt Vault: {e}"))?;

    let tmp_name = format!(
        ".{}.{}.tmp",
        path.file_name().and_then(|n| n.to_str()).unwrap_or("vault_settings"),
        Uuid::new_v4()
    );
    let tmp_path = parent.join(tmp_name);

    {
        let mut file = fs::File::create(&tmp_path)
            .map_err(|e| format!("Không thể tạo tệp tạm cài đặt Vault: {e}"))?;
        file.write_all(&serialized)
            .map_err(|e| format!("Không thể ghi tệp tạm cài đặt Vault: {e}"))?;
        file.sync_all()
            .map_err(|e| format!("Không thể đồng bộ cài đặt Vault xuống ổ đĩa: {e}"))?;
    }

    #[cfg(target_os = "windows")]
    {
        if path.exists() {
            let backup = parent.join(format!(
                ".{}.bak",
                path.file_name().and_then(|n| n.to_str()).unwrap_or("vault_settings")
            ));
            let _ = fs::remove_file(&backup);
            fs::rename(path, &backup)
                .map_err(|e| format!("Không thể xoay vòng tệp cài đặt Vault cũ: {e}"))?;
            if let Err(err) = fs::rename(&tmp_path, path) {
                let _ = fs::rename(&backup, path);
                let _ = fs::remove_file(&tmp_path);
                return Err(format!("Không thể cập nhật tệp cài đặt Vault: {err}"));
            }
            let _ = fs::remove_file(&backup);
            return Ok(());
        }
        fs::rename(&tmp_path, path).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            format!("Không thể cập nhật tệp cài đặt Vault: {e}")
        })
    }

    #[cfg(not(target_os = "windows"))]
    fs::rename(&tmp_path, path).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!("Không thể cập nhật tệp cài đặt Vault: {e}")
    })
}

fn load_vault_settings_from_path(path: &Path) -> VaultSettingsFile {
    if !path.is_file() {
        return VaultSettingsFile::default();
    }
    let Ok(raw) = fs::read_to_string(path) else {
        return VaultSettingsFile::default();
    };
    serde_json::from_str::<VaultSettingsFile>(&raw).unwrap_or_default()
}

fn save_vault_settings_to_path(path: &Path, api_url: &str) -> Result<(), String> {
    let settings = VaultSettingsFile {
        api_url: api_url.trim().trim_end_matches('/').to_string(),
    };
    atomic_write_settings_json(path, &settings)
}

fn load_vault_settings_api_url() -> String {
    let _guard = VAULT_SETTINGS_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let Ok(path) = vault_settings_path() else {
        return String::new();
    };
    load_vault_settings_from_path(&path).api_url
}

fn persist_vault_settings_api_url(api_url: &str) -> Result<(), String> {
    let _guard = VAULT_SETTINGS_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = vault_settings_path()?;
    save_vault_settings_to_path(&path, api_url)
}

pub fn resolve_configured_url_from(settings_url: &str, config_url: &str) -> String {
    let s = settings_url.trim().trim_end_matches('/');
    if !s.is_empty() {
        return s.to_string();
    }
    config_url.trim().trim_end_matches('/').to_string()
}

fn configured_vault_url() -> String {
    let settings_url = load_vault_settings_api_url();
    let config_url = config_service::load_config()
        .map(|c| c.vault_api_url)
        .unwrap_or_default();
    resolve_configured_url_from(&settings_url, &config_url)
}

fn now_unix_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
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
        let src = u.as_bytes();
        let take = (N - offset).min(src.len());
        out[offset..offset + take].copy_from_slice(&src[..take]);
        offset += take;
    }
    out
}

fn random_bytes_vec(len: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(len);
    while out.len() < len {
        let u = Uuid::new_v4();
        let remaining = len - out.len();
        out.extend_from_slice(&u.as_bytes()[..remaining.min(16)]);
    }
    out
}

fn is_loopback_host(authority: &str) -> bool {
    let host_only = if let Some(rest) = authority.strip_prefix('[') {
        let Some((ipv6, tail)) = rest.split_once(']') else {
            return false;
        };
        if !tail.is_empty() {
            let Some(port) = tail.strip_prefix(':') else {
                return false;
            };
            if port.is_empty() || !port.chars().all(|c| c.is_ascii_digit()) {
                return false;
            }
        }
        ipv6
    } else if let Some((h, port)) = authority.rsplit_once(':') {
        if port.is_empty() || !port.chars().all(|c| c.is_ascii_digit()) {
            return false;
        }
        h
    } else {
        authority
    };

    matches!(
        host_only.to_ascii_lowercase().as_str(),
        "localhost" | "127.0.0.1" | "::1"
    )
}

pub fn normalize_api_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Vui lòng nhập URL máy chủ 2FA Vault.".to_string());
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("URL máy chủ không được chứa khoảng trắng hoặc ký tự điều khiển.".to_string());
    }
    if trimmed.contains('?') || trimmed.contains('#') {
        return Err("URL máy chủ không được chứa tham số query (?) hoặc fragment (#).".to_string());
    }

    if let Some(rest) = trimmed.strip_prefix("https://") {
        let authority = rest.split('/').next().unwrap_or("");
        if authority.is_empty() || authority.contains('@') {
            return Err("URL máy chủ HTTPS không hợp lệ.".to_string());
        }
        return Ok(trimmed.to_string());
    }

    if let Some(rest) = trimmed.strip_prefix("http://") {
        let authority = rest.split('/').next().unwrap_or("");
        if authority.is_empty() || authority.contains('@') {
            return Err("URL máy chủ HTTP không hợp lệ.".to_string());
        }
        if !is_loopback_host(authority) {
            return Err(
                "Vì lý do bảo mật, chỉ cho phép HTTPS (hoặc HTTP với localhost / 127.0.0.1)."
                    .to_string(),
            );
        }
        return Ok(trimmed.to_string());
    }

    Err("URL máy chủ phải bắt đầu bằng https:// (hoặc http://localhost).".to_string())
}

pub fn validate_path_id(id: &str) -> Result<String, String> {
    let trimmed = id.trim();
    if trimmed.is_empty() {
        return Err("Thiếu mã định danh (ID).".to_string());
    }
    if trimmed.len() > 128
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('?')
        || trimmed.contains('#')
        || trimmed.contains('%')
        || trimmed.contains("..")
        || trimmed.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("Mã định danh (ID) không hợp lệ.".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn validate_path_segment(seg: &str) -> Result<String, String> {
    validate_path_id(seg)
}

pub fn extract_session_cookie(headers: &HeaderMap) -> Option<String> {
    let mut fallback: Option<String> = None;

    for val in headers.get_all(SET_COOKIE) {
        let Ok(raw) = val.to_str() else {
            continue;
        };
        let first_pair = raw.split(';').next()?.trim();
        let Some((name, value)) = first_pair.split_once('=') else {
            continue;
        };
        let name = name.trim();
        let value = value.trim();
        if name.is_empty() || value.is_empty() {
            continue;
        }
        let pair = format!("{name}={value}");
        if name == "vault_session" {
            return Some(pair);
        }
        if fallback.is_none() {
            fallback = Some(pair);
        }
    }

    fallback
}

fn map_reqwest_error(err: reqwest::Error) -> String {
    if err.is_timeout() {
        return "Kết nối đến máy chủ 2FA Vault quá thời gian chờ.".to_string();
    }
    if err.is_connect() {
        return "Không thể kết nối đến máy chủ 2FA Vault. Hãy kiểm tra URL và mạng.".to_string();
    }
    "Lỗi kết nối đến máy chủ 2FA Vault.".to_string()
}

fn extract_error_message(status: StatusCode, body: &str) -> String {
    if let Ok(parsed) = serde_json::from_str::<WorkerErrorBody>(body) {
        if let Some(msg) = parsed.error.or(parsed.message) {
            let trimmed = msg.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
    }
    match status {
        StatusCode::UNAUTHORIZED => "Phiên đăng nhập đã hết hạn hoặc không hợp lệ.".to_string(),
        StatusCode::FORBIDDEN => "Không có quyền thực hiện thao tác này.".to_string(),
        StatusCode::NOT_FOUND => "Không tìm thấy tài nguyên trên máy chủ Vault.".to_string(),
        StatusCode::TOO_MANY_REQUESTS => "Quá nhiều yêu cầu. Vui lòng thử lại sau.".to_string(),
        _ => format!("Máy chủ Vault trả về lỗi HTTP {}.", status.as_u16()),
    }
}

async fn send_authed_raw(
    state: &VaultState,
    method: Method,
    path_and_query: &str,
    body: Option<serde_json::Value>,
) -> Result<(HeaderMap, serde_json::Value), String> {
    let (base_url, cookie) = state.active_credentials()?;
    let url = format!("{base_url}{path_and_query}");

    let mut req = state.client.request(method, &url).header(COOKIE, cookie);
    if let Some(payload) = body {
        req = req.json(&payload);
    }

    let response = req.send().await.map_err(map_reqwest_error)?;
    let status = response.status();
    let headers = response.headers().clone();
    let text = response.text().await.map_err(map_reqwest_error)?;

    if status == StatusCode::UNAUTHORIZED {
        state.clear_ram_session();
        return Err(extract_error_message(status, &text));
    }

    if !status.is_success() {
        return Err(extract_error_message(status, &text));
    }

    let json = if text.trim().is_empty() {
        serde_json::json!({ "ok": true })
    } else {
        serde_json::from_str(&text)
            .map_err(|e| format!("Phản hồi JSON từ Vault không hợp lệ: {e}"))?
    };

    Ok((headers, json))
}

async fn send_authed_json(
    state: &VaultState,
    method: Method,
    path_and_query: &str,
    body: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let (_, json) = send_authed_raw(state, method, path_and_query, body).await?;
    Ok(json)
}

fn sync_auto_lock_from_settings_json(state: &VaultState, value: &serde_json::Value) {
    if let Some(mins) = value
        .get("prefs")
        .and_then(|p| p.get("autoLockMinutes"))
        .and_then(|v| v.as_u64())
    {
        state.set_auto_lock_minutes(mins.min(u32::MAX as u64) as u32);
    }
}

async fn best_effort_sync_auto_lock(state: &VaultState) {
    let (base_url, cookie, is_decoy) = {
        let guard = state.lock_session();
        if guard.active_url.is_empty() || guard.is_decoy {
            return;
        }
        let Some(c) = guard.cookie.clone() else {
            return;
        };
        (guard.active_url.clone(), c, guard.is_decoy)
    };
    if is_decoy {
        return;
    }

    let url = format!("{base_url}/api/settings");
    let Ok(resp) = state.client.get(&url).header(COOKIE, cookie).send().await else {
        return;
    };
    if !resp.status().is_success() {
        return;
    }
    let Ok(text) = resp.text().await else {
        return;
    };
    if let Ok(json) = serde_json::from_str::<serde_json::Value>(&text) {
        sync_auto_lock_from_settings_json(state, &json);
    }
}

async fn send_authed_typed<T: DeserializeOwned>(
    state: &VaultState,
    method: Method,
    path_and_query: &str,
    body: Option<serde_json::Value>,
) -> Result<T, String> {
    let value = send_authed_json(state, method, path_and_query, body).await?;
    serde_json::from_value(value)
        .map_err(|e| format!("Dữ liệu phản hồi từ Vault không khớp định dạng: {e}"))
}

// ---------------------------------------------------------------------------
// Windows Credential Manager helpers (DPAPI-backed, per-user storage)
// ---------------------------------------------------------------------------

#[cfg(windows)]
fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn write_remembered_credential(cred: &SavedCredential) -> Result<(), String> {
    use windows::core::PWSTR;
    use windows::Win32::Security::Credentials::{
        CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC,
    };

    let mut blob = serde_json::to_vec(cred)
        .map_err(|e| format!("Không thể đóng gói thông tin phiên: {e}"))?;
    if blob.len() > MAX_CRED_BLOB_BYTES {
        return Err("Thông tin phiên vượt quá giới hạn Windows Credential Manager.".to_string());
    }

    let mut target = to_wide_null(CRED_TARGET);
    let mut username = to_wide_null(CRED_USERNAME);

    let win_cred = CREDENTIALW {
        Type: CRED_TYPE_GENERIC,
        TargetName: PWSTR(target.as_mut_ptr()),
        CredentialBlobSize: blob.len() as u32,
        CredentialBlob: blob.as_mut_ptr(),
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        UserName: PWSTR(username.as_mut_ptr()),
        ..Default::default()
    };

    let result = unsafe { CredWriteW(&win_cred, 0) };
    // Zeroize transient buffer in memory.
    blob.fill(0);
    result.map_err(|e| format!("Không thể lưu phiên vào Windows Credential Manager: {e}"))
}

#[cfg(not(windows))]
fn write_remembered_credential(_cred: &SavedCredential) -> Result<(), String> {
    Ok(())
}

#[cfg(windows)]
fn read_remembered_credential() -> Result<Option<SavedCredential>, String> {
    use windows::core::PCWSTR;
    use windows::Win32::Security::Credentials::{
        CredFree, CredReadW, CREDENTIALW, CRED_TYPE_GENERIC,
    };

    let target = to_wide_null(CRED_TARGET);
    let mut ptr: *mut CREDENTIALW = std::ptr::null_mut();

    let read_res = unsafe { CredReadW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, 0, &mut ptr) };
    if read_res.is_err() || ptr.is_null() {
        return Ok(None);
    }

    let parsed = unsafe {
        let cred = &*ptr;
        let slice = if cred.CredentialBlob.is_null() || cred.CredentialBlobSize == 0 {
            &[]
        } else {
            std::slice::from_raw_parts(cred.CredentialBlob, cred.CredentialBlobSize as usize)
        };
        serde_json::from_slice::<SavedCredential>(slice).ok()
    };

    unsafe {
        CredFree(ptr as *const std::ffi::c_void);
    }

    Ok(parsed)
}

#[cfg(not(windows))]
fn read_remembered_credential() -> Result<Option<SavedCredential>, String> {
    Ok(None)
}

#[cfg(windows)]
fn delete_remembered_credential() {
    use windows::core::PCWSTR;
    use windows::Win32::Security::Credentials::{CredDeleteW, CRED_TYPE_GENERIC};

    let target = to_wide_null(CRED_TARGET);
    let _ = unsafe { CredDeleteW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, 0) };
}

#[cfg(not(windows))]
fn delete_remembered_credential() {}

fn has_remembered_credential() -> bool {
    read_remembered_credential()
        .ok()
        .flatten()
        .is_some()
}

// ---------------------------------------------------------------------------
// Public service operations
// ---------------------------------------------------------------------------

pub fn get_status(state: &VaultState) -> Result<VaultSessionStatus, String> {
    Ok(state.status_snapshot(configured_vault_url()))
}

pub fn save_api_url(api_url: String) -> Result<SaveApiUrlDto, String> {
    let trimmed = api_url.trim();
    if trimmed.is_empty() {
        persist_vault_settings_api_url("")?;
    } else {
        let normalized = normalize_api_url(trimmed)?;
        persist_vault_settings_api_url(&normalized)?;
    }
    Ok(SaveApiUrlDto {
        ok: true,
        configured_url: configured_vault_url(),
    })
}

pub async fn try_restore_session(state: &VaultState) -> Result<VaultSessionStatus, String> {
    let configured = configured_vault_url();
    if let Some(saved) = read_remembered_credential()? {
        if let Ok(api_url) = normalize_api_url(&saved.api_url) {
            if !saved.cookie.trim().is_empty() {
                let url = format!("{api_url}/api/auth/status");
                if let Ok(resp) = state
                    .client
                    .get(&url)
                    .header(COOKIE, &saved.cookie)
                    .send()
                    .await
                {
                    if resp.status().is_success() {
                        let body_text = resp.text().await.unwrap_or_default();
                        if let Ok(parsed) = serde_json::from_str::<AuthStatusBody>(&body_text) {
                            if parsed.authenticated && !parsed.is_decoy {
                                {
                                    let mut guard = state.lock_session();
                                    guard.mode = VaultMode::Remote;
                                    guard.active_url = api_url;
                                    guard.cookie = Some(saved.cookie);
                                    guard.local_vault = None;
                                    guard.is_decoy = parsed.is_decoy;
                                    guard.remembered = true;
                                    guard.server_time = parsed.server_time;
                                    guard.session_expires_at = parsed.session_expires_at;
                                }
                                best_effort_sync_auto_lock(state).await;
                                return Ok(state.status_snapshot(configured));
                            }
                        }
                    } else if resp.status() == StatusCode::UNAUTHORIZED {
                        delete_remembered_credential();
                    }
                } else {
                    return Ok(state.status_snapshot(configured));
                }
            } else {
                delete_remembered_credential();
            }
        } else {
            delete_remembered_credential();
        }
        state.clear_ram_session();
    }

    if local_vault_service::has_local_vault() {
        if let Some(pin) = local_vault_service::try_load_remembered_pin() {
            if let Ok(path) = local_vault_service::default_vault_path() {
                if let Ok(unlocked) = local_vault_service::unlock_or_init_at(&path, &pin) {
                    if !unlocked.is_decoy {
                        let auto_lock_secs =
                            (unlocked.data.security_prefs.auto_lock_minutes.clamp(1, 120) as u64)
                                * 60;
                        let mut guard = state.lock_session();
                        guard.mode = VaultMode::Local;
                        guard.active_url.clear();
                        guard.cookie = None;
                        guard.local_vault = Some(unlocked);
                        guard.is_decoy = false;
                        guard.remembered = true;
                        guard.server_time = now_unix_millis();
                        guard.session_expires_at = None;
                        guard.auto_lock_seconds = auto_lock_secs;
                        return Ok(state.status_snapshot(configured));
                    }
                } else {
                    local_vault_service::delete_remembered_local_credential();
                }
            }
        }
    } else {
        local_vault_service::delete_remembered_local_credential();
    }

    Ok(state.status_snapshot(configured))
}

pub async fn login(
    state: &VaultState,
    api_url: String,
    pin: String,
    remember: bool,
    mode: Option<VaultMode>,
) -> Result<VaultSessionStatus, String> {
    let resolved_mode = mode.unwrap_or_else(|| {
        if api_url.trim().is_empty() {
            VaultMode::Local
        } else {
            VaultMode::Remote
        }
    });

    if resolved_mode == VaultMode::Local {
        let path = local_vault_service::default_vault_path()?;
        let unlocked = local_vault_service::unlock_or_init_at(&path, &pin)?;
        let is_decoy = unlocked.is_decoy;
        let auto_lock_secs = if is_decoy {
            (unlocked.decoy_data.auto_lock_minutes.clamp(1, 120) as u64) * 60
        } else {
            (unlocked.data.security_prefs.auto_lock_minutes.clamp(1, 120) as u64) * 60
        };

        let mut stored_remembered = false;
        if remember && !is_decoy {
            local_vault_service::store_remembered_pin(&pin)?;
            stored_remembered = true;
        } else if !remember {
            local_vault_service::delete_remembered_local_credential();
        }

        {
            let mut guard = state.lock_session();
            guard.mode = VaultMode::Local;
            guard.active_url.clear();
            guard.cookie = None;
            guard.local_vault = Some(unlocked);
            guard.is_decoy = is_decoy;
            guard.remembered = stored_remembered;
            guard.server_time = now_unix_millis();
            guard.session_expires_at = None;
            guard.auto_lock_seconds = auto_lock_secs;
        }

        return Ok(state.status_snapshot(configured_vault_url()));
    }

    let normalized_url = normalize_api_url(&api_url)?;
    if pin.trim().is_empty() {
        return Err("Vui lòng nhập mã PIN để mở khóa 2FA Vault.".to_string());
    }

    let url = format!("{normalized_url}/api/auth/login");
    let response = state
        .client
        .post(&url)
        .json(&serde_json::json!({
            "pin": pin,
            "remember": remember
        }))
        .send()
        .await
        .map_err(map_reqwest_error)?;

    let status = response.status();
    let headers = response.headers().clone();
    let text = response.text().await.map_err(map_reqwest_error)?;

    if !status.is_success() {
        return Err(extract_error_message(status, &text));
    }

    let cookie = extract_session_cookie(&headers)
        .ok_or_else(|| "Máy chủ không trả về cookie phiên đăng nhập.".to_string())?;

    let parsed: LoginResponseBody = serde_json::from_str(&text)
        .unwrap_or(LoginResponseBody {
            is_decoy: false,
            server_time: now_unix_millis(),
            session_expires_at: None,
        });

    let mut stored_remembered = false;
    if remember && !parsed.is_decoy {
        write_remembered_credential(&SavedCredential {
            api_url: normalized_url.clone(),
            cookie: cookie.clone(),
        })?;
        stored_remembered = true;
    } else if !remember {
        delete_remembered_credential();
    }

    // Persist non-sensitive normalized Worker URL automatically on successful login.
    let _ = persist_vault_settings_api_url(&normalized_url);

    {
        let mut guard = state.lock_session();
        guard.mode = VaultMode::Remote;
        guard.active_url = normalized_url;
        guard.cookie = Some(cookie);
        guard.local_vault = None;
        guard.is_decoy = parsed.is_decoy;
        guard.remembered = stored_remembered;
        guard.server_time = parsed.server_time;
        guard.session_expires_at = parsed.session_expires_at;
        guard.auto_lock_seconds = AUTO_LOCK_SECONDS;
    }

    if !parsed.is_decoy {
        best_effort_sync_auto_lock(state).await;
    }

    Ok(state.status_snapshot(configured_vault_url()))
}

pub async fn change_pin(
    state: &VaultState,
    current_pin: String,
    new_pin: String,
) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return state.with_local_vault_mut(|v| {
            local_vault_service::change_pin(v, current_pin, new_pin)
        });
    }

    let payload = serde_json::json!({
        "currentPin": current_pin,
        "newPin": new_pin,
    });
    let (headers, body) =
        send_authed_raw(state, Method::POST, "/api/auth/change-pin", Some(payload)).await?;

    if let Some(fresh_cookie) = extract_session_cookie(&headers) {
        let (active_url, should_update_cred) = {
            let mut guard = state.lock_session();
            guard.cookie = Some(fresh_cookie.clone());
            let remembered = guard.remembered;
            (guard.active_url.clone(), remembered)
        };
        if (should_update_cred || has_remembered_credential()) && !active_url.is_empty() {
            write_remembered_credential(&SavedCredential {
                api_url: active_url,
                cookie: fresh_cookie,
            })?;
        }
    }

    Ok(body)
}

pub async fn logout(
    state: &VaultState,
    forget_remembered: bool,
) -> Result<VaultSessionStatus, String> {
    let (mode, existing) = {
        let guard = state.lock_session();
        let remote = if guard.mode == VaultMode::Remote && !guard.active_url.is_empty() {
            guard.cookie.clone().map(|c| (guard.active_url.clone(), c))
        } else {
            None
        };
        (guard.mode, remote)
    };

    if let Some((base_url, cookie)) = existing {
        let url = format!("{base_url}/api/auth/logout");
        let _ = state
            .client
            .post(&url)
            .header(COOKIE, cookie)
            .send()
            .await;
    }

    state.clear_ram_session();
    if forget_remembered {
        if mode == VaultMode::Local {
            local_vault_service::delete_remembered_local_credential();
        } else {
            delete_remembered_credential();
        }
    }

    Ok(state.status_snapshot(configured_vault_url()))
}

pub async fn list_accounts(state: &VaultState, trash: bool) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return state.with_local_vault(|v| Ok(local_vault_service::list_accounts(v, trash)));
    }
    let path = if trash {
        "/api/accounts?trash=1"
    } else {
        "/api/accounts"
    };
    send_authed_json(state, Method::GET, path, None).await
}

pub fn refresh_totps(
    items: Vec<TotpRefreshItem>,
    unix_seconds: Option<u64>,
) -> Result<HashMap<String, TotpCodeDto>, String> {
    let ts = unix_seconds.unwrap_or_else(now_unix_seconds);
    let mut out = HashMap::with_capacity(items.len());

    for item in items {
        if item.secret.trim().is_empty() {
            continue;
        }
        if let Ok(totp) = generate_otp(&item.secret, &item.otp, ts) {
            out.insert(
                item.id,
                TotpCodeDto {
                    code: totp.code,
                    formatted: totp.formatted,
                    remaining_seconds: totp.remaining_seconds,
                    period: totp.period,
                },
            );
        }
    }

    Ok(out)
}

pub async fn create_account(
    state: &VaultState,
    account: AccountUpsertRequest,
) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return state.with_local_vault_mut(|v| local_vault_service::create_account(v, account));
    }
    let payload = serde_json::to_value(&account)
        .map_err(|e| format!("Không thể tuần tự hóa tài khoản: {e}"))?;
    send_authed_json(state, Method::POST, "/api/accounts", Some(payload)).await
}

pub async fn update_account(
    state: &VaultState,
    id: String,
    account: AccountUpsertRequest,
) -> Result<serde_json::Value, String> {
    let safe_id = validate_path_id(&id)?;
    if state.is_local_active() {
        return state
            .with_local_vault_mut(|v| local_vault_service::update_account(v, &safe_id, account));
    }
    let payload = serde_json::to_value(&account)
        .map_err(|e| format!("Không thể tuần tự hóa tài khoản: {e}"))?;
    send_authed_json(
        state,
        Method::PUT,
        &format!("/api/accounts/{safe_id}"),
        Some(payload),
    )
    .await
}

pub async fn delete_account(
    state: &VaultState,
    id: String,
    hard: bool,
) -> Result<serde_json::Value, String> {
    let safe_id = validate_path_id(&id)?;
    if state.is_local_active() {
        return state
            .with_local_vault_mut(|v| local_vault_service::delete_account(v, &safe_id, hard));
    }
    let path = if hard {
        format!("/api/accounts/{safe_id}?hard=1")
    } else {
        format!("/api/accounts/{safe_id}")
    };
    send_authed_json(state, Method::DELETE, &path, None).await
}

pub async fn restore_account(state: &VaultState, id: String) -> Result<serde_json::Value, String> {
    let safe_id = validate_path_id(&id)?;
    if state.is_local_active() {
        return state.with_local_vault_mut(|v| local_vault_service::restore_account(v, &safe_id));
    }
    send_authed_json(
        state,
        Method::POST,
        &format!("/api/accounts/{safe_id}/restore"),
        None,
    )
    .await
}

pub async fn mark_checked(state: &VaultState, id: String) -> Result<serde_json::Value, String> {
    let safe_id = validate_path_id(&id)?;
    if state.is_local_active() {
        return state.with_local_vault_mut(|v| local_vault_service::mark_checked(v, &safe_id));
    }
    send_authed_json(
        state,
        Method::POST,
        &format!("/api/accounts/{safe_id}/check"),
        None,
    )
    .await
}

pub async fn get_account_qr(state: &VaultState, id: String) -> Result<serde_json::Value, String> {
    let safe_id = validate_path_id(&id)?;
    if state.is_local_active() {
        return state.with_local_vault(|v| local_vault_service::get_account_qr(v, &safe_id));
    }
    send_authed_json(
        state,
        Method::GET,
        &format!("/api/accounts/{safe_id}/qr"),
        None,
    )
    .await
}

pub async fn get_account_versions(
    state: &VaultState,
    id: String,
) -> Result<serde_json::Value, String> {
    let safe_id = validate_path_id(&id)?;
    if state.is_local_active() {
        return state
            .with_local_vault(|v| local_vault_service::get_account_versions(v, &safe_id));
    }
    send_authed_json(
        state,
        Method::GET,
        &format!("/api/accounts/{safe_id}/versions"),
        None,
    )
    .await
}

pub async fn import_bulk(
    state: &VaultState,
    text: String,
    tags: Vec<String>,
    space_id: Option<String>,
    replace_all: bool,
) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return state.with_local_vault_mut(|v| {
            local_vault_service::import_bulk(v, text, tags, space_id, replace_all)
        });
    }
    let payload = serde_json::json!({
        "text": text,
        "tags": tags,
        "spaceId": space_id,
        "replaceAll": replace_all,
    });
    send_authed_json(state, Method::POST, "/api/accounts/import", Some(payload)).await
}

pub async fn bulk_action(
    state: &VaultState,
    ids: Vec<String>,
    action: BulkActionKind,
) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return state.with_local_vault_mut(|v| local_vault_service::bulk_action(v, ids, action));
    }
    let req = BulkActionRequest { ids, action };
    let payload = serde_json::to_value(&req)
        .map_err(|e| format!("Không thể tuần tự hóa thao tác hàng loạt: {e}"))?;
    send_authed_json(state, Method::POST, "/api/accounts/bulk", Some(payload)).await
}

pub async fn export_data(
    state: &VaultState,
    format: String,
    template: Option<String>,
    passphrase: Option<String>,
    ids: Option<Vec<String>>,
) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return state.with_local_vault_mut(|v| {
            local_vault_service::export_data(
                v,
                format,
                template.unwrap_or_default(),
                passphrase.unwrap_or_default(),
                ids.unwrap_or_default(),
            )
        });
    }
    let payload = serde_json::json!({
        "format": format,
        "template": template.unwrap_or_default(),
        "passphrase": passphrase.unwrap_or_default(),
        "ids": ids.unwrap_or_default(),
    });
    send_authed_json(state, Method::POST, "/api/accounts/export", Some(payload)).await
}

pub async fn get_health_report(state: &VaultState) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return state.with_local_vault(local_vault_service::get_health_report);
    }
    send_authed_json(state, Method::GET, "/api/health-report", None).await
}

pub async fn get_duplicates(state: &VaultState) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return state.with_local_vault(local_vault_service::get_duplicates);
    }
    send_authed_json(state, Method::GET, "/api/duplicates", None).await
}

pub async fn get_audit(state: &VaultState) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return state.with_local_vault(local_vault_service::get_audit);
    }
    send_authed_json(state, Method::GET, "/api/audit", None).await
}

pub async fn list_snapshots(state: &VaultState) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return state.with_local_vault(local_vault_service::list_snapshots);
    }
    send_authed_json(state, Method::GET, "/api/snapshots", None).await
}

pub async fn create_snapshot(state: &VaultState) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return state.with_local_vault_mut(local_vault_service::create_snapshot);
    }
    send_authed_json(state, Method::POST, "/api/snapshots", None).await
}

pub async fn delete_snapshot(state: &VaultState, id: String) -> Result<serde_json::Value, String> {
    let safe_id = validate_path_id(&id)?;
    if state.is_local_active() {
        return state.with_local_vault_mut(|v| local_vault_service::delete_snapshot(v, &safe_id));
    }
    send_authed_json(
        state,
        Method::DELETE,
        &format!("/api/snapshots/{safe_id}"),
        None,
    )
    .await
}

pub async fn create_share(
    state: &VaultState,
    input: ShareCreateRequest,
) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return Err(CLOUD_ONLY_SHARE_CREATE_ERR.to_string());
    }
    let payload = serde_json::to_value(&input)
        .map_err(|e| format!("Không thể tuần tự hóa yêu cầu chia sẻ: {e}"))?;
    send_authed_json(state, Method::POST, "/api/shares", Some(payload)).await
}

pub async fn consume_share(state: &VaultState, token: String) -> Result<serde_json::Value, String> {
    let safe_token = validate_path_segment(&token)?;
    let (base_url, maybe_cookie) = {
        let guard = state.lock_session();
        if guard.mode == VaultMode::Local {
            (String::new(), None)
        } else {
            (guard.active_url.clone(), guard.cookie.clone())
        }
    };
    let resolved_base = if !base_url.is_empty() {
        base_url
    } else {
        let cfg = configured_vault_url();
        if cfg.trim().is_empty() {
            if state.is_local_active() {
                return Err(CLOUD_ONLY_SHARE_CONSUME_ERR.to_string());
            }
            return Err("Chưa cấu hình URL máy chủ 2FA Vault.".to_string());
        }
        normalize_api_url(&cfg)?
    };

    let url = format!("{resolved_base}/api/shares/{safe_token}");
    let mut req = state.client.get(&url);
    let sent_cookie = maybe_cookie.is_some();
    if let Some(cookie) = maybe_cookie {
        req = req.header(COOKIE, cookie);
    }

    let response = req.send().await.map_err(map_reqwest_error)?;
    let status = response.status();
    let text = response.text().await.map_err(map_reqwest_error)?;

    if status == StatusCode::UNAUTHORIZED && sent_cookie {
        state.clear_ram_session();
        return Err(extract_error_message(status, &text));
    }

    if !status.is_success() {
        return Err(extract_error_message(status, &text));
    }

    if text.trim().is_empty() {
        return Ok(serde_json::json!({ "ok": true }));
    }

    serde_json::from_str(&text)
        .map_err(|e| format!("Phản hồi JSON từ Vault không hợp lệ: {e}"))
}

pub async fn get_settings(state: &VaultState) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        let json = state.with_local_vault(|v| {
            let overview = local_vault_service::get_settings(v)?;
            serde_json::to_value(&overview)
                .map_err(|e| format!("Không thể tuần tự hóa cài đặt Local Vault: {e}"))
        })?;
        sync_auto_lock_from_settings_json(state, &json);
        return Ok(json);
    }
    let json = send_authed_json(state, Method::GET, "/api/settings", None).await?;
    sync_auto_lock_from_settings_json(state, &json);
    Ok(json)
}

pub async fn update_prefs(
    state: &VaultState,
    prefs: SecurityPrefs,
) -> Result<serde_json::Value, String> {
    let requested_minutes = prefs.auto_lock_minutes;
    if state.is_local_active() {
        let json = state.with_local_vault_mut(|v| local_vault_service::update_prefs(v, prefs))?;
        state.set_auto_lock_minutes(requested_minutes);
        return Ok(json);
    }
    let payload = serde_json::to_value(&prefs)
        .map_err(|e| format!("Không thể tuần tự hóa cài đặt bảo mật: {e}"))?;
    let json = send_authed_json(state, Method::PUT, "/api/settings/prefs", Some(payload)).await?;
    if json
        .get("prefs")
        .and_then(|p| p.get("autoLockMinutes"))
        .is_some()
    {
        sync_auto_lock_from_settings_json(state, &json);
    } else {
        state.set_auto_lock_minutes(requested_minutes);
    }
    Ok(json)
}

pub async fn update_duress(state: &VaultState, pin: String) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return state.with_local_vault_mut(|v| local_vault_service::update_duress(v, pin));
    }
    let payload = serde_json::json!({ "pin": pin });
    send_authed_json(state, Method::PUT, "/api/settings/duress", Some(payload)).await
}

pub async fn update_telegram(
    state: &VaultState,
    config: TelegramConfig,
) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return Err(CLOUD_ONLY_TELEGRAM_ERR.to_string());
    }
    let payload = serde_json::to_value(&config)
        .map_err(|e| format!("Không thể tuần tự hóa cấu hình Telegram: {e}"))?;
    send_authed_json(state, Method::PUT, "/api/settings/telegram", Some(payload)).await
}

pub async fn test_telegram(state: &VaultState) -> Result<serde_json::Value, String> {
    if state.is_local_active() {
        return Err(CLOUD_ONLY_TELEGRAM_ERR.to_string());
    }
    send_authed_json(state, Method::POST, "/api/settings/telegram/test", None).await
}

pub fn decode_migration(uri: String) -> Result<Vec<MigratedOtpEntryDto>, String> {
    let entries = decode_google_auth_migration(&uri)?;
    Ok(entries
        .into_iter()
        .map(|e| MigratedOtpEntryDto {
            name: e.name,
            issuer: e.issuer,
            secret: e.secret,
            otp: e.otp,
        })
        .collect())
}

pub fn encode_migration(entries: Vec<MigratedOtpEntryInput>) -> Result<UriDto, String> {
    let mapped: Vec<MigratedOtpEntry> = entries
        .into_iter()
        .map(|e| MigratedOtpEntry {
            name: e.name,
            issuer: e.issuer,
            secret: e.secret,
            otp: e.otp,
        })
        .collect();
    let uri = encode_google_auth_migration(&mapped)?;
    Ok(UriDto { uri })
}

pub async fn list_spaces(state: &VaultState) -> Result<Vec<Space>, String> {
    if state.is_local_active() {
        return state.with_local_vault(|v| Ok(local_vault_service::list_spaces(v)));
    }
    let resp: SpacesListResponse =
        send_authed_typed(state, Method::GET, "/api/spaces", None).await?;
    Ok(resp.spaces)
}

pub async fn create_space(state: &VaultState, input: SpaceInput) -> Result<Space, String> {
    if state.is_local_active() {
        return state.with_local_vault_mut(|v| local_vault_service::create_space(v, input));
    }
    if input.name.trim().is_empty() {
        return Err("Tên không gian (Space) không được để trống.".to_string());
    }
    let payload = serde_json::to_value(&input)
        .map_err(|e| format!("Không thể tuần tự hóa không gian: {e}"))?;
    let resp: SpaceCreateResponse =
        send_authed_typed(state, Method::POST, "/api/spaces", Some(payload)).await?;
    Ok(resp.space)
}

pub async fn delete_space(state: &VaultState, id: String) -> Result<serde_json::Value, String> {
    let safe_id = validate_path_id(&id)?;
    if state.is_local_active() {
        return state.with_local_vault_mut(|v| local_vault_service::delete_space(v, &safe_id));
    }
    send_authed_json(state, Method::DELETE, &format!("/api/spaces/{safe_id}"), None).await
}

pub fn generate_password(opts: PasswordOptions) -> Result<GeneratedPasswordDto, String> {
    let len = opts.length.clamp(8, 64);
    let entropy = random_bytes_vec(len);
    let password = generate_password_from_entropy(&opts, &entropy)?;
    let strength = estimate_password_strength(&password);
    Ok(GeneratedPasswordDto { password, strength })
}

pub fn parse_otpauth(uri: String) -> Result<ParsedOtpAuthDto, String> {
    let parsed = parse_otpauth_uri(&uri)?;
    Ok(ParsedOtpAuthDto {
        email: parsed.email,
        issuer: parsed.issuer,
        secret: parsed.secret,
        otp: parsed.otp,
    })
}

pub fn build_otpauth(
    email: String,
    secret: String,
    service_type: ServiceType,
    otp: OtpConfig,
) -> Result<UriDto, String> {
    let uri = build_otpauth_uri(&email, &secret, &service_type, &otp)?;
    Ok(UriDto { uri })
}

fn encrypt_accounts_payload(
    accounts: &[serde_json::Value],
    passphrase: &str,
) -> Result<ArchiveExportDto, String> {
    let plaintext = serde_json::to_string(&serde_json::json!({
        "version": 1,
        "exportedAt": now_unix_millis(),
        "accounts": accounts,
    }))
    .map_err(|e| format!("Không thể đóng gói dữ liệu sao lưu: {e}"))?;

    let salt: [u8; 16] = random_bytes();
    let iv: [u8; 12] = random_bytes();
    let archive = encrypt_vault_archive(&plaintext, passphrase, &salt, &iv)?;
    let json = serde_json::to_string_pretty(&archive)
        .map_err(|e| format!("Không thể xuất file sao lưu JSON: {e}"))?;

    Ok(ArchiveExportDto {
        json,
        count: accounts.len(),
    })
}

pub async fn export_archive(
    state: &VaultState,
    passphrase: String,
    include_trash: bool,
) -> Result<ArchiveExportDto, String> {
    if state.is_local_active() {
        return state
            .with_local_vault(|v| local_vault_service::export_archive(v, passphrase, include_trash));
    }
    if passphrase.chars().count() < 6 {
        return Err("Mật khẩu file backup tối thiểu 6 ký tự.".to_string());
    }

    let mut seen_ids = HashSet::new();
    let mut combined: Vec<serde_json::Value> = Vec::new();

    let active_resp = list_accounts(state, false).await?;
    if let Some(arr) = active_resp.get("accounts").and_then(|v| v.as_array()) {
        for item in arr {
            if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                seen_ids.insert(id.to_string());
            }
            combined.push(item.clone());
        }
    }

    if include_trash {
        let trash_resp = list_accounts(state, true).await?;
        if let Some(arr) = trash_resp.get("accounts").and_then(|v| v.as_array()) {
            for item in arr {
                let id_opt = item.get("id").and_then(|v| v.as_str());
                if let Some(id) = id_opt {
                    if !seen_ids.insert(id.to_string()) {
                        continue;
                    }
                }
                combined.push(item.clone());
            }
        }
    }

    encrypt_accounts_payload(&combined, &passphrase)
}

pub fn decrypt_archive(archive_json: String, passphrase: String) -> Result<ArchiveDecryptDto, String> {
    let archive: VaultArchive = serde_json::from_str(&archive_json)
        .map_err(|_| "File sao lưu không đúng định dạng .vault.enc JSON.".to_string())?;
    let plaintext = decrypt_vault_archive(&archive, &passphrase)?;
    let parsed: serde_json::Value = serde_json::from_str(&plaintext)
        .map_err(|_| "Nội dung sau giải mã không phải JSON hợp lệ.".to_string())?;

    let raw_accounts = if let Some(arr) = parsed.as_array() {
        arr
    } else if let Some(arr) = parsed.get("accounts").and_then(|v| v.as_array()) {
        arr
    } else {
        return Err("File sao lưu không chứa danh sách tài khoản hợp lệ.".to_string());
    };

    let mut accounts = Vec::with_capacity(raw_accounts.len());
    for (idx, val) in raw_accounts.iter().enumerate() {
        let item: AccountUpsertRequest = serde_json::from_value(val.clone()).map_err(|e| {
            format!("Tài khoản thứ {} trong file sao lưu không hợp lệ: {e}", idx + 1)
        })?;
        accounts.push(item);
    }

    Ok(ArchiveDecryptDto { accounts })
}

pub async fn import_accounts(
    state: &VaultState,
    accounts: Vec<AccountUpsertRequest>,
) -> Result<ImportResultDto, String> {
    if state.is_local_active() {
        return state.with_local_vault_mut(|v| local_vault_service::import_accounts(v, accounts));
    }
    // Fail fast if session is missing before iterating.
    let _ = state.active_credentials()?;

    let mut imported = 0usize;
    let mut failed = 0usize;
    let mut errors = Vec::new();

    for (idx, account) in accounts.into_iter().enumerate() {
        let label = if account.email.trim().is_empty() {
            format!("#{}", idx + 1)
        } else {
            account.email.trim().to_string()
        };

        match create_account(state, account).await {
            Ok(_) => imported += 1,
            Err(err) => {
                // Stop immediately if session expired mid-import.
                if state.active_credentials().is_err() {
                    errors.push(format!("{label}: {err}"));
                    failed += 1;
                    break;
                }
                failed += 1;
                if errors.len() < 20 {
                    errors.push(format!("{label}: {err}"));
                }
            }
        }
    }

    Ok(ImportResultDto {
        imported,
        failed,
        errors,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::header::HeaderValue;
    use vault_core::models::OtpAlgorithm;

    #[test]
    fn normalizes_and_validates_api_urls() {
        assert_eq!(
            normalize_api_url("  https://vault.example.workers.dev///  ").unwrap(),
            "https://vault.example.workers.dev"
        );
        assert_eq!(
            normalize_api_url("http://localhost:8787/").unwrap(),
            "http://localhost:8787"
        );
        assert_eq!(
            normalize_api_url("http://127.0.0.1:8787").unwrap(),
            "http://127.0.0.1:8787"
        );
        assert_eq!(
            normalize_api_url("http://[::1]:8787/").unwrap(),
            "http://[::1]:8787"
        );

        // Remote plain HTTP must be rejected.
        assert!(normalize_api_url("http://vault.example.com").is_err());
        assert!(normalize_api_url("http://192.168.1.10:8787").is_err());
        // Invalid schemes, empty, query/fragment, whitespace, userinfo.
        assert!(normalize_api_url("").is_err());
        assert!(normalize_api_url("ftp://vault.example.com").is_err());
        assert!(normalize_api_url("https://vault.example.com?foo=1").is_err());
        assert!(normalize_api_url("https://vault.example.com#frag").is_err());
        assert!(normalize_api_url("https://user:pass@vault.example.com").is_err());
    }

    #[test]
    fn extracts_session_cookie_from_set_cookie_headers() {
        let mut headers = HeaderMap::new();
        headers.append(
            SET_COOKIE,
            HeaderValue::from_static("other_cookie=abc; Path=/; SameSite=Lax"),
        );
        headers.append(
            SET_COOKIE,
            HeaderValue::from_static(
                "vault_session=tok123.sig456; Path=/; HttpOnly; SameSite=Strict; Max-Age=3600; Secure",
            ),
        );
        assert_eq!(
            extract_session_cookie(&headers).as_deref(),
            Some("vault_session=tok123.sig456")
        );

        // Ignores empty cookie values (e.g., logout clearing cookie).
        let mut clearing = HeaderMap::new();
        clearing.append(
            SET_COOKIE,
            HeaderValue::from_static("vault_session=; Path=/; HttpOnly; Max-Age=0"),
        );
        assert_eq!(extract_session_cookie(&clearing), None);

        // Fallback to first valid non-empty pair when cookie name differs.
        let mut custom = HeaderMap::new();
        custom.append(
            SET_COOKIE,
            HeaderValue::from_static("sid=xyz789; HttpOnly; Secure"),
        );
        assert_eq!(
            extract_session_cookie(&custom).as_deref(),
            Some("sid=xyz789")
        );
    }

    #[test]
    fn validates_path_id_segments() {
        assert_eq!(
            validate_path_id("550e8400-e29b-41d4-a716-446655440000").unwrap(),
            "550e8400-e29b-41d4-a716-446655440000"
        );
        assert!(validate_path_id("").is_err());
        assert!(validate_path_id("   ").is_err());
        assert!(validate_path_id("../admin").is_err());
        assert!(validate_path_id("a/b").is_err());
        assert!(validate_path_id("a\\b").is_err());
        assert!(validate_path_id("id?hard=1").is_err());
        assert!(validate_path_id("id#frag").is_err());
        assert!(validate_path_id("id%2f1").is_err());
        assert!(validate_path_id("a..b").is_err());
    }

    #[test]
    fn archive_round_trip_encrypt_and_decrypt() {
        let accounts = vec![serde_json::json!({
            "id": "acc-1",
            "email": "alice@example.com",
            "secret": "JBSWY3DPEHPK3PXP",
            "note": "Test account",
            "spaceId": null,
            "tags": ["work"]
        })];

        let exported = encrypt_accounts_payload(&accounts, "strong-pass-123").unwrap();
        assert_eq!(exported.count, 1);

        let decrypted =
            decrypt_archive(exported.json.clone(), "strong-pass-123".to_string()).unwrap();
        assert_eq!(decrypted.accounts.len(), 1);
        assert_eq!(decrypted.accounts[0].email, "alice@example.com");
        assert_eq!(
            decrypted.accounts[0].secret.as_deref(),
            Some("JBSWY3DPEHPK3PXP")
        );

        // Wrong passphrase must fail cleanly.
        assert!(decrypt_archive(exported.json, "wrong-pass-999".to_string()).is_err());
    }

    #[test]
    fn refreshes_totp_matching_rfc6238_vector() {
        // RFC 6238 SHA1 secret "12345678901234567890" -> Base32: GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
        // At t = 59s, 6-digit TOTP = 287082.
        let items = vec![
            TotpRefreshItem {
                id: "rfc".to_string(),
                secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ".to_string(),
                otp: OtpConfig {
                    algorithm: OtpAlgorithm::Sha1,
                    digits: 6,
                    period: 30,
                    is_hotp: false,
                    counter: 0,
                    issuer: "Test".to_string(),
                },
            },
            TotpRefreshItem {
                id: "empty".to_string(),
                secret: "".to_string(),
                otp: OtpConfig::default(),
            },
            TotpRefreshItem {
                id: "bad".to_string(),
                secret: "!!!0189!!!".to_string(),
                otp: OtpConfig::default(),
            },
        ];

        let map = refresh_totps(items, Some(59)).unwrap();
        assert_eq!(map.len(), 1);
        let code = map.get("rfc").unwrap();
        assert_eq!(code.code, "287082");
        assert_eq!(code.formatted, "287 082");
        assert_eq!(code.remaining_seconds, 1);
        assert_eq!(code.period, 30);
    }

    #[test]
    fn vault_settings_atomic_save_load_and_clear() {
        let dir = std::env::temp_dir().join(format!("winkit_vault_settings_{}", Uuid::new_v4()));
        let file = dir.join(VAULT_SETTINGS_FILE);

        assert_eq!(load_vault_settings_from_path(&file).api_url, "");

        save_vault_settings_to_path(&file, "  https://vault.example.workers.dev/// ").unwrap();
        assert_eq!(
            load_vault_settings_from_path(&file).api_url,
            "https://vault.example.workers.dev"
        );

        // Overwrite existing file cleanly (Windows rotate path).
        save_vault_settings_to_path(&file, "https://other.example.workers.dev/").unwrap();
        assert_eq!(
            load_vault_settings_from_path(&file).api_url,
            "https://other.example.workers.dev"
        );

        // Allow empty string to clear override.
        save_vault_settings_to_path(&file, "").unwrap();
        assert_eq!(load_vault_settings_from_path(&file).api_url, "");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn configured_url_priority_prefers_settings_over_config() {
        assert_eq!(
            resolve_configured_url_from(
                "https://settings.example.workers.dev/",
                "https://config.example.workers.dev"
            ),
            "https://settings.example.workers.dev"
        );
        assert_eq!(
            resolve_configured_url_from("   ", "https://config.example.workers.dev/"),
            "https://config.example.workers.dev"
        );
        assert_eq!(resolve_configured_url_from("", ""), "");
    }

    #[test]
    fn validates_path_segment_alias() {
        assert_eq!(validate_path_segment("abc_123-XYZ").unwrap(), "abc_123-XYZ");
        assert!(validate_path_segment("../x").is_err());
        assert!(validate_path_segment("tok?a=1").is_err());
    }

    #[test]
    fn migration_encode_and_decode_round_trip() {
        let input = vec![
            MigratedOtpEntryInput {
                name: "alice@example.com".to_string(),
                issuer: "Google".to_string(),
                secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ".to_string(),
                otp: OtpConfig {
                    algorithm: OtpAlgorithm::Sha1,
                    digits: 6,
                    period: 30,
                    is_hotp: false,
                    counter: 0,
                    issuer: "Google".to_string(),
                },
            },
            MigratedOtpEntryInput {
                name: "bob@example.com".to_string(),
                issuer: "GitHub".to_string(),
                secret: "JBSWY3DPEHPK3PXP".to_string(),
                otp: OtpConfig {
                    algorithm: OtpAlgorithm::Sha256,
                    digits: 8,
                    period: 30,
                    is_hotp: true,
                    counter: 7,
                    issuer: "GitHub".to_string(),
                },
            },
        ];

        let encoded = encode_migration(input).unwrap();
        assert!(encoded.uri.starts_with("otpauth-migration://offline?data="));

        let decoded = decode_migration(encoded.uri).unwrap();
        assert_eq!(decoded.len(), 2);
        assert_eq!(decoded[0].name, "alice@example.com");
        assert_eq!(decoded[0].issuer, "Google");
        assert_eq!(decoded[0].secret, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
        assert_eq!(decoded[1].name, "bob@example.com");
        assert_eq!(decoded[1].otp.algorithm, OtpAlgorithm::Sha256);
        assert_eq!(decoded[1].otp.digits, 8);
        assert!(decoded[1].otp.is_hotp);
        assert_eq!(decoded[1].otp.counter, 7);
    }
}
