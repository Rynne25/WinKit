use std::collections::HashMap;

use tauri::State;
use vault_core::models::{AccountUpsertRequest, OtpConfig, ServiceType, Space, SpaceInput};
use vault_core::security::PasswordOptions;

use crate::services::vault_service::{
    self, ArchiveDecryptDto, ArchiveExportDto, GeneratedPasswordDto, ImportResultDto,
    ParsedOtpAuthDto, TotpCodeDto, TotpRefreshItem, UriDto, VaultSessionStatus, VaultState,
};

#[tauri::command]
pub fn vault_get_status(state: State<'_, VaultState>) -> Result<VaultSessionStatus, String> {
    vault_service::get_status(&state)
}

#[tauri::command]
pub async fn vault_try_restore_session(
    state: State<'_, VaultState>,
) -> Result<VaultSessionStatus, String> {
    vault_service::try_restore_session(&state).await
}

#[tauri::command]
pub async fn vault_login(
    state: State<'_, VaultState>,
    api_url: String,
    pin: String,
    remember: bool,
) -> Result<VaultSessionStatus, String> {
    vault_service::login(&state, api_url, pin, remember).await
}

#[tauri::command]
pub async fn vault_logout(
    state: State<'_, VaultState>,
    forget_remembered: bool,
) -> Result<VaultSessionStatus, String> {
    vault_service::logout(&state, forget_remembered).await
}

#[tauri::command]
pub async fn vault_list_accounts(
    state: State<'_, VaultState>,
    trash: bool,
) -> Result<serde_json::Value, String> {
    vault_service::list_accounts(&state, trash).await
}

#[tauri::command]
pub fn vault_refresh_totps(
    items: Vec<TotpRefreshItem>,
    unix_seconds: Option<u64>,
) -> Result<HashMap<String, TotpCodeDto>, String> {
    vault_service::refresh_totps(items, unix_seconds)
}

#[tauri::command]
pub async fn vault_create_account(
    state: State<'_, VaultState>,
    account: AccountUpsertRequest,
) -> Result<serde_json::Value, String> {
    vault_service::create_account(&state, account).await
}

#[tauri::command]
pub async fn vault_update_account(
    state: State<'_, VaultState>,
    id: String,
    account: AccountUpsertRequest,
) -> Result<serde_json::Value, String> {
    vault_service::update_account(&state, id, account).await
}

#[tauri::command]
pub async fn vault_delete_account(
    state: State<'_, VaultState>,
    id: String,
    hard: bool,
) -> Result<serde_json::Value, String> {
    vault_service::delete_account(&state, id, hard).await
}

#[tauri::command]
pub async fn vault_restore_account(
    state: State<'_, VaultState>,
    id: String,
) -> Result<serde_json::Value, String> {
    vault_service::restore_account(&state, id).await
}

#[tauri::command]
pub async fn vault_mark_checked(
    state: State<'_, VaultState>,
    id: String,
) -> Result<serde_json::Value, String> {
    vault_service::mark_checked(&state, id).await
}

#[tauri::command]
pub async fn vault_get_account_qr(
    state: State<'_, VaultState>,
    id: String,
) -> Result<serde_json::Value, String> {
    vault_service::get_account_qr(&state, id).await
}

#[tauri::command]
pub async fn vault_list_spaces(state: State<'_, VaultState>) -> Result<Vec<Space>, String> {
    vault_service::list_spaces(&state).await
}

#[tauri::command]
pub async fn vault_create_space(
    state: State<'_, VaultState>,
    input: SpaceInput,
) -> Result<Space, String> {
    vault_service::create_space(&state, input).await
}

#[tauri::command]
pub async fn vault_delete_space(
    state: State<'_, VaultState>,
    id: String,
) -> Result<serde_json::Value, String> {
    vault_service::delete_space(&state, id).await
}

#[tauri::command]
pub fn vault_generate_password(opts: PasswordOptions) -> Result<GeneratedPasswordDto, String> {
    vault_service::generate_password(opts)
}

#[tauri::command]
pub fn vault_parse_otpauth(uri: String) -> Result<ParsedOtpAuthDto, String> {
    vault_service::parse_otpauth(uri)
}

#[tauri::command]
pub fn vault_build_otpauth_uri(
    email: String,
    secret: String,
    service_type: ServiceType,
    otp: OtpConfig,
) -> Result<UriDto, String> {
    vault_service::build_otpauth(email, secret, service_type, otp)
}

#[tauri::command]
pub async fn vault_export_archive(
    state: State<'_, VaultState>,
    passphrase: String,
    include_trash: bool,
) -> Result<ArchiveExportDto, String> {
    vault_service::export_archive(&state, passphrase, include_trash).await
}

#[tauri::command]
pub fn vault_decrypt_archive(
    archive_json: String,
    passphrase: String,
) -> Result<ArchiveDecryptDto, String> {
    vault_service::decrypt_archive(archive_json, passphrase)
}

#[tauri::command]
pub async fn vault_import_accounts(
    state: State<'_, VaultState>,
    accounts: Vec<AccountUpsertRequest>,
) -> Result<ImportResultDto, String> {
    vault_service::import_accounts(&state, accounts).await
}
