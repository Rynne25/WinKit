use crate::db::spaces::{create_space, delete_space, list_spaces};
use crate::env::now_ms;
use crate::error::{json_response, ApiError};
use crate::services::auth_service::{require_auth, require_primary_auth};
use vault_core::models::SpaceInput;
use worker::{Request, Response, Result as WorkerResult, RouteContext};

pub async fn list(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    if let Err(e) = require_auth(&req, &ctx.env).await {
        return e.into_response();
    }
    match list_spaces(&ctx.env).await {
        Ok(spaces) => json_response(&serde_json::json!({ "spaces": spaces }), 200, &[]),
        Err(e) => e.into_response(),
    }
}

pub async fn create(mut req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    if let Err(e) = require_primary_auth(&req, &ctx.env).await {
        return e.into_response();
    }
    let input: SpaceInput = match req.json().await {
        Ok(i) => i,
        Err(_) => return ApiError::BadRequest("JSON không hợp lệ".into()).into_response(),
    };
    match create_space(&ctx.env, &input, now_ms()).await {
        Ok(space) => json_response(&serde_json::json!({ "ok": true, "space": space }), 201, &[]),
        Err(e) => e.into_response(),
    }
}

pub async fn remove(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    if let Err(e) = require_primary_auth(&req, &ctx.env).await {
        return e.into_response();
    }
    let Some(id) = ctx.param("id").map(|s| s.to_string()) else {
        return ApiError::BadRequest("Thiếu ID".into()).into_response();
    };
    match delete_space(&ctx.env, &id).await {
        Ok(_) => json_response(&serde_json::json!({ "ok": true }), 200, &[]),
        Err(e) => e.into_response(),
    }
}
