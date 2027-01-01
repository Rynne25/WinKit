use crate::crypto::{decrypt_json, encrypt_json};
use crate::error::ApiError;
use worker::{Env, Request};

pub const SESSION_COOKIE: &str = "vault_session";
pub const MAX_FAIL_ATTEMPTS: i64 = 5;
pub const LOCK_DURATION_MS: i64 = 5 * 60 * 1000;
pub const SHORT_SESSION_TTL: i64 = 12 * 60 * 60;
pub const LONG_SESSION_TTL: i64 = 30 * 24 * 60 * 60;

pub fn get_env_secret(env: &Env, name: &str) -> Result<String, ApiError> {
    env.secret(name)
        .map(|s| s.to_string())
        .map_err(|_| ApiError::Internal(format!("Thiếu Worker Secret: {name}")))
}

pub fn get_db(env: &Env) -> Result<worker::D1Database, ApiError> {
    env.d1("DB")
        .map_err(|_| ApiError::Internal("Thiếu binding D1 DB".to_string()))
}

pub fn get_r2_optional(env: &Env) -> Option<worker::Bucket> {
    env.bucket("BACKUPS").ok()
}

pub fn now_ms() -> i64 {
    js_sys_now_ms()
}

fn js_sys_now_ms() -> i64 {
    worker::Date::now().as_millis() as i64
}

pub fn get_client_ip(req: &Request) -> String {
    if let Ok(Some(ip)) = req.headers().get("CF-Connecting-IP") {
        return ip;
    }
    if let Ok(Some(xff)) = req.headers().get("X-Forwarded-For") {
        if let Some(first) = xff.split(',').next() {
            return first.trim().to_string();
        }
    }
    "local".to_string()
}

pub fn get_user_agent(req: &Request) -> String {
    req.headers()
        .get("User-Agent")
        .ok()
        .flatten()
        .unwrap_or_default()
        .chars()
        .take(200)
        .collect()
}

pub fn parse_cookie_value(req: &Request, name: &str) -> Option<String> {
    let header = req.headers().get("Cookie").ok().flatten()?;
    for part in header.split(';') {
        let (k, v) = part.split_once('=')?;
        if k.trim() == name {
            return Some(percent_decode(v.trim()));
        }
    }
    None
}

fn percent_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(s) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(v) = u8::from_str_radix(s, 16) {
                    out.push(v);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

pub fn build_session_cookie(token: &str, max_age: i64, is_https: bool) -> String {
    let mut parts = vec![
        format!("{SESSION_COOKIE}={token}"),
        "Path=/".to_string(),
        "HttpOnly".to_string(),
        "SameSite=Lax".to_string(),
        format!("Max-Age={max_age}"),
    ];
    if is_https {
        parts.push("Secure".to_string());
    }
    parts.join("; ")
}

pub fn encrypt_for_env<T: serde::Serialize>(val: &T, env: &Env) -> Result<String, ApiError> {
    let key = get_env_secret(env, "VAULT_ENCRYPTION_KEY")?;
    encrypt_json(val, &key).map_err(ApiError::Internal)
}

pub fn decrypt_for_env<T: serde::de::DeserializeOwned>(
    encoded: &str,
    env: &Env,
) -> Result<T, ApiError> {
    let key = get_env_secret(env, "VAULT_ENCRYPTION_KEY")?;
    decrypt_json(encoded, &key).map_err(ApiError::Internal)
}
