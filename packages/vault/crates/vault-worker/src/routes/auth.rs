use crate::crypto::{create_session_token, hash_with_salt, verify_secret_timing_safe};
use crate::db::audit::write_audit;
use crate::db::login_attempts::{check_rate_limit, clear_failures, record_failure};
use crate::db::settings::{
    bump_session_version, get_duress_pin, get_effective_pin, get_session_version, set_custom_pin,
};
use crate::env::{
    build_session_cookie, get_client_ip, get_env_secret, get_user_agent, now_ms, LONG_SESSION_TTL,
    SHORT_SESSION_TTL,
};
use crate::error::{json_response, ApiError};
use crate::services::auth_service::{get_authenticated_session, require_primary_auth};
use crate::services::telegram::send_telegram_alert;
use vault_core::models::{AuthStatusResponse, ChangePinRequest, LoginRequest};
use worker::{Request, Response, Result as WorkerResult, RouteContext};

fn is_https(req: &Request) -> bool {
    req.url().map(|u| u.scheme() == "https").unwrap_or(true)
}

pub async fn status(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let session = get_authenticated_session(&req, &ctx.env).await;
    let ver = get_session_version(&ctx.env).await;
    let resp = AuthStatusResponse {
        authenticated: session.is_some(),
        is_decoy: session.map(|s| s.decoy).unwrap_or(false),
        server_time: now_ms(),
        session_version: ver,
    };
    json_response(&resp, 200, &[])
}

pub async fn login(mut req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    let now = now_ms();
    let salt = match get_env_secret(env, "SESSION_SECRET") {
        Ok(s) => s,
        Err(e) => return e.into_response(),
    };
    let ip_hash = hash_with_salt(&get_client_ip(&req), &salt);
    let ua = get_user_agent(&req);

    if let Err(e) = check_rate_limit(env, &ip_hash, now).await {
        return e.into_response();
    }

    let body: LoginRequest = match req.json().await {
        Ok(b) => b,
        Err(_) => return ApiError::BadRequest("JSON không hợp lệ".into()).into_response(),
    };

    let expected = match get_effective_pin(env).await {
        Ok(p) => p,
        Err(e) => return e.into_response(),
    };
    let is_primary = verify_secret_timing_safe(&body.pin, &expected);
    let is_decoy = if !is_primary {
        get_duress_pin(env)
            .await
            .map(|dp| verify_secret_timing_safe(&body.pin, &dp))
            .unwrap_or(false)
    } else {
        false
    };

    if !is_primary && !is_decoy {
        let (remaining, locked) = match record_failure(env, &ip_hash, now).await {
            Ok(v) => v,
            Err(e) => return e.into_response(),
        };
        write_audit(env, "login_fail", None, Some(&ip_hash), Some(&ua), "{}", now).await;
        if locked {
            send_telegram_alert(env, "login_fail", "⚠️ 2FA Vault: IP bị tạm khóa sau 5 lần sai PIN.").await;
        }
        let msg = if locked {
            "Sai quá 5 lần. Đã tạm khóa 5 phút.".to_string()
        } else {
            format!("Sai mật khẩu/PIN (còn {remaining} lần thử).")
        };
        return ApiError::Unauthorized(msg).into_response();
    }

    let _ = clear_failures(env, &ip_hash).await;
    let ver = get_session_version(env).await;
    let ttl = if body.remember && !is_decoy {
        LONG_SESSION_TTL
    } else {
        SHORT_SESSION_TTL
    };
    let token = match create_session_token(&salt, ttl, now / 1000, ver, is_decoy) {
        Ok(t) => t,
        Err(e) => return ApiError::Internal(e).into_response(),
    };
    let cookie = build_session_cookie(&token, ttl, is_https(&req));
    if !is_decoy {
        write_audit(env, "login_ok", None, Some(&ip_hash), Some(&ua), "{}", now).await;
        send_telegram_alert(env, "login_ok", "🔐 2FA Vault: Có phiên đăng nhập mới.").await;
    }

    json_response(
        &serde_json::json!({ "ok": true, "isDecoy": is_decoy, "serverTime": now }),
        200,
        &[("Set-Cookie", &cookie)],
    )
}

pub async fn logout(req: Request, _ctx: RouteContext<()>) -> WorkerResult<Response> {
    let cookie = build_session_cookie("", 0, is_https(&req));
    json_response(&serde_json::json!({ "ok": true }), 200, &[("Set-Cookie", &cookie)])
}

pub async fn change_pin(mut req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let now = now_ms();
    let salt = match get_env_secret(env, "SESSION_SECRET") {
        Ok(s) => s,
        Err(e) => return e.into_response(),
    };
    let ip_hash = hash_with_salt(&format!("cp:{}", get_client_ip(&req)), &salt);
    let ua = get_user_agent(&req);

    if let Err(e) = check_rate_limit(env, &ip_hash, now).await {
        return e.into_response();
    }

    let body: ChangePinRequest = match req.json().await {
        Ok(b) => b,
        Err(_) => return ApiError::BadRequest("JSON không hợp lệ".into()).into_response(),
    };
    let new_pin = body.new_pin.trim();
    if new_pin.chars().count() < 4 || new_pin.chars().count() > 64 {
        return ApiError::BadRequest("PIN mới phải từ 4 đến 64 ký tự".into()).into_response();
    }
    let current = match get_effective_pin(env).await {
        Ok(p) => p,
        Err(e) => return e.into_response(),
    };
    if !verify_secret_timing_safe(&body.current_pin, &current) {
        let _ = record_failure(env, &ip_hash, now).await;
        write_audit(env, "pin_change_fail", None, Some(&ip_hash), Some(&ua), "{}", now).await;
        return ApiError::BadRequest("PIN hiện tại không chính xác".into()).into_response();
    }
    let _ = clear_failures(env, &ip_hash).await;
    if let Err(e) = set_custom_pin(env, new_pin, now).await {
        return e.into_response();
    }
    // Bump session version so all old cookies on every other device are immediately invalidated.
    let next_ver = match bump_session_version(env, now).await {
        Ok(v) => v,
        Err(e) => return e.into_response(),
    };
    let fresh = match create_session_token(&salt, LONG_SESSION_TTL, now / 1000, next_ver, false) {
        Ok(t) => t,
        Err(e) => return ApiError::Internal(e).into_response(),
    };
    let cookie = build_session_cookie(&fresh, LONG_SESSION_TTL, is_https(&req));
    write_audit(env, "pin_changed", None, Some(&ip_hash), Some(&ua), "{}", now).await;
    json_response(
        &serde_json::json!({ "ok": true, "sessionVersion": next_ver }),
        200,
        &[("Set-Cookie", &cookie)],
    )
}
