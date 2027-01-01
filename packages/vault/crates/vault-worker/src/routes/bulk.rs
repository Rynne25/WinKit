use crate::db::accounts::{
    get_account_by_id, hard_delete_account, insert_account, list_accounts, mark_checked,
    set_deleted_at, update_account,
};
use crate::db::audit::write_audit;
use crate::db::snapshots::create_snapshot;
use crate::env::now_ms;
use crate::error::{json_response, ApiError};
use crate::services::auth_service::require_primary_auth;
use serde::Deserialize;
use vault_core::bulk::{parse_bulk_lines, render_csv_export, render_export_template};
use vault_core::migration::{decode_google_auth_migration, encode_google_auth_migration, MigratedOtpEntry};
use vault_core::models::{
    sanitize_tags, AccountPayload, AccountStatus, BulkActionKind, BulkActionRequest, ServiceType,
};
use vault_core::security::encrypt_vault_archive;
use worker::{Request, Response, Result as WorkerResult, RouteContext};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportBody {
    text: String,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    space_id: Option<String>,
    #[serde(default)]
    replace_all: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportBody {
    #[serde(default = "default_fmt")]
    format: String,
    #[serde(default)]
    template: String,
    #[serde(default)]
    passphrase: String,
    #[serde(default)]
    ids: Vec<String>,
}

fn default_fmt() -> String {
    "txt".into()
}

pub async fn import_bulk(mut req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let body: ImportBody = match req.json().await {
        Ok(b) => b,
        Err(_) => return ApiError::BadRequest("JSON không hợp lệ".into()).into_response(),
    };
    let now = now_ms();
    let trimmed = body.text.trim();
    if trimmed.is_empty() {
        return ApiError::BadRequest("Danh sách import trống".into()).into_response();
    }

    if body.replace_all {
        if let Ok(existing) = list_accounts(env, false, false).await {
            let _ = create_snapshot(env, "auto-before-import-replace", &existing, now).await;
            for acc in existing {
                let _ = set_deleted_at(env, &acc.id, Some(now), now).await;
            }
        }
    }

    let base_tags = sanitize_tags(&body.tags);
    let mut imported = 0usize;

    if trimmed.starts_with("otpauth-migration://") {
        let entries = match decode_google_auth_migration(trimmed) {
            Ok(e) => e,
            Err(e) => return ApiError::BadRequest(e).into_response(),
        };
        for entry in entries {
            let payload = AccountPayload {
                email: entry.name,
                secret: entry.secret,
                otp: entry.otp,
                ..Default::default()
            };
            let id = uuid::Uuid::new_v4().to_string();
            if insert_account(
                env, &id, &payload, false, &AccountStatus::Live, &base_tags,
                body.space_id.as_deref(), &ServiceType::Google, false, now,
            ).await.is_ok() {
                imported += 1;
            }
        }
    } else {
        for line in parse_bulk_lines(trimmed) {
            let payload = AccountPayload {
                email: line.email,
                password: line.password,
                secret: line.secret,
                note: line.note,
                recovery_email: line.recovery_email,
                otp: line.otp,
                ..Default::default()
            };
            let id = uuid::Uuid::new_v4().to_string();
            if insert_account(
                env, &id, &payload, false, &AccountStatus::Live, &base_tags,
                body.space_id.as_deref(), &line.service_type, false, now,
            ).await.is_ok() {
                imported += 1;
            }
        }
    }

    write_audit(env, "bulk_import", None, None, None, &format!("{{\"imported\":{imported}}}"), now).await;
    json_response(&serde_json::json!({ "ok": true, "imported": imported }), 200, &[])
}

pub async fn bulk_action(mut req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let body: BulkActionRequest = match req.json().await {
        Ok(b) => b,
        Err(_) => return ApiError::BadRequest("JSON không hợp lệ".into()).into_response(),
    };
    let now = now_ms();
    if matches!(body.action, BulkActionKind::SoftDelete | BulkActionKind::HardDelete) && body.ids.len() >= 3 {
        if let Ok(existing) = list_accounts(env, false, false).await {
            let _ = create_snapshot(env, "auto-before-bulk-delete", &existing, now).await;
        }
    }

    let mut affected = 0usize;
    for id in &body.ids {
        match &body.action {
            BulkActionKind::SoftDelete => {
                if set_deleted_at(env, id, Some(now), now).await.is_ok() { affected += 1; }
            }
            BulkActionKind::Restore => {
                if set_deleted_at(env, id, None, now).await.is_ok() { affected += 1; }
            }
            BulkActionKind::HardDelete => {
                if hard_delete_account(env, id).await.is_ok() { affected += 1; }
            }
            BulkActionKind::MarkChecked => {
                if mark_checked(env, id, now).await.is_ok() { affected += 1; }
            }
            _ => {
                let Some((acc, _)) = get_account_by_id(env, id).await.ok().flatten() else { continue };
                let mut status = acc.status.clone();
                let mut tags = acc.tags.clone();
                let mut space_id = acc.space_id.clone();
                let mut pinned = acc.pinned;
                match &body.action {
                    BulkActionKind::SetStatus { status: s } => status = AccountStatus::from_lossy(s),
                    BulkActionKind::AddTag { tag } => { tags.push(tag.clone()); tags = sanitize_tags(&tags); }
                    BulkActionKind::RemoveTag { tag } => tags.retain(|t| !t.eq_ignore_ascii_case(tag)),
                    BulkActionKind::MoveSpace { space_id: sid } => space_id = sid.clone(),
                    BulkActionKind::Pin { pinned: p } => pinned = *p,
                    _ => {}
                }
                let payload = AccountPayload {
                    email: acc.email, password: acc.password, secret: acc.secret, note: acc.note,
                    backup_codes: acc.backup_codes, recovery_email: acc.recovery_email,
                    recovery_phone: acc.recovery_phone, birth_date: acc.birth_date,
                    created_hint: acc.created_hint, source: acc.source, proxy_hint: acc.proxy_hint,
                    app_passwords: acc.app_passwords, custom_fields: acc.custom_fields, otp: acc.otp,
                };
                if update_account(env, id, &payload, pinned, &status, &tags, space_id.as_deref(), &acc.service_type, acc.is_decoy, now).await.is_ok() {
                    affected += 1;
                }
            }
        }
    }
    json_response(&serde_json::json!({ "ok": true, "affected": affected }), 200, &[])
}

pub async fn export_data(mut req: Request, ctx: RouteContext<()>) -> WorkerResult<Response> {
    let env = &ctx.env;
    if let Err(e) = require_primary_auth(&req, env).await {
        return e.into_response();
    }
    let body: ExportBody = match req.json().await {
        Ok(b) => b,
        Err(_) => return ApiError::BadRequest("JSON không hợp lệ".into()).into_response(),
    };
    let mut accounts = match list_accounts(env, false, false).await {
        Ok(a) => a,
        Err(e) => return e.into_response(),
    };
    if !body.ids.is_empty() {
        accounts.retain(|a| body.ids.contains(&a.id));
    }
    let content = match body.format.as_str() {
        "csv" => render_csv_export(&accounts),
        "json" => serde_json::to_string_pretty(&accounts).unwrap_or_else(|_| "[]".into()),
        "migration" => {
            let entries: Vec<MigratedOtpEntry> = accounts
                .iter()
                .filter(|a| !a.clean_secret.is_empty())
                .map(|a| MigratedOtpEntry {
                    name: a.email.clone(),
                    issuer: a.service_type.issuer_label().into(),
                    secret: a.clean_secret.clone(),
                    otp: a.otp.clone(),
                })
                .collect();
            match encode_google_auth_migration(&entries) {
                Ok(u) => u,
                Err(e) => return ApiError::BadRequest(e).into_response(),
            }
        }
        "encrypted" => {
            let json = serde_json::to_string(&accounts).unwrap_or_else(|_| "[]".into());
            let mut salt = [0u8; 16];
            let mut iv = [0u8; 12];
            let _ = getrandom::getrandom(&mut salt);
            let _ = getrandom::getrandom(&mut iv);
            match encrypt_vault_archive(&json, &body.passphrase, &salt, &iv) {
                Ok(arch) => serde_json::to_string_pretty(&arch).unwrap_or_default(),
                Err(e) => return ApiError::BadRequest(e).into_response(),
            }
        }
        _ => render_export_template(&accounts, &body.template),
    };
    write_audit(env, "export", None, None, None, &format!("{{\"format\":\"{}\",\"count\":{}}}", body.format, accounts.len()), now_ms()).await;
    json_response(&serde_json::json!({ "ok": true, "format": body.format, "content": content }), 200, &[])
}
