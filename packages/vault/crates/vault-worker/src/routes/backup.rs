use crate::db::accounts::list_accounts;
use crate::db::snapshots::{create_snapshot, delete_snapshot, list_snapshots};
use crate::env::now_ms;
use crate::error::{json_response, ApiError};
use crate::services::auth_service::require_primary_auth;
use crate::services::telegram::send_telegram_alert;
use worker::{Request, Response, Result as WorkerResult, RouteContext};

pub async fn list(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    if let Err(e) = require_primary_auth(&req, &ctx.env).await {
        return e.into_response();
    }
    match list_snapshots(&ctx.env).await {
        Ok(snaps) => json_response(&serde_json::json!({ "snapshots": snaps }), 200, &[]),
        Err(e) => e.into_response(),
    }
}

pub async fn create(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    if let Err(e) = require_primary_auth(&req, &ctx.env).await {
        return e.into_response();
    }
    let accounts = match list_accounts(&ctx.env, false, false).await {
        Ok(a) => a,
        Err(e) => return e.into_response(),
    };
    let snap = match create_snapshot(&ctx.env, "manual-snapshot", &accounts, now_ms()).await {
        Ok(s) => s,
        Err(e) => return e.into_response(),
    };
    send_telegram_alert(
        &ctx.env,
        "backup",
        &format!("📦 Snapshot mới ({}): {} tài khoản.", snap.storage, snap.account_count),
    )
    .await;
    json_response(&serde_json::json!({ "ok": true, "snapshot": snap }), 201, &[])
}

pub async fn remove(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    if let Err(e) = require_primary_auth(&req, &ctx.env).await {
        return e.into_response();
    }
    let Some(id) = ctx.param("id") else {
        return ApiError::BadRequest("Thiếu ID bản chụp".into()).into_response();
    };
    match delete_snapshot(&ctx.env, id).await {
        Ok(true) => json_response(&serde_json::json!({ "ok": true }), 200, &[]),
        Ok(false) => ApiError::NotFound("Không tìm thấy bản chụp".into()).into_response(),
        Err(e) => e.into_response(),
    }
}
