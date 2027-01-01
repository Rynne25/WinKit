use crate::env::{decrypt_for_env, encrypt_for_env, get_db};
use crate::error::ApiError;
use serde::Deserialize;
use std::collections::HashMap;
use vault_core::models::{
    sanitize_tags, AccountPayload, AccountRecord, AccountStatus, ServiceType,
};
use vault_core::totp::{clean_secret, sanitize_backup_codes};
use wasm_bindgen::JsValue;
use worker::Env;

#[derive(Deserialize)]
struct AccountRow {
    id: String,
    payload_enc: String,
    pinned: i64,
    status: String,
    tags: String,
    space_id: Option<String>,
    service_type: Option<String>,
    deleted_at: Option<i64>,
    last_checked_at: Option<i64>,
    is_decoy: Option<i64>,
    created_at: i64,
    updated_at: i64,
}

fn row_to_record(row: AccountRow, env: &Env) -> Result<AccountRecord, ApiError> {
    let payload: AccountPayload = decrypt_for_env(&row.payload_enc, env)?;
    let cleaned = clean_secret(&payload.secret);
    let raw_tags: Vec<String> = serde_json::from_str(&row.tags).unwrap_or_default();
    Ok(AccountRecord {
        id: row.id,
        email: payload.email,
        password: payload.password,
        secret: payload.secret,
        clean_secret: cleaned.cleaned,
        stripped_chars: cleaned.stripped,
        note: payload.note,
        backup_codes: sanitize_backup_codes(&payload.backup_codes),
        recovery_email: payload.recovery_email,
        recovery_phone: payload.recovery_phone,
        birth_date: payload.birth_date,
        created_hint: payload.created_hint,
        source: payload.source,
        proxy_hint: payload.proxy_hint,
        app_passwords: payload.app_passwords,
        custom_fields: payload.custom_fields,
        otp: payload.otp.sanitized(),
        pinned: row.pinned != 0,
        status: AccountStatus::from_lossy(&row.status),
        tags: sanitize_tags(&raw_tags),
        space_id: row.space_id,
        service_type: ServiceType::from_lossy(row.service_type.as_deref().unwrap_or("google")),
        is_decoy: row.is_decoy.unwrap_or(0) != 0,
        last_checked_at: row.last_checked_at,
        deleted_at: row.deleted_at,
        duplicate_count: 1,
        created_at: row.created_at,
        updated_at: row.updated_at,
    })
}

pub async fn list_accounts(
    env: &Env,
    include_deleted: bool,
    only_decoy: bool,
) -> Result<Vec<AccountRecord>, ApiError> {
    let db = get_db(env)?;
    let sql = if only_decoy {
        "SELECT id, payload_enc, pinned, status, tags, space_id, service_type, deleted_at, last_checked_at, is_decoy, created_at, updated_at \
         FROM accounts WHERE is_decoy = 1 AND deleted_at IS NULL ORDER BY pinned DESC, updated_at DESC"
    } else if include_deleted {
        "SELECT id, payload_enc, pinned, status, tags, space_id, service_type, deleted_at, last_checked_at, is_decoy, created_at, updated_at \
         FROM accounts WHERE is_decoy = 0 ORDER BY pinned DESC, updated_at DESC"
    } else {
        "SELECT id, payload_enc, pinned, status, tags, space_id, service_type, deleted_at, last_checked_at, is_decoy, created_at, updated_at \
         FROM accounts WHERE is_decoy = 0 AND deleted_at IS NULL ORDER BY pinned DESC, updated_at DESC"
    };
    let rows: Vec<AccountRow> = db
        .prepare(sql)
        .all()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .results()
        .map_err(|e| ApiError::Internal(e.to_string()))?;

    let mut accounts = Vec::with_capacity(rows.len());
    for row in rows {
        if let Ok(rec) = row_to_record(row, env) {
            accounts.push(rec);
        }
    }
    let mut counts: HashMap<String, usize> = HashMap::new();
    for acc in &accounts {
        if acc.deleted_at.is_none() {
            *counts.entry(acc.email.trim().to_lowercase()).or_insert(0) += 1;
        }
    }
    for acc in &mut accounts {
        acc.duplicate_count = counts
            .get(&acc.email.trim().to_lowercase())
            .copied()
            .unwrap_or(1);
    }
    Ok(accounts)
}

pub async fn get_account_by_id(env: &Env, id: &str) -> Result<Option<(AccountRecord, String)>, ApiError> {
    let db = get_db(env)?;
    let row = db
        .prepare(
            "SELECT id, payload_enc, pinned, status, tags, space_id, service_type, deleted_at, last_checked_at, is_decoy, created_at, updated_at \
             FROM accounts WHERE id = ?1",
        )
        .bind(&[JsValue::from_str(id)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .first::<AccountRow>(None)
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    match row {
        Some(r) => {
            let raw_enc = r.payload_enc.clone();
            Ok(Some((row_to_record(r, env)?, raw_enc)))
        }
        None => Ok(None),
    }
}

pub async fn insert_account(
    env: &Env,
    id: &str,
    payload: &AccountPayload,
    pinned: bool,
    status: &AccountStatus,
    tags: &[String],
    space_id: Option<&str>,
    service_type: &ServiceType,
    is_decoy: bool,
    now: i64,
) -> Result<(), ApiError> {
    let db = get_db(env)?;
    let enc = encrypt_for_env(payload, env)?;
    let tags_json = serde_json::to_string(&sanitize_tags(tags)).unwrap_or_else(|_| "[]".into());
    db.prepare(
        "INSERT INTO accounts (id, payload_enc, pinned, status, tags, space_id, service_type, is_decoy, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
    )
    .bind(&[
        JsValue::from_str(id),
        JsValue::from_str(&enc),
        JsValue::from_f64(if pinned { 1.0 } else { 0.0 }),
        JsValue::from_str(status.as_str()),
        JsValue::from_str(&tags_json),
        space_id.map(JsValue::from_str).unwrap_or(JsValue::NULL),
        JsValue::from_str(service_type.as_str()),
        JsValue::from_f64(if is_decoy { 1.0 } else { 0.0 }),
        JsValue::from_f64(now as f64),
    ])
    .map_err(|e| ApiError::Internal(e.to_string()))?
    .run()
    .await
    .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(())
}

pub async fn update_account(
    env: &Env,
    id: &str,
    payload: &AccountPayload,
    pinned: bool,
    status: &AccountStatus,
    tags: &[String],
    space_id: Option<&str>,
    service_type: &ServiceType,
    is_decoy: bool,
    now: i64,
) -> Result<(), ApiError> {
    let db = get_db(env)?;
    let enc = encrypt_for_env(payload, env)?;
    let tags_json = serde_json::to_string(&sanitize_tags(tags)).unwrap_or_else(|_| "[]".into());
    db.prepare(
        "UPDATE accounts SET payload_enc = ?1, pinned = ?2, status = ?3, tags = ?4, space_id = ?5, service_type = ?6, is_decoy = ?7, updated_at = ?8 WHERE id = ?9",
    )
    .bind(&[
        JsValue::from_str(&enc),
        JsValue::from_f64(if pinned { 1.0 } else { 0.0 }),
        JsValue::from_str(status.as_str()),
        JsValue::from_str(&tags_json),
        space_id.map(JsValue::from_str).unwrap_or(JsValue::NULL),
        JsValue::from_str(service_type.as_str()),
        JsValue::from_f64(if is_decoy { 1.0 } else { 0.0 }),
        JsValue::from_f64(now as f64),
        JsValue::from_str(id),
    ])
    .map_err(|e| ApiError::Internal(e.to_string()))?
    .run()
    .await
    .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(())
}

pub async fn set_deleted_at(env: &Env, id: &str, deleted_at: Option<i64>, now: i64) -> Result<(), ApiError> {
    let db = get_db(env)?;
    db.prepare("UPDATE accounts SET deleted_at = ?1, updated_at = ?2 WHERE id = ?3")
        .bind(&[
            deleted_at.map(|v| JsValue::from_f64(v as f64)).unwrap_or(JsValue::NULL),
            JsValue::from_f64(now as f64),
            JsValue::from_str(id),
        ])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .run()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(())
}

pub async fn mark_checked(env: &Env, id: &str, now: i64) -> Result<(), ApiError> {
    let db = get_db(env)?;
    db.prepare("UPDATE accounts SET last_checked_at = ?1, updated_at = ?1 WHERE id = ?2")
        .bind(&[JsValue::from_f64(now as f64), JsValue::from_str(id)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .run()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(())
}

pub async fn hard_delete_account(env: &Env, id: &str) -> Result<(), ApiError> {
    let db = get_db(env)?;
    db.prepare("DELETE FROM accounts WHERE id = ?1")
        .bind(&[JsValue::from_str(id)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .run()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(())
}

pub async fn purge_expired_trash(env: &Env, cutoff_ms: i64) -> Result<(), ApiError> {
    let db = get_db(env)?;
    db.prepare("DELETE FROM accounts WHERE deleted_at IS NOT NULL AND deleted_at < ?1")
        .bind(&[JsValue::from_f64(cutoff_ms as f64)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .run()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(())
}
