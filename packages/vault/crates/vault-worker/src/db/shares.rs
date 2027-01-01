use crate::env::{decrypt_for_env, encrypt_for_env, get_db};
use crate::error::ApiError;
use serde::Deserialize;
use vault_core::models::SharePayload;
use wasm_bindgen::JsValue;
use worker::Env;

#[derive(Deserialize)]
struct ShareRow {
    id: String,
    payload_enc: String,
    expires_at: i64,
    max_views: i64,
    views: i64,
}

pub async fn create_share(
    env: &Env,
    token_hash: &str,
    payload: &SharePayload,
    expires_at: i64,
    max_views: u32,
    now: i64,
) -> Result<String, ApiError> {
    let id = uuid::Uuid::new_v4().to_string();
    let enc = encrypt_for_env(payload, env)?;
    let db = get_db(env)?;
    db.prepare(
        "INSERT INTO one_time_shares (id, token_hash, payload_enc, expires_at, max_views, views, created_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6)",
    )
    .bind(&[
        JsValue::from_str(&id),
        JsValue::from_str(token_hash),
        JsValue::from_str(&enc),
        JsValue::from_f64(expires_at as f64),
        JsValue::from_f64(max_views.clamp(1, 5) as f64),
        JsValue::from_f64(now as f64),
    ])
    .map_err(|e| ApiError::Internal(e.to_string()))?
    .run()
    .await
    .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(id)
}

pub async fn consume_share(env: &Env, token_hash: &str, now: i64) -> Result<SharePayload, ApiError> {
    let db = get_db(env)?;
    let row = db
        .prepare(
            "SELECT id, payload_enc, expires_at, max_views, views FROM one_time_shares WHERE token_hash = ?1",
        )
        .bind(&[JsValue::from_str(token_hash)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .first::<ShareRow>(None)
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound("Link không tồn tại hoặc đã bị hủy".into()))?;

    if row.expires_at <= now || row.views >= row.max_views {
        let _ = db
            .prepare("DELETE FROM one_time_shares WHERE id = ?1")
            .bind(&[JsValue::from_str(&row.id)])
            .map_err(|e| ApiError::Internal(e.to_string()))?
            .run()
            .await;
        return Err(ApiError::NotFound("Link chia sẻ đã hết hạn hoặc đã dùng hết lượt xem".into()));
    }

    let next_views = row.views + 1;
    if next_views >= row.max_views {
        db.prepare("DELETE FROM one_time_shares WHERE id = ?1")
            .bind(&[JsValue::from_str(&row.id)])
            .map_err(|e| ApiError::Internal(e.to_string()))?
            .run()
            .await
            .map_err(|e| ApiError::Internal(e.to_string()))?;
    } else {
        db.prepare("UPDATE one_time_shares SET views = ?1 WHERE id = ?2")
            .bind(&[JsValue::from_f64(next_views as f64), JsValue::from_str(&row.id)])
            .map_err(|e| ApiError::Internal(e.to_string()))?
            .run()
            .await
            .map_err(|e| ApiError::Internal(e.to_string()))?;
    }

    decrypt_for_env::<SharePayload>(&row.payload_enc, env)
}
