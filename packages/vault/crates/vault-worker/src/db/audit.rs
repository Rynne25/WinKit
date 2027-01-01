use crate::env::get_db;
use crate::error::ApiError;
use serde::Deserialize;
use vault_core::models::AuditLogEntry;
use wasm_bindgen::JsValue;
use worker::Env;

#[derive(Deserialize)]
struct AuditRow {
    id: String,
    event_type: String,
    target_id: Option<String>,
    ip_hash: Option<String>,
    user_agent: Option<String>,
    meta_json: String,
    created_at: i64,
}

pub async fn write_audit(
    env: &Env,
    event_type: &str,
    target_id: Option<&str>,
    ip_hash: Option<&str>,
    user_agent: Option<&str>,
    meta_json: &str,
    now: i64,
) {
    let Ok(db) = get_db(env) else { return };
    let id = uuid::Uuid::new_v4().to_string();
    let Ok(stmt) = db
        .prepare(
            "INSERT INTO audit_logs (id, event_type, target_id, ip_hash, user_agent, meta_json, created_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        )
        .bind(&[
            JsValue::from_str(&id),
            JsValue::from_str(event_type),
            target_id.map(JsValue::from_str).unwrap_or(JsValue::NULL),
            ip_hash.map(JsValue::from_str).unwrap_or(JsValue::NULL),
            user_agent.map(JsValue::from_str).unwrap_or(JsValue::NULL),
            JsValue::from_str(meta_json),
            JsValue::from_f64(now as f64),
        ])
    else {
        return;
    };
    let _ = stmt.run().await;
}

pub async fn list_audit(env: &Env, limit: i64) -> Result<Vec<AuditLogEntry>, ApiError> {
    let db = get_db(env)?;
    let lim = limit.clamp(1, 200);
    let rows: Vec<AuditRow> = db
        .prepare(
            "SELECT id, event_type, target_id, ip_hash, user_agent, meta_json, created_at \
             FROM audit_logs ORDER BY created_at DESC LIMIT ?1",
        )
        .bind(&[JsValue::from_f64(lim as f64)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .all()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .results()
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(rows
        .into_iter()
        .map(|r| AuditLogEntry {
            id: r.id,
            event_type: r.event_type,
            target_id: r.target_id,
            ip_hash: r.ip_hash,
            user_agent: r.user_agent,
            meta_json: r.meta_json,
            created_at: r.created_at,
        })
        .collect())
}
