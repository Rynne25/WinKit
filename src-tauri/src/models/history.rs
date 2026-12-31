use serde::{Deserialize, Serialize};

use crate::models::catalog::TweakKind;
use crate::models::job::{JobKind, JobStatus};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: String,
    pub timestamp: String,
    pub kind: JobKind,
    pub item_id: String,
    pub item_name: String,
    pub status: JobStatus,
    pub message: String,
    pub can_revert: bool,
    pub reverted: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub technical_detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TweakSnapshot {
    pub tweak_id: String,
    pub item_name: String,
    pub kind: TweakKind,
    pub target: String,
    pub existed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub previous_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub previous_value: Option<String>,
    pub captured_at: String,
}
