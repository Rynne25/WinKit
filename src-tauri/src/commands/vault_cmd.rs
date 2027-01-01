use std::collections::HashMap;

use tauri::State;
use vault_core::models::{
    AccountUpsertRequest, BulkActionKind, OtpConfig, SecurityPrefs, ServiceType,
    ShareCreateRequest, Space, SpaceInput, TelegramConfig,
};
use vault_core::security::PasswordOptions;

use crate::services::vault_service::{
    self, ArchiveDecryptDto, ArchiveExportDto, GeneratedPasswordDto, ImportResultDto,
    MigratedOtpEntryDto, MigratedOtpEntryInput, ParsedOtpAuthDto, SaveApiUrlDto, TotpCodeDto,
    TotpRefreshItem, UriDto, VaultMode, VaultSessionStatus, VaultState,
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
    mode: Option<VaultMode>,
) -> Result<VaultSessionStatus, String> {
    vault_service::login(&state, api_url, pin, remember, mode).await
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

#[tauri::command]
pub fn vault_save_api_url(api_url: String) -> Result<SaveApiUrlDto, String> {
    vault_service::save_api_url(api_url)
}

#[tauri::command]
pub async fn vault_change_pin(
    state: State<'_, VaultState>,
    current_pin: String,
    new_pin: String,
) -> Result<serde_json::Value, String> {
    vault_service::change_pin(&state, current_pin, new_pin).await
}

#[tauri::command]
pub async fn vault_get_account_versions(
    state: State<'_, VaultState>,
    id: String,
) -> Result<serde_json::Value, String> {
    vault_service::get_account_versions(&state, id).await
}

#[tauri::command]
pub async fn vault_import_bulk(
    state: State<'_, VaultState>,
    text: String,
    tags: Vec<String>,
    space_id: Option<String>,
    replace_all: bool,
) -> Result<serde_json::Value, String> {
    vault_service::import_bulk(&state, text, tags, space_id, replace_all).await
}

#[tauri::command]
pub async fn vault_bulk_action(
    state: State<'_, VaultState>,
    ids: Vec<String>,
    action: BulkActionKind,
) -> Result<serde_json::Value, String> {
    vault_service::bulk_action(&state, ids, action).await
}

#[tauri::command]
pub async fn vault_export_data(
    state: State<'_, VaultState>,
    format: String,
    template: Option<String>,
    passphrase: Option<String>,
    ids: Option<Vec<String>>,
) -> Result<serde_json::Value, String> {
    vault_service::export_data(&state, format, template, passphrase, ids).await
}

#[tauri::command]
pub async fn vault_get_health_report(
    state: State<'_, VaultState>,
) -> Result<serde_json::Value, String> {
    vault_service::get_health_report(&state).await
}

#[tauri::command]
pub async fn vault_get_duplicates(
    state: State<'_, VaultState>,
) -> Result<serde_json::Value, String> {
    vault_service::get_duplicates(&state).await
}

#[tauri::command]
pub async fn vault_get_audit(state: State<'_, VaultState>) -> Result<serde_json::Value, String> {
    vault_service::get_audit(&state).await
}

#[tauri::command]
pub async fn vault_list_snapshots(
    state: State<'_, VaultState>,
) -> Result<serde_json::Value, String> {
    vault_service::list_snapshots(&state).await
}

#[tauri::command]
pub async fn vault_create_snapshot(
    state: State<'_, VaultState>,
) -> Result<serde_json::Value, String> {
    vault_service::create_snapshot(&state).await
}

#[tauri::command]
pub async fn vault_delete_snapshot(
    state: State<'_, VaultState>,
    id: String,
) -> Result<serde_json::Value, String> {
    vault_service::delete_snapshot(&state, id).await
}

#[tauri::command]
pub async fn vault_create_share(
    state: State<'_, VaultState>,
    input: ShareCreateRequest,
) -> Result<serde_json::Value, String> {
    vault_service::create_share(&state, input).await
}

#[tauri::command]
pub async fn vault_consume_share(
    state: State<'_, VaultState>,
    token: String,
) -> Result<serde_json::Value, String> {
    vault_service::consume_share(&state, token).await
}

#[tauri::command]
pub async fn vault_get_settings(state: State<'_, VaultState>) -> Result<serde_json::Value, String> {
    vault_service::get_settings(&state).await
}

#[tauri::command]
pub async fn vault_update_prefs(
    state: State<'_, VaultState>,
    prefs: SecurityPrefs,
) -> Result<serde_json::Value, String> {
    vault_service::update_prefs(&state, prefs).await
}

#[tauri::command]
pub async fn vault_update_duress(
    state: State<'_, VaultState>,
    pin: String,
) -> Result<serde_json::Value, String> {
    vault_service::update_duress(&state, pin).await
}

#[tauri::command]
pub async fn vault_update_telegram(
    state: State<'_, VaultState>,
    config: TelegramConfig,
) -> Result<serde_json::Value, String> {
    vault_service::update_telegram(&state, config).await
}

#[tauri::command]
pub async fn vault_test_telegram(
    state: State<'_, VaultState>,
) -> Result<serde_json::Value, String> {
    vault_service::test_telegram(&state).await
}

#[tauri::command]
pub fn vault_decode_migration(uri: String) -> Result<Vec<MigratedOtpEntryDto>, String> {
    vault_service::decode_migration(uri)
}

#[tauri::command]
pub fn vault_encode_migration(entries: Vec<MigratedOtpEntryInput>) -> Result<UriDto, String> {
    vault_service::encode_migration(entries)
}
