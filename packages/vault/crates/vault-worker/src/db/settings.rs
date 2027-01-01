use crate::env::{decrypt_for_env, encrypt_for_env, get_db};
use crate::error::ApiError;
use serde::{Deserialize, Serialize};
use vault_core::models::{SecurityPrefs, TelegramConfig};
use wasm_bindgen::JsValue;
use worker::Env;

#[derive(Deserialize)]
struct SettingRow {
    value_enc: String,
}

#[derive(Serialize, Deserialize)]
struct PinValue {
    pin: String,
}

#[derive(Serialize, Deserialize)]
struct VersionValue {
    version: u64,
}

async fn get_raw(env: &Env, key: &str) -> Result<Option<String>, ApiError> {
    let db = get_db(env)?;
    let row = db
        .prepare("SELECT value_enc FROM vault_settings WHERE key = ?1")
        .bind(&[JsValue::from_str(key)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .first::<SettingRow>(None)
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(row.map(|r| r.value_enc))
}

async fn set_raw(env: &Env, key: &str, value_enc: &str, now: i64) -> Result<(), ApiError> {
    let db = get_db(env)?;
    db.prepare(
        "INSERT INTO vault_settings (key, value_enc, updated_at) VALUES (?1, ?2, ?3) \
         ON CONFLICT(key) DO UPDATE SET value_enc = excluded.value_enc, updated_at = excluded.updated_at",
    )
    .bind(&[
        JsValue::from_str(key),
        JsValue::from_str(value_enc),
        JsValue::from_f64(now as f64),
    ])
    .map_err(|e| ApiError::Internal(e.to_string()))?
    .run()
    .await
    .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(())
}

pub async fn get_effective_pin(env: &Env) -> Result<String, ApiError> {
    if let Ok(Some(enc)) = get_raw(env, "custom_pin").await {
        if let Ok(val) = decrypt_for_env::<PinValue>(&enc, env) {
            if !val.pin.is_empty() {
                return Ok(val.pin);
            }
        }
    }
    env.secret("VAULT_PIN")
        .map(|s| s.to_string())
        .map_err(|_| ApiError::Internal("Thiếu VAULT_PIN".to_string()))
}

pub async fn set_custom_pin(env: &Env, new_pin: &str, now: i64) -> Result<(), ApiError> {
    let enc = encrypt_for_env(&PinValue { pin: new_pin.to_string() }, env)?;
    set_raw(env, "custom_pin", &enc, now).await
}

pub async fn get_duress_pin(env: &Env) -> Option<String> {
    let enc = get_raw(env, "duress_pin").await.ok()??;
    let val = decrypt_for_env::<PinValue>(&enc, env).ok()?;
    if val.pin.is_empty() {
        None
    } else {
        Some(val.pin)
    }
}

pub async fn set_duress_pin(env: &Env, pin: &str, now: i64) -> Result<(), ApiError> {
    let enc = encrypt_for_env(&PinValue { pin: pin.to_string() }, env)?;
    set_raw(env, "duress_pin", &enc, now).await
}

pub async fn get_session_version(env: &Env) -> u64 {
    let Ok(Some(enc)) = get_raw(env, "session_version").await else {
        return 1;
    };
    decrypt_for_env::<VersionValue>(&enc, env)
        .map(|v| v.version.max(1))
        .unwrap_or(1)
}

pub async fn bump_session_version(env: &Env, now: i64) -> Result<u64, ApiError> {
    let next = get_session_version(env).await + 1;
    let enc = encrypt_for_env(&VersionValue { version: next }, env)?;
    set_raw(env, "session_version", &enc, now).await?;
    Ok(next)
}

pub async fn get_security_prefs(env: &Env) -> SecurityPrefs {
    let Ok(Some(enc)) = get_raw(env, "security_prefs").await else {
        return SecurityPrefs::default();
    };
    decrypt_for_env::<SecurityPrefs>(&enc, env).unwrap_or_default()
}

pub async fn set_security_prefs(
    env: &Env,
    prefs: &SecurityPrefs,
    now: i64,
) -> Result<(), ApiError> {
    let enc = encrypt_for_env(prefs, env)?;
    set_raw(env, "security_prefs", &enc, now).await
}

pub async fn get_telegram_config(env: &Env) -> TelegramConfig {
    let Ok(Some(enc)) = get_raw(env, "telegram_config").await else {
        return TelegramConfig::default();
    };
    decrypt_for_env::<TelegramConfig>(&enc, env).unwrap_or_default()
}

pub async fn set_telegram_config(
    env: &Env,
    cfg: &TelegramConfig,
    now: i64,
) -> Result<(), ApiError> {
    let enc = encrypt_for_env(cfg, env)?;
    set_raw(env, "telegram_config", &enc, now).await
}
