use crate::db::audit::write_audit;
use crate::db::settings::{
    get_duress_pin, get_security_prefs, get_telegram_config, set_duress_pin, set_security_prefs,
    set_telegram_config,
};
use crate::env::{get_r2_optional, now_ms};
use crate::error::{json_response, ApiError};
use crate::services::auth_service::require_primary_auth;
use serde::Deserialize;
use vault_core::models::{SecurityPrefs, SettingsOverview, TelegramConfig};
use worker::{Request, Response, Result as WorkerResult, RouteContext};

fn mask_chat_id(id: &str) -> String {
    let chars: Vec<char> = id.chars().collect();
    if chars.len() <= 4 {
        return if chars.is_empty() { String::new() } else { "••••".into() };
    }
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("••••{tail}")
}

pub async fn get_settings(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let prefs = get_security_prefs(env).await;
    let duress_configured = get_duress_pin(env).await.is_some();
    let tg = get_telegram_config(env).await;
    let overview = SettingsOverview {
        prefs,
        duress_configured,
        telegram_enabled: tg.enabled,
        telegram_token_configured: !tg.bot_token.trim().is_empty(),
        telegram_chat_id_masked: mask_chat_id(&tg.chat_id),
        telegram_notify_login_ok: tg.notify_login_ok,
        telegram_notify_login_fail: tg.notify_login_fail,
        telegram_notify_backup: tg.notify_backup,
        r2_configured: get_r2_optional(env).is_some(),
    };
    json_response(&overview, 200, &[])
}

pub async fn update_prefs(mut req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let mut prefs: SecurityPrefs = match req.json().await {
        Ok(p) => p,
        Err(_) => return ApiError::BadRequest("JSON không hợp lệ".into()).into_response(),
    };
    prefs.auto_lock_minutes = prefs.auto_lock_minutes.clamp(1, 120);
    prefs.clipboard_clear_seconds = prefs.clipboard_clear_seconds.clamp(10, 300);
    if let Err(e) = set_security_prefs(env, &prefs, now_ms()).await {
        return e.into_response();
    }
    json_response(&serde_json::json!({ "ok": true, "prefs": prefs }), 200, &[])
}

#[derive(Deserialize)]
struct DuressBody {
    pin: String,
}

pub async fn update_duress(mut req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let body: DuressBody = match req.json().await {
        Ok(b) => b,
        Err(_) => return ApiError::BadRequest("JSON không hợp lệ".into()).into_response(),
    };
    let pin = body.pin.trim();
    if !pin.is_empty() && pin.chars().count() < 4 {
        return ApiError::BadRequest("Duress PIN tối thiểu 4 ký tự".into()).into_response();
    }
    let now = now_ms();
    if let Err(e) = set_duress_pin(env, pin, now).await {
        return e.into_response();
    }
    write_audit(env, "duress_pin_updated", None, None, None, "{}", now).await;
    json_response(&serde_json::json!({ "ok": true, "configured": !pin.is_empty() }), 200, &[])
}

pub async fn update_telegram(mut req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let mut cfg: TelegramConfig = match req.json().await {
        Ok(c) => c,
        Err(_) => return ApiError::BadRequest("JSON không hợp lệ".into()).into_response(),
    };
    let existing = get_telegram_config(env).await;
    if cfg.bot_token.trim().is_empty() {
        cfg.bot_token = existing.bot_token;
    }
    if cfg.chat_id.trim().is_empty() {
        cfg.chat_id = existing.chat_id;
    }
    let now = now_ms();
    if let Err(e) = set_telegram_config(env, &cfg, now).await {
        return e.into_response();
    }
    write_audit(env, "telegram_config_updated", None, None, None, "{}", now).await;
    json_response(
        &serde_json::json!({
            "ok": true,
            "enabled": cfg.enabled,
            "tokenConfigured": !cfg.bot_token.trim().is_empty(),
            "chatIdMasked": mask_chat_id(&cfg.chat_id),
        }),
        200,
        &[],
    )
}

pub async fn test_telegram(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let msg = "🔔 Tin nhắn kiểm tra từ Kho 2FA Gmail. Kết nối Telegram Bot hoạt động bình thường.";
    match crate::services::telegram::send_telegram_test_message(env, msg).await {
        Ok(()) => json_response(&serde_json::json!({ "ok": true }), 200, &[]),
        Err(err) => ApiError::BadRequest(err).into_response(),
    }
}
