use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub name: String,
    pub vendor: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub driver_version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareInfo {
    pub cpu_name: String,
    pub ram_total_gb: f64,
    pub os_name: String,
    pub os_build: u32,
    pub motherboard: String,
    pub disk_summary: String,
    pub disk_free_gb: f64,
    pub disk_total_gb: f64,
    pub gpus: Vec<GpuInfo>,
    pub matched_driver_vendors: Vec<String>,
}
