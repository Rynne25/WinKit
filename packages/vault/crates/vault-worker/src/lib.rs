pub mod crypto;
mod db;
mod env;
mod error;
mod routes;
mod services;

use crate::db::accounts::{list_accounts, purge_expired_trash};
use crate::db::snapshots::create_snapshot;
use crate::env::now_ms;
use crate::error::json_response;
use crate::services::telegram::send_telegram_alert;
use worker::*;

#[event(fetch)]
pub async fn fetch(req: Request, env: Env, _ctx: Context) -> Result<Response> {
    let router = Router::new();
    let res = router
        .get_async("/api/health", |_, _| async {
            json_response(&serde_json::json!({ "ok": true, "engine": "rust-v2" }), 200, &[])
        })
        .get_async("/api/auth/status", routes::auth::status)
        .post_async("/api/auth/login", routes::auth::login)
        .post_async("/api/auth/logout", routes::auth::logout)
        .post_async("/api/auth/change-pin", routes::auth::change_pin)
        .get_async("/api/accounts", routes::accounts::list)
        .post_async("/api/accounts", routes::accounts::create)
        .put_async("/api/accounts/:id", routes::accounts::update)
        .delete_async("/api/accounts/:id", routes::accounts::remove)
        .post_async("/api/accounts/:id/restore", routes::accounts::restore)
        .post_async("/api/accounts/:id/check", routes::accounts::check)
        .get_async("/api/accounts/:id/versions", routes::accounts::versions)
        .get_async("/api/accounts/:id/qr", routes::accounts::qr)
        .post_async("/api/accounts/import", routes::bulk::import_bulk)
        .post_async("/api/accounts/bulk", routes::bulk::bulk_action)
        .post_async("/api/accounts/export", routes::bulk::export_data)
        .get_async("/api/spaces", routes::spaces::list)
        .post_async("/api/spaces", routes::spaces::create)
        .delete_async("/api/spaces/:id", routes::spaces::remove)
        .get_async("/api/health-report", routes::health_audit::health_report)
        .get_async("/api/duplicates", routes::health_audit::duplicates)
        .get_async("/api/audit", routes::health_audit::audit_list)
        .get_async("/api/snapshots", routes::backup::list)
        .post_async("/api/snapshots", routes::backup::create)
        .delete_async("/api/snapshots/:id", routes::backup::remove)
        .post_async("/api/shares", routes::share::create)
        .get_async("/api/shares/:token", routes::share::consume)
        .get_async("/api/settings", routes::settings::get_settings)
        .put_async("/api/settings/prefs", routes::settings::update_prefs)
        .put_async("/api/settings/duress", routes::settings::update_duress)
        .put_async("/api/settings/telegram", routes::settings::update_telegram)
        .post_async("/api/settings/telegram/test", routes::settings::test_telegram)
        .run(req, env)
        .await;
    res
}

#[event(scheduled)]
pub async fn scheduled(_event: ScheduledEvent, env: Env, _ctx: ScheduleContext) {
    let now = now_ms();
    let thirty_days_ms = 30i64 * 24 * 60 * 60 * 1000;
    let _ = purge_expired_trash(&env, now - thirty_days_ms).await;
    if let Ok(accounts) = list_accounts(&env, false, false).await {
        if let Ok(snap) = create_snapshot(&env, "daily-cron", &accounts, now).await {
            send_telegram_alert(
                &env,
                "backup",
                &format!("✅ Backup tự động ({}): {} tài khoản.", snap.storage, snap.account_count),
            )
            .await;
        }
    }
}
