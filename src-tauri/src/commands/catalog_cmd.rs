use crate::models::catalog::CatalogBundle;
use crate::services::{catalog_service, config_service};

#[tauri::command]
pub async fn fetch_catalog() -> Result<CatalogBundle, String> {
    let config = config_service::load_config()?;
    catalog_service::fetch_catalog_bundle(&config).await
}
