use crate::crypto::hash_with_salt;
use crate::db::accounts::get_account_by_id;
use crate::db::audit::write_audit;
use crate::db::shares::{consume_share, create_share};
use crate::env::{get_env_secret, now_ms};
use crate::error::{json_response, ApiError};
use crate::services::auth_service::require_primary_auth;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use vault_core::models::{ShareCreateRequest, ShareCreateResponse, SharePayload};
use worker::{Request, Response, Result as WorkerResult, RouteContext};

pub async fn create(mut req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let body: ShareCreateRequest = match req.json().await {
        Ok(b) => b,
        Err(_) => return ApiError::BadRequest("JSON không hợp lệ".into()).into_response(),
    };
    let Some((acc, _)) = get_account_by_id(env, &body.account_id).await.ok().flatten() else {
        return ApiError::NotFound("Không tìm thấy tài khoản".into()).into_response();
    };
    let mut raw_token = [0u8; 24];
    if getrandom::getrandom(&mut raw_token).is_err() {
        return ApiError::Internal("RNG lỗi".into()).into_response();
    }
    let token = URL_SAFE_NO_PAD.encode(raw_token);
    let salt = get_env_secret(env, "SESSION_SECRET").unwrap_or_default();
    let token_hash = hash_with_salt(&token, &salt);
    let now = now_ms();
    let ttl_ms = (body.ttl_minutes.clamp(1, 1440) as i64) * 60 * 1000;
    let expires_at = now + ttl_ms;
    let max_views = body.max_views.clamp(1, 5);

    let payload = SharePayload {
        email: acc.email,
        service_type: acc.service_type.as_str().to_string(),
        password: body.include_password.then_some(acc.password),
        secret: body.include_secret.then_some(acc.clean_secret),
        backup_codes: if body.include_backup_codes {
            acc.backup_codes.into_iter().filter(|b| !b.used).map(|b| b.code).collect()
        } else {
            vec![]
        },
        note: acc.note,
    };

    let id = match create_share(env, &token_hash, &payload, expires_at, max_views, now).await {
        Ok(id) => id,
        Err(e) => return e.into_response(),
    };
    write_audit(env, "share_created", Some(&body.account_id), None, None, "{}", now).await;
    json_response(&ShareCreateResponse { id, token, expires_at, max_views }, 201, &[])
}

pub async fn consume(_req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    let Some(token) = ctx.param("token").map(|s| s.to_string()) else {
        return ApiError::BadRequest("Thiếu token".into()).into_response();
    };
    let salt = get_env_secret(env, "SESSION_SECRET").unwrap_or_default();
    let token_hash = hash_with_salt(&token, &salt);
    match consume_share(env, &token_hash, now_ms()).await {
        Ok(payload) => json_response(&serde_json::json!({ "ok": true, "payload": payload }), 200, &[]),
        Err(e) => e.into_response(),
    }
}
