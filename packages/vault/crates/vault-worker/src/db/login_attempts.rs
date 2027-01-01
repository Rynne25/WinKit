use crate::env::{get_db, LOCK_DURATION_MS, MAX_FAIL_ATTEMPTS};
use crate::error::ApiError;
use serde::Deserialize;
use wasm_bindgen::JsValue;
use worker::Env;

#[derive(Deserialize)]
struct AttemptRow {
    fail_count: i64,
    locked_until: i64,
}

pub async fn check_rate_limit(env: &Env, ip_hash: &str, now: i64) -> Result<(), ApiError> {
    let db = get_db(env)?;
    let row = db
        .prepare("SELECT fail_count, locked_until FROM login_attempts WHERE ip_hash = ?1")
        .bind(&[JsValue::from_str(ip_hash)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .first::<AttemptRow>(None)
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    if let Some(attempt) = row {
        if attempt.locked_until > now {
            let secs = ((attempt.locked_until - now + 999) / 1000).max(1);
            return Err(ApiError::TooManyRequests(format!(
                "Sai quá 5 lần. Vui lòng thử lại sau {secs} giây."
            )));
        }
    }
    Ok(())
}

pub async fn record_failure(env: &Env, ip_hash: &str, now: i64) -> Result<(i64, bool), ApiError> {
    let db = get_db(env)?;
    let prev = db
        .prepare("SELECT fail_count, locked_until FROM login_attempts WHERE ip_hash = ?1")
        .bind(&[JsValue::from_str(ip_hash)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .first::<AttemptRow>(None)
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    let next_count = prev
        .map(|a| if a.locked_until > 0 && a.locked_until <= now { 1 } else { a.fail_count + 1 })
        .unwrap_or(1);
    let locked_until = if next_count >= MAX_FAIL_ATTEMPTS {
        now + LOCK_DURATION_MS
    } else {
        0
    };
    db.prepare(
        "INSERT INTO login_attempts (ip_hash, fail_count, locked_until, updated_at) VALUES (?1, ?2, ?3, ?4) \
         ON CONFLICT(ip_hash) DO UPDATE SET fail_count = excluded.fail_count, locked_until = excluded.locked_until, updated_at = excluded.updated_at",
    )
    .bind(&[
        JsValue::from_str(ip_hash),
        JsValue::from_f64(next_count as f64),
        JsValue::from_f64(locked_until as f64),
        JsValue::from_f64(now as f64),
    ])
    .map_err(|e| ApiError::Internal(e.to_string()))?
    .run()
    .await
    .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(((MAX_FAIL_ATTEMPTS - next_count).max(0), locked_until > 0))
}

pub async fn clear_failures(env: &Env, ip_hash: &str) -> Result<(), ApiError> {
    let db = get_db(env)?;
    db.prepare("DELETE FROM login_attempts WHERE ip_hash = ?1")
        .bind(&[JsValue::from_str(ip_hash)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .run()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(())
}
