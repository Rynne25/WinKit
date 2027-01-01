use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::header::{HeaderMap, COOKIE, SET_COOKIE};
use reqwest::{Client, Method, StatusCode};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use vault_core::models::{AccountUpsertRequest, OtpConfig, ServiceType, Space, SpaceInput};
use vault_core::security::{
    decrypt_vault_archive, encrypt_vault_archive, estimate_password_strength,
    generate_password_from_entropy, PasswordOptions, VaultArchive,
};
use vault_core::totp::{build_otpauth_uri, generate_otp, parse_otpauth_uri};

use crate::services::config_service;

pub const AUTO_LOCK_SECONDS: u64 = 300;
const CRED_TARGET: &str = "WinKit/2FAVaultSession";
const CRED_USERNAME: &str = "WinKit";
const MAX_CRED_BLOB_BYTES: usize = 2560;
const REQUEST_TIMEOUT_SECONDS: u64 = 15;
const CONNECT_TIMEOUT_SECONDS: u64 = 10;

#[derive(Debug, Clone, Default)]
struct VaultSession {
    active_url: String,
    cookie: Option<String>,
    is_decoy: bool,
    remembered: bool,
    server_time: i64,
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
        guard.active_url.clear();
        guard.cookie = None;
        guard.is_decoy = false;
        guard.remembered = false;
        guard.server_time = 0;
    }

    fn status_snapshot(&self, configured_url: String) -> VaultSessionStatus {
        let guard = self.lock_session();
        let has_saved = guard.remembered || has_remembered_credential();
        VaultSessionStatus {
            configured_url,
            active_url: guard.active_url.clone(),
            authenticated: guard.cookie.is_some() && !guard.active_url.is_empty(),
            is_decoy: guard.is_decoy,
            remembered: has_saved,
            server_time: guard.server_time,
            auto_lock_seconds: AUTO_LOCK_SECONDS,
        }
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
    pub is_decoy: bool,
    pub remembered: bool,
    pub server_time: i64,
    pub auto_lock_seconds: u64,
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

fn configured_vault_url() -> String {
    config_service::load_config()
        .map(|c| c.vault_api_url)
        .unwrap_or_default()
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

async fn send_authed_json(
    state: &VaultState,
    method: Method,
    path_and_query: &str,
    body: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let (base_url, cookie) = state.active_credentials()?;
    let url = format!("{base_url}{path_and_query}");

    let mut req = state.client.request(method, &url).header(COOKIE, cookie);
    if let Some(payload) = body {
        req = req.json(&payload);
    }

    let response = req.send().await.map_err(map_reqwest_error)?;
    let status = response.status();
    let text = response.text().await.map_err(map_reqwest_error)?;

    if status == StatusCode::UNAUTHORIZED {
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

pub async fn try_restore_session(state: &VaultState) -> Result<VaultSessionStatus, String> {
    let configured = configured_vault_url();
    let Some(saved) = read_remembered_credential()? else {
        return Ok(state.status_snapshot(configured));
    };

    let Ok(api_url) = normalize_api_url(&saved.api_url) else {
        delete_remembered_credential();
        state.clear_ram_session();
        return Ok(state.status_snapshot(configured));
    };

    if saved.cookie.trim().is_empty() {
        delete_remembered_credential();
        state.clear_ram_session();
        return Ok(state.status_snapshot(configured));
    }

    let url = format!("{api_url}/api/auth/status");
    let response = state
        .client
        .get(&url)
        .header(COOKIE, &saved.cookie)
        .send()
        .await;

    let Ok(resp) = response else {
        return Ok(state.status_snapshot(configured));
    };

    if resp.status() == StatusCode::UNAUTHORIZED || !resp.status().is_success() {
        delete_remembered_credential();
        state.clear_ram_session();
        return Ok(state.status_snapshot(configured));
    }

    let body_text = resp.text().await.unwrap_or_default();
    let Ok(parsed) = serde_json::from_str::<AuthStatusBody>(&body_text) else {
        delete_remembered_credential();
        state.clear_ram_session();
        return Ok(state.status_snapshot(configured));
    };

    if !parsed.authenticated || parsed.is_decoy {
        delete_remembered_credential();
        state.clear_ram_session();
        return Ok(state.status_snapshot(configured));
    }

    {
        let mut guard = state.lock_session();
        guard.active_url = api_url;
        guard.cookie = Some(saved.cookie);
        guard.is_decoy = parsed.is_decoy;
        guard.remembered = true;
        guard.server_time = parsed.server_time;
    }

    Ok(state.status_snapshot(configured))
}

pub async fn login(
    state: &VaultState,
    api_url: String,
    pin: String,
    remember: bool,
) -> Result<VaultSessionStatus, String> {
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

    {
        let mut guard = state.lock_session();
        guard.active_url = normalized_url;
        guard.cookie = Some(cookie);
        guard.is_decoy = parsed.is_decoy;
        guard.remembered = stored_remembered;
        guard.server_time = parsed.server_time;
    }

    Ok(state.status_snapshot(configured_vault_url()))
}

pub async fn logout(
    state: &VaultState,
    forget_remembered: bool,
) -> Result<VaultSessionStatus, String> {
    let existing = {
        let guard = state.lock_session();
        if !guard.active_url.is_empty() {
            guard.cookie.clone().map(|c| (guard.active_url.clone(), c))
        } else {
            None
        }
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
        delete_remembered_credential();
    }

    Ok(state.status_snapshot(configured_vault_url()))
}

pub async fn list_accounts(state: &VaultState, trash: bool) -> Result<serde_json::Value, String> {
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
    let path = if hard {
        format!("/api/accounts/{safe_id}?hard=1")
    } else {
        format!("/api/accounts/{safe_id}")
    };
    send_authed_json(state, Method::DELETE, &path, None).await
}

pub async fn restore_account(state: &VaultState, id: String) -> Result<serde_json::Value, String> {
    let safe_id = validate_path_id(&id)?;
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
    send_authed_json(
        state,
        Method::GET,
        &format!("/api/accounts/{safe_id}/qr"),
        None,
    )
    .await
}

pub async fn list_spaces(state: &VaultState) -> Result<Vec<Space>, String> {
    let resp: SpacesListResponse =
        send_authed_typed(state, Method::GET, "/api/spaces", None).await?;
    Ok(resp.spaces)
}

pub async fn create_space(state: &VaultState, input: SpaceInput) -> Result<Space, String> {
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
}
