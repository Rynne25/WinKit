use crate::crypto::{verify_session_token, SessionClaims};
use crate::db::settings::get_session_version;
use crate::env::{get_env_secret, now_ms, parse_cookie_value, SESSION_COOKIE};
use crate::error::ApiError;
use worker::{Env, Request};

pub async fn get_authenticated_session(req: &Request, env: &Env) -> Option<SessionClaims> {
    let secret = get_env_secret(env, "SESSION_SECRET").ok()?;
    let token = parse_cookie_value(req, SESSION_COOKIE)?;
    let ver = get_session_version(env).await;
    let now_sec = now_ms() / 1000;
    verify_session_token(&token, &secret, now_sec, ver)
}

pub async fn require_auth(req: &Request, env: &Env) -> Result<SessionClaims, ApiError> {
    get_authenticated_session(req, env)
        .await
        .ok_or_else(|| ApiError::Unauthorized("Chưa đăng nhập hoặc phiên đã hết hạn".into()))
}

pub async fn require_primary_auth(req: &Request, env: &Env) -> Result<SessionClaims, ApiError> {
    let claims = require_auth(req, env).await?;
    if claims.decoy {
        return Err(ApiError::Unauthorized(
            "Không khả dụng trong phiên này".into(),
        ));
    }
    Ok(claims)
}
