use crate::crypto::hash_with_salt;
use crate::db::accounts::{
    get_account_by_id, hard_delete_account, insert_account, list_accounts, mark_checked,
    set_deleted_at, update_account,
};
use crate::db::audit::write_audit;
use crate::db::versions::{list_versions, save_version};
use crate::env::{get_client_ip, get_env_secret, get_user_agent, now_ms};
use crate::error::{json_response, ApiError};
use crate::services::auth_service::{require_auth, require_primary_auth};
use vault_core::models::{
    sanitize_tags, AccountPayload, AccountStatus, AccountUpsertRequest, ServiceType,
};
use vault_core::qr::render_qr_svg;
use vault_core::totp::{build_otpauth_uri, clean_secret, sanitize_backup_codes};
use worker::{Request, Response, Result as WorkerResult, RouteContext};

pub async fn list(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    let session = match require_auth(&req, env).await {
        Ok(s) => s,
        Err(e) => return e.into_response(),
    };
    let trash = req
        .url()
        .ok()
        .and_then(|u| u.query_pairs().find(|(k, _)| k == "trash").map(|(_, v)| v == "1"))
        .unwrap_or(false);

    let all = match list_accounts(env, trash, session.decoy).await {
        Ok(a) => a,
        Err(e) => return e.into_response(),
    };
    let filtered: Vec<_> = if trash && !session.decoy {
        all.into_iter().filter(|a| a.deleted_at.is_some()).collect()
    } else {
        all
    };
    json_response(
        &serde_json::json!({ "accounts": filtered, "isDecoy": session.decoy, "serverTime": now_ms() }),
        200,
        &[],
    )
}

pub async fn create(mut req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let body: AccountUpsertRequest = match req.json().await {
        Ok(b) => b,
        Err(_) => return ApiError::BadRequest("JSON không hợp lệ".into()).into_response(),
    };
    let email = body.email.trim().to_string();
    if email.is_empty() || email.chars().count() > 256 {
        return ApiError::BadRequest("Email không được để trống".into()).into_response();
    }
    let now = now_ms();
    let id = uuid::Uuid::new_v4().to_string();
    let payload = AccountPayload {
        email: email.clone(),
        password: body.password.unwrap_or_default(),
        secret: body.secret.unwrap_or_default().trim().to_string(),
        note: body.note.unwrap_or_default().trim().chars().take(2000).collect(),
        backup_codes: sanitize_backup_codes(&body.backup_codes.unwrap_or_default()),
        recovery_email: body.recovery_email.unwrap_or_default(),
        recovery_phone: body.recovery_phone.unwrap_or_default(),
        birth_date: body.birth_date.unwrap_or_default(),
        created_hint: body.created_hint.unwrap_or_default(),
        source: body.source.unwrap_or_default(),
        proxy_hint: body.proxy_hint.unwrap_or_default(),
        app_passwords: body.app_passwords.unwrap_or_default(),
        custom_fields: body.custom_fields.unwrap_or_default(),
        otp: body.otp.unwrap_or_default().sanitized(),
    };
    let tags = sanitize_tags(&body.tags.unwrap_or_default());
    let status = body.status.unwrap_or(AccountStatus::Live);
    let svc = body.service_type.unwrap_or(ServiceType::Google);
    let pinned = body.pinned.unwrap_or(false);
    let is_decoy = body.is_decoy.unwrap_or(false);

    if let Err(e) = insert_account(
        env,
        &id,
        &payload,
        pinned,
        &status,
        &tags,
        body.space_id.as_deref(),
        &svc,
        is_decoy,
        now,
    )
    .await
    {
        return e.into_response();
    }
    let salt = get_env_secret(env, "SESSION_SECRET").unwrap_or_default();
    let ip_hash = hash_with_salt(&get_client_ip(&req), &salt);
    write_audit(env, "account_create", Some(&id), Some(&ip_hash), Some(&get_user_agent(&req)), "{}", now).await;
    json_response(&serde_json::json!({ "ok": true, "id": id }), 201, &[])
}

pub async fn update(mut req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let Some(id) = ctx.param("id").map(|s| s.to_string()) else {
        return ApiError::BadRequest("Thiếu ID".into()).into_response();
    };
    let Some((existing, prev_enc)) = get_account_by_id(env, &id).await.ok().flatten() else {
        return ApiError::NotFound("Không tìm thấy tài khoản".into()).into_response();
    };
    let body: AccountUpsertRequest = match req.json().await {
        Ok(b) => b,
        Err(_) => return ApiError::BadRequest("JSON không hợp lệ".into()).into_response(),
    };
    let now = now_ms();
    let _ = save_version(env, &id, &prev_enc, &existing.status, &existing.tags, "update", now).await;

    let payload = AccountPayload {
        email: if body.email.trim().is_empty() { existing.email } else { body.email.trim().to_string() },
        password: body.password.unwrap_or(existing.password),
        secret: body.secret.unwrap_or(existing.secret),
        note: body.note.unwrap_or(existing.note),
        backup_codes: sanitize_backup_codes(&body.backup_codes.unwrap_or(existing.backup_codes)),
        recovery_email: body.recovery_email.unwrap_or(existing.recovery_email),
        recovery_phone: body.recovery_phone.unwrap_or(existing.recovery_phone),
        birth_date: body.birth_date.unwrap_or(existing.birth_date),
        created_hint: body.created_hint.unwrap_or(existing.created_hint),
        source: body.source.unwrap_or(existing.source),
        proxy_hint: body.proxy_hint.unwrap_or(existing.proxy_hint),
        app_passwords: body.app_passwords.unwrap_or(existing.app_passwords),
        custom_fields: body.custom_fields.unwrap_or(existing.custom_fields),
        otp: body.otp.unwrap_or(existing.otp).sanitized(),
    };
    let pinned = body.pinned.unwrap_or(existing.pinned);
    let status = body.status.unwrap_or(existing.status);
    let tags = sanitize_tags(&body.tags.unwrap_or(existing.tags));
    let space_id = match body.space_id.as_deref() {
        Some("") => None,
        Some(s) => Some(s.to_string()),
        None => existing.space_id,
    };
    let svc = body.service_type.unwrap_or(existing.service_type);
    let is_decoy = body.is_decoy.unwrap_or(existing.is_decoy);

    if let Err(e) = update_account(
        env, &id, &payload, pinned, &status, &tags, space_id.as_deref(), &svc, is_decoy, now,
    )
    .await
    {
        return e.into_response();
    }
    json_response(&serde_json::json!({ "ok": true, "id": id }), 200, &[])
}

pub async fn remove(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let Some(id) = ctx.param("id").map(|s| s.to_string()) else {
        return ApiError::BadRequest("Thiếu ID".into()).into_response();
    };
    let hard = req
        .url()
        .ok()
        .and_then(|u| u.query_pairs().find(|(k, _)| k == "hard").map(|(_, v)| v == "1"))
        .unwrap_or(false);
    let now = now_ms();
    let res = if hard {
        hard_delete_account(env, &id).await
    } else {
        set_deleted_at(env, &id, Some(now), now).await
    };
    if let Err(e) = res {
        return e.into_response();
    }
    write_audit(env, if hard { "account_hard_delete" } else { "account_trash" }, Some(&id), None, None, "{}", now).await;
    json_response(&serde_json::json!({ "ok": true, "id": id }), 200, &[])
}

pub async fn restore(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let Some(id) = ctx.param("id").map(|s| s.to_string()) else {
        return ApiError::BadRequest("Thiếu ID".into()).into_response();
    };
    let now = now_ms();
    if let Err(e) = set_deleted_at(env, &id, None, now).await {
        return e.into_response();
    }
    json_response(&serde_json::json!({ "ok": true }), 200, &[])
}

pub async fn check(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let Some(id) = ctx.param("id").map(|s| s.to_string()) else {
        return ApiError::BadRequest("Thiếu ID".into()).into_response();
    };
    let now = now_ms();
    if let Err(e) = mark_checked(env, &id, now).await {
        return e.into_response();
    }
    json_response(&serde_json::json!({ "ok": true, "lastCheckedAt": now }), 200, &[])
}

pub async fn versions(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let Some(id) = ctx.param("id").map(|s| s.to_string()) else {
        return ApiError::BadRequest("Thiếu ID".into()).into_response();
    };
    match list_versions(env, &id).await {
        Ok(list) => json_response(&serde_json::json!({ "versions": list }), 200, &[]),
        Err(e) => e.into_response(),
    }
}

pub async fn qr(req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_auth(&req, env).await {
        return e.into_response();
    }
    let Some(id) = ctx.param("id").map(|s| s.to_string()) else {
        return ApiError::BadRequest("Thiếu ID".into()).into_response();
    };
    let Some((acc, _)) = get_account_by_id(env, &id).await.ok().flatten() else {
        return ApiError::NotFound("Không tìm thấy tài khoản".into()).into_response();
    };
    let uri = match build_otpauth_uri(&acc.email, &acc.secret, &acc.service_type, &acc.otp) {
        Ok(u) => u,
        Err(e) => return ApiError::BadRequest(e).into_response(),
    };
    let svg = match render_qr_svg(&uri, 3) {
        Ok(s) => s,
        Err(e) => return ApiError::Internal(e).into_response(),
    };
    json_response(
        &serde_json::json!({
            "svg": svg,
            "uri": uri,
            "cleanSecret": clean_secret(&acc.secret).cleaned
        }),
        200,
        &[],
    )
}
