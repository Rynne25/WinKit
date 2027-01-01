use crate::env::get_db;
use crate::error::ApiError;
use serde::Deserialize;
use vault_core::models::{Space, SpaceInput};
use wasm_bindgen::JsValue;
use worker::Env;

#[derive(Deserialize)]
struct SpaceRow {
    id: String,
    name: String,
    icon: String,
    color: String,
    sort_order: i32,
    created_at: i64,
}

pub async fn list_spaces(env: &Env) -> Result<Vec<Space>, ApiError> {
    let db = get_db(env)?;
    let rows: Vec<SpaceRow> = db
        .prepare("SELECT id, name, icon, color, sort_order, created_at FROM spaces ORDER BY sort_order ASC, created_at ASC")
        .all()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .results()
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(rows
        .into_iter()
        .map(|r| Space {
            id: r.id,
            name: r.name,
            icon: r.icon,
            color: r.color,
            sort_order: r.sort_order,
            created_at: r.created_at,
        })
        .collect())
}

pub async fn create_space(env: &Env, input: &SpaceInput, now: i64) -> Result<Space, ApiError> {
    let name: String = input.name.trim().chars().take(48).collect();
    if name.is_empty() {
        return Err(ApiError::BadRequest("Tên nhóm không được trống".into()));
    }
    let id = uuid::Uuid::new_v4().to_string();
    let db = get_db(env)?;
    db.prepare("INSERT INTO spaces (id, name, icon, color, sort_order, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
        .bind(&[
            JsValue::from_str(&id),
            JsValue::from_str(&name),
            JsValue::from_str(&input.icon),
            JsValue::from_str(&input.color),
            JsValue::from_f64(input.sort_order as f64),
            JsValue::from_f64(now as f64),
        ])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .run()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(Space {
        id,
        name,
        icon: input.icon.clone(),
        color: input.color.clone(),
        sort_order: input.sort_order,
        created_at: now,
    })
}

pub async fn delete_space(env: &Env, id: &str) -> Result<(), ApiError> {
    let db = get_db(env)?;
    db.prepare("UPDATE accounts SET space_id = NULL WHERE space_id = ?1")
        .bind(&[JsValue::from_str(id)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .run()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    db.prepare("DELETE FROM spaces WHERE id = ?1")
        .bind(&[JsValue::from_str(id)])
        .map_err(|e| ApiError::Internal(e.to_string()))?
        .run()
        .await
        .map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(())
}
