use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareCreateRequest {
    pub account_id: String,
    #[serde(default = "default_ttl_minutes")]
    pub ttl_minutes: u32,
    #[serde(default = "default_max_views")]
    pub max_views: u32,
    #[serde(default)]
    pub include_password: bool,
    #[serde(default)]
    pub include_secret: bool,
    #[serde(default)]
    pub include_backup_codes: bool,
}

fn default_ttl_minutes() -> u32 {
    15
}

fn default_max_views() -> u32 {
    1
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareCreateResponse {
    pub id: String,
    pub token: String,
    pub expires_at: i64,
    pub max_views: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharePayload {
    pub email: String,
    pub service_type: String,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub secret: Option<String>,
    #[serde(default)]
    pub backup_codes: Vec<String>,
    #[serde(default)]
    pub note: String,
}
