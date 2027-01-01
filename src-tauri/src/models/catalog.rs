use std::collections::HashMap;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogManifest {
    pub version: String,
    pub updated_at: String,
    pub files: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppItem {
    pub id: String,
    pub name: String,
    pub summary: String,
    pub category: String,
    pub winget_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub download_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub silent_args: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub office_profile: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TweakRisk {
    Safe,
    Advanced,
    Caution,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TweakKind {
    Registry,
    Appx,
    PowerPlan,
    Service,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TweakItem {
    pub id: String,
    pub name: String,
    pub summary: String,
    pub category: String,
    pub risk: TweakRisk,
    pub kind: TweakKind,
    pub target: String,
    pub apply_value: String,
    pub default_value: String,
    pub reboot_required: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeItem {
    pub id: String,
    pub name: String,
    pub summary: String,
    pub category: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub winget_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub download_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub silent_args: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vendor: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub official_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ToolAction {
    CleanTemp,
    SystemInfo,
    RepairWindowsUpdate,
    ResetNetwork,
    BackupDrivers,
    RestoreDrivers,
    ActivateWindows,
    ActivateOffice,
    CheckActivationStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolItem {
    pub id: String,
    pub name: String,
    pub summary: String,
    pub category: String,
    pub action: ToolAction,
    pub risk: TweakRisk,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresetItem {
    pub id: String,
    pub name: String,
    pub summary: String,
    pub app_ids: Vec<String>,
    pub tweak_ids: Vec<String>,
    pub runtime_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogBundle {
    pub manifest: CatalogManifest,
    pub apps: Vec<AppItem>,
    pub tweaks: Vec<TweakItem>,
    pub runtimes: Vec<RuntimeItem>,
    pub tools: Vec<ToolItem>,
    pub presets: Vec<PresetItem>,
    pub fetched_at: String,
}
