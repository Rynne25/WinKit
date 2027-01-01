use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditLogEntry {
    pub id: String,
    pub event_type: String,
    pub target_id: Option<String>,
    pub ip_hash: Option<String>,
    pub user_agent: Option<String>,
    pub meta_json: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotSummary {
    pub id: String,
    pub label: String,
    pub storage: String,
    pub account_count: i64,
    pub size_bytes: i64,
    pub created_at: i64,
}
