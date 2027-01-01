use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub app_name: String,
    pub version: String,
    pub catalog_base_url: String,
    pub catalog_timeout_seconds: u64,
    #[serde(default)]
    pub vault_api_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub config_source: Option<String>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            app_name: "WinKit".to_string(),
            version: "0.1.0".to_string(),
            catalog_base_url:
                "https://raw.githubusercontent.com/your-org/winkit-catalog/main/catalog"
                    .to_string(),
            catalog_timeout_seconds: 10,
            vault_api_url: String::new(),
            config_source: Some("default".to_string()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreflightReport {
    pub os_supported: bool,
    pub os_name: String,
    pub os_version: String,
    pub os_build: u32,
    pub is_admin: bool,
    pub winget_installed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub winget_version: Option<String>,
    pub catalog_reachable: bool,
    pub catalog_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub catalog_error: Option<String>,
    pub ready: bool,
}
