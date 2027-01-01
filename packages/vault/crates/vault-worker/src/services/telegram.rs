use crate::db::settings::get_telegram_config;
use worker::{Env, Fetch, Headers, Method, Request, RequestInit};

/// Sends non-sensitive operational alerts to the owner's configured Telegram bot.
/// Never transmits passwords, TOTP secrets, or backup codes.
pub async fn send_telegram_alert(env: &Env, event_kind: &str, message: &str) {
    let cfg = get_telegram_config(env).await;
    if !cfg.enabled || cfg.bot_token.trim().is_empty() || cfg.chat_id.trim().is_empty() {
        return;
    }
    let allowed = match event_kind {
        "login_ok" => cfg.notify_login_ok,
        "login_fail" => cfg.notify_login_fail,
        "backup" => cfg.notify_backup,
        _ => true,
    };
    if !allowed {
        return;
    }

    let url = format!("https://api.telegram.org/bot{}/sendMessage", cfg.bot_token.trim());
    let payload = serde_json::json!({
        "chat_id": cfg.chat_id.trim(),
        "text": message,
        "disable_web_page_preview": true,
    });
    let headers = Headers::new();
    let _ = headers.set("Content-Type", "application/json");
    let mut init = RequestInit::new();
    init.with_method(Method::Post)
        .with_headers(headers)
        .with_body(Some(payload.to_string().into()));
    if let Ok(req) = Request::new_with_init(&url, &init) {
        let _ = Fetch::Request(req).send().await;
    }
}

pub async fn send_telegram_test_message(env: &Env, text: &str) -> Result<(), String> {
    let cfg = get_telegram_config(env).await;
    let token = cfg.bot_token.trim();
    let chat_id = cfg.chat_id.trim();
    if token.is_empty() || chat_id.is_empty() {
        return Err("Chưa cấu hình đầy đủ Bot Token hoặc Chat ID Telegram.".into());
    }
    let url = format!("https://api.telegram.org/bot{token}/sendMessage");
    let payload = serde_json::json!({
        "chat_id": chat_id,
        "text": text,
        "disable_web_page_preview": true,
    });
    let headers = Headers::new();
    let _ = headers.set("Content-Type", "application/json");
    let mut init = RequestInit::new();
    init.with_method(Method::Post)
        .with_headers(headers)
        .with_body(Some(payload.to_string().into()));
    let req = Request::new_with_init(&url, &init).map_err(|e| format!("Lỗi tạo yêu cầu Telegram: {e}"))?;
    let mut resp = Fetch::Request(req)
        .send()
        .await
        .map_err(|e| format!("Không thể kết nối Telegram API: {e}"))?;
    let status = resp.status_code();
    if (200..300).contains(&status) {
        Ok(())
    } else {
        let body = resp.text().await.unwrap_or_default();
        Err(format!("Telegram trả lỗi HTTP {status}: {body}"))
    }
}
