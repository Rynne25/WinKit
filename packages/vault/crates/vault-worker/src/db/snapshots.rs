use crate::env::{encrypt_for_env, get_db, get_r2_optional};
use crate::error::ApiError;
use serde::Deserialize;
use vault_core::models::{AccountRecord, SnapshotSummary};
use wasm_bindgen::JsValue;
use worker::Env;

#[derive(Deserialize)]
struct SnapshotRow {
    id: String,
    label: String,
    storage: String,
    account_count: i64,
    size_bytes: i64,
    created_at: i64,
}

pub async fn create_snapshot(
    env: &Env,
    label: &str,
    accounts: &[AccountRecord],
    now: i64,
) -> Result<SnapshotSummary, ApiError> {
    let id = uuid::Uuid::new_v4().to_string();
    let enc = encrypt_for_env(&accounts, env)?;
    let size_bytes = enc.len() as i64;
    let account_count = accounts.len() as i64;

    let (storage, r2_key, payload_enc) = if let Some(bucket) = get_r2_optional(env) {
        let key = format!("snapshots/{now}-{id}.json.enc");
        if bucket.put(&key, enc.as_bytes().to_vec()).execute().await.is_ok() {
            ("r2".to_string(), Some(key), None)
        } else {
            ("d1".to_string(), None, Some(enc))
        }
    } else {
        ("d1".to_string(), None, Some(enc))
    };

    let db = get_db(env)?;
    db.prepare(
        "INSERT INTO snapshots (id, label, storage, r2_key, payload_enc, account_count, size_bytes, created_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
    )
    .bind(&[
        JsValue::from_str(&id),
        JsValue::from_str(label),
        JsValue::from_str(&storage),
        r2_key.as_deref().map(JsValue::from_str).unwrap_or(JsValue::NULL),
        payload_enc.as_deref().map(JsValue::from_str).unwrap_or(JsValue::NULL),
        JsValue::from_f64(account_count as f64),
        JsValue::from_f64(size_bytes as f64),
        JsValue::from_f64(now as f64),
    ])
    .map_err(|e| ApiError::Internal(e.to_string()))?
    .run()
    .await
    .map_err(|e| ApiError::Internal(e.to_string()))?;

    Ok(SnapshotSummary {
        id,
        label: label.to_string(),
        storage,
        account_count,
        size_bytes,
        created_at: now,
    })
}

pub async fn list_snapshots(env: &Env) -> Result<Vec<SnapshotSummary>, ApiError> {
    let db = get_db(env)?;
    let rows: Vec<SnapshotRow> = db
        .prepare(
            "SELECT id, label, storage, account_count, size_bytes, created_at \
             FROM snapshots ORDER BY created_at DESC LIMIT 30",
        )
        .all()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .results()
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(rows
        .into_iter()
        .map(|r| SnapshotSummary {
            id: r.id,
            label: r.label,
            storage: r.storage,
            account_count: r.account_count,
            size_bytes: r.size_bytes,
            created_at: r.created_at,
        })
        .collect())
}

#[derive(Deserialize)]
struct SnapshotKeyRow {
    r2_key: Option<String>,
}

pub async fn delete_snapshot(env: &Env, id: &str) -> Result<bool, ApiError> {
    let db = get_db(env)?;
    let row: Option<SnapshotKeyRow> = db
        .prepare("SELECT r2_key FROM snapshots WHERE id = ?1 LIMIT 1")
        .bind(&[JsValue::from_str(id)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .first(None)
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    let Some(found) = row else {
        return Ok(false);
    };
    if let (Some(bucket), Some(key)) = (get_r2_optional(env), found.r2_key) {
        if !key.is_empty() {
            let _ = bucket.delete(&key).await;
        }
    }
    db.prepare("DELETE FROM snapshots WHERE id = ?1")
        .bind(&[JsValue::from_str(id)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .run()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(true)
}
