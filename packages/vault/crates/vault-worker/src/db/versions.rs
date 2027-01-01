use crate::env::{decrypt_for_env, get_db};
use crate::error::ApiError;
use serde::Deserialize;
use vault_core::models::{AccountPayload, AccountStatus, AccountVersion};
use wasm_bindgen::JsValue;
use worker::Env;

#[derive(Deserialize)]
struct VersionRow {
    id: String,
    account_id: String,
    payload_enc: String,
    status: String,
    tags: String,
    reason: String,
    created_at: i64,
}

pub async fn save_version(
    env: &Env,
    account_id: &str,
    payload_enc: &str,
    status: &AccountStatus,
    tags: &[String],
    reason: &str,
    now: i64,
) -> Result<(), ApiError> {
    let db = get_db(env)?;
    let id = uuid::Uuid::new_v4().to_string();
    let tags_json = serde_json::to_string(tags).unwrap_or_else(|_| "[]".into());
    db.prepare(
        "INSERT INTO account_versions (id, account_id, payload_enc, status, tags, reason, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    )
    .bind(&[
        JsValue::from_str(&id),
        JsValue::from_str(account_id),
        JsValue::from_str(payload_enc),
        JsValue::from_str(status.as_str()),
        JsValue::from_str(&tags_json),
        JsValue::from_str(reason),
        JsValue::from_f64(now as f64),
    ])
    .map_err(|e| ApiError::Internal(e.to_string()))?
    .run()
    .await
    .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(())
}

pub async fn list_versions(env: &Env, account_id: &str) -> Result<Vec<AccountVersion>, ApiError> {
    let db = get_db(env)?;
    let rows: Vec<VersionRow> = db
        .prepare(
            "SELECT id, account_id, payload_enc, status, tags, reason, created_at \
             FROM account_versions WHERE account_id = ?1 ORDER BY created_at DESC LIMIT 20",
        )
        .bind(&[JsValue::from_str(account_id)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .all()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .results()
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    let mut out = Vec::new();
    for r in rows {
        if let Ok(payload) = decrypt_for_env::<AccountPayload>(&r.payload_enc, env) {
            out.push(AccountVersion {
                id: r.id,
                account_id: r.account_id,
                reason: r.reason,
                status: AccountStatus::from_lossy(&r.status),
                tags: serde_json::from_str(&r.tags).unwrap_or_default(),
                payload,
                created_at: r.created_at,
            });
        }
    }
    Ok(out)
}
