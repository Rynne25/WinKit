use crate::db::accounts::list_accounts;
use crate::db::audit::list_audit;
use crate::env::now_ms;
use crate::error::json_response;
use crate::services::auth_service::require_primary_auth;
use vault_core::bulk::find_duplicate_groups;
use vault_core::security::analyze_vault_health;
use worker::{Request, Response, Result as WorkerResult, RouteContext};

pub async fn health_report(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    if let Err(e) = require_primary_auth(&req, &ctx.env).await {
        return e.into_response();
    }
    let accounts = match list_accounts(&ctx.env, false, false).await {
        Ok(a) => a,
        Err(e) => return e.into_response(),
    };
    let report = analyze_vault_health(&accounts, now_ms());
    json_response(&report, 200, &[])
}

pub async fn duplicates(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    if let Err(e) = require_primary_auth(&req, &ctx.env).await {
        return e.into_response();
    }
    let accounts = match list_accounts(&ctx.env, false, false).await {
        Ok(a) => a,
        Err(e) => return e.into_response(),
    };
    let groups = find_duplicate_groups(&accounts);
    json_response(&serde_json::json!({ "groups": groups }), 200, &[])
}

pub async fn audit_list(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    if let Err(e) = require_primary_auth(&req, &ctx.env).await {
        return e.into_response();
    }
    match list_audit(&ctx.env, 100).await {
        Ok(logs) => json_response(&serde_json::json!({ "logs": logs }), 200, &[]),
        Err(e) => e.into_response(),
    }
}
