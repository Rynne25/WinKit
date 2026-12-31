use std::collections::HashSet;
use std::time::Duration;

use chrono::Utc;
use reqwest::Client;
use serde::de::DeserializeOwned;

use crate::models::catalog::{
    AppItem, CatalogBundle, CatalogManifest, PresetItem, RuntimeItem, ToolItem, TweakItem,
};
use crate::models::config::AppConfig;

const DEFAULT_MANIFEST_FILE: &str = "manifest.json";

pub fn build_http_client(timeout_seconds: u64) -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(timeout_seconds.clamp(3, 60)))
        .connect_timeout(Duration::from_secs(timeout_seconds.clamp(3, 15)))
        .user_agent(format!("WinKit/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Không thể khởi tạo kết nối mạng: {}", e))
}

fn is_placeholder_url(url: &str) -> bool {
    url.contains("your-org/winkit-catalog")
}

fn join_catalog_url(base_url: &str, relative: &str) -> Result<String, String> {
    let trimmed = relative.trim().trim_start_matches('/');
    if trimmed.is_empty() || trimmed.contains("..") || trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return Err(format!("Đường dẫn tệp danh mục không hợp lệ: {}", relative));
    }
    Ok(format!("{}/{}", base_url.trim_end_matches('/'), trimmed))
}

fn map_reqwest_error(err: reqwest::Error, config: &AppConfig) -> String {
    if is_placeholder_url(&config.catalog_base_url) {
        return "Chưa cấu hình URL danh mục GitHub trong config.json (đang dùng đường dẫn mẫu your-org/winkit-catalog).".to_string();
    }
    if err.is_timeout() {
        return "Kết nối đến máy chủ danh mục quá thời gian chờ. Vui lòng kiểm tra mạng và thử lại.".to_string();
    }
    if err.is_connect() {
        return "Không thể kết nối Internet hoặc máy chủ danh mục GitHub. Vui lòng kiểm tra đường truyền mạng.".to_string();
    }
    if let Some(status) = err.status() {
        if status == reqwest::StatusCode::NOT_FOUND {
            return "Không tìm thấy tệp danh mục trên GitHub (lỗi 404). Hãy kiểm tra lại catalogBaseUrl trong config.json.".to_string();
        }
        return format!("Máy chủ danh mục trả về mã lỗi HTTP {}.", status.as_u16());
    }
    "Không thể tải dữ liệu danh mục từ mạng. Vui lòng thử lại sau.".to_string()
}

async fn fetch_json<T: DeserializeOwned>(
    client: &Client,
    url: &str,
    label: &str,
    config: &AppConfig,
) -> Result<T, String> {
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| map_reqwest_error(e, config))?;

    if !response.status().is_success() {
        let code = response.status().as_u16();
        if code == 404 && is_placeholder_url(&config.catalog_base_url) {
            return Err("Chưa cấu hình URL danh mục GitHub trong config.json (đang dùng đường dẫn mẫu your-org/winkit-catalog).".to_string());
        }
        return Err(format!(
            "Không thể tải {} (mã lỗi HTTP {}).",
            label, code
        ));
    }

    let body = response
        .text()
        .await
        .map_err(|_| format!("Không thể đọc dữ liệu {} từ máy chủ.", label))?;

    serde_json::from_str::<T>(&body)
        .map_err(|e| format!("Dữ liệu {} sai cấu trúc JSON: {}", label, e))
}

fn validate_unique_ids<'a>(ids: impl Iterator<Item = &'a str>, label: &str) -> Result<(), String> {
    let mut seen = HashSet::new();
    for id in ids {
        let trimmed = id.trim();
        if trimmed.is_empty() {
            return Err(format!("Phát hiện mục {} thiếu mã định danh (id).", label));
        }
        if !seen.insert(trimmed) {
            return Err(format!(
                "Phát hiện mã định danh bị trùng trong danh mục {}: {}",
                label, trimmed
            ));
        }
    }
    Ok(())
}

fn validate_bundle(bundle: &CatalogBundle) -> Result<(), String> {
    if bundle.manifest.version.trim().is_empty() {
        return Err("Tệp manifest.json thiếu phiên bản danh mục.".to_string());
    }

    validate_unique_ids(bundle.apps.iter().map(|a| a.id.as_str()), "phần mềm")?;
    validate_unique_ids(bundle.tweaks.iter().map(|t| t.id.as_str()), "tối ưu")?;
    validate_unique_ids(bundle.runtimes.iter().map(|r| r.id.as_str()), "runtime")?;
    validate_unique_ids(bundle.tools.iter().map(|t| t.id.as_str()), "công cụ")?;
    validate_unique_ids(bundle.presets.iter().map(|p| p.id.as_str()), "preset")?;

    for app in &bundle.apps {
        if app.name.trim().is_empty() || app.winget_id.trim().is_empty() {
            return Err(format!("Mục phần mềm '{}' thiếu tên hoặc wingetId.", app.id));
        }
    }

    for tweak in &bundle.tweaks {
        if tweak.name.trim().is_empty() || tweak.target.trim().is_empty() {
            return Err(format!("Mục tối ưu '{}' thiếu tên hoặc target.", tweak.id));
        }
    }

    Ok(())
}

pub async fn probe_catalog_reachability(config: &AppConfig) -> (bool, Option<String>) {
    if is_placeholder_url(&config.catalog_base_url) {
        return (
            false,
            Some("Chưa cấu hình URL danh mục GitHub trong config.json (đang dùng đường dẫn mẫu your-org/winkit-catalog).".to_string()),
        );
    }

    let manifest_url = match join_catalog_url(&config.catalog_base_url, DEFAULT_MANIFEST_FILE) {
        Ok(url) => url,
        Err(err) => return (false, Some(err)),
    };

    let client = match build_http_client(config.catalog_timeout_seconds.min(8)) {
        Ok(c) => c,
        Err(err) => return (false, Some(err)),
    };

    match client.get(&manifest_url).send().await {
        Ok(resp) if resp.status().is_success() => (true, None),
        Ok(resp) => (
            false,
            Some(format!(
                "Không thể truy cập danh mục trực tuyến (HTTP {}).",
                resp.status().as_u16()
            )),
        ),
        Err(err) => (false, Some(map_reqwest_error(err, config))),
    }
}

pub async fn fetch_catalog_bundle(config: &AppConfig) -> Result<CatalogBundle, String> {
    if is_placeholder_url(&config.catalog_base_url) {
        return Err("Chưa cấu hình URL danh mục GitHub trong config.json. Hãy đẩy thư mục catalog/ lên GitHub và cập nhật catalogBaseUrl.".to_string());
    }

    let client = build_http_client(config.catalog_timeout_seconds)?;
    let manifest_url = join_catalog_url(&config.catalog_base_url, DEFAULT_MANIFEST_FILE)?;

    let manifest: CatalogManifest =
        fetch_json(&client, &manifest_url, "manifest.json", config).await?;

    let apps_file = manifest
        .files
        .get("apps")
        .map(String::as_str)
        .unwrap_or("apps.json");
    let tweaks_file = manifest
        .files
        .get("tweaks")
        .map(String::as_str)
        .unwrap_or("tweaks.json");
    let runtimes_file = manifest
        .files
        .get("runtimes")
        .map(String::as_str)
        .unwrap_or("runtimes.json");
    let tools_file = manifest
        .files
        .get("tools")
        .map(String::as_str)
        .unwrap_or("tools.json");
    let presets_file = manifest
        .files
        .get("presets")
        .map(String::as_str)
        .unwrap_or("presets.json");

    let apps_url = join_catalog_url(&config.catalog_base_url, apps_file)?;
    let tweaks_url = join_catalog_url(&config.catalog_base_url, tweaks_file)?;
    let runtimes_url = join_catalog_url(&config.catalog_base_url, runtimes_file)?;
    let tools_url = join_catalog_url(&config.catalog_base_url, tools_file)?;
    let presets_url = join_catalog_url(&config.catalog_base_url, presets_file)?;

    let (apps, tweaks, runtimes, tools, presets): (
        Vec<AppItem>,
        Vec<TweakItem>,
        Vec<RuntimeItem>,
        Vec<ToolItem>,
        Vec<PresetItem>,
    ) = tokio::try_join!(
        fetch_json(&client, &apps_url, "apps.json", config),
        fetch_json(&client, &tweaks_url, "tweaks.json", config),
        fetch_json(&client, &runtimes_url, "runtimes.json", config),
        fetch_json(&client, &tools_url, "tools.json", config),
        fetch_json(&client, &presets_url, "presets.json", config),
    )?;

    let bundle = CatalogBundle {
        manifest,
        apps,
        tweaks,
        runtimes,
        tools,
        presets,
        fetched_at: Utc::now().to_rfc3339(),
    };

    validate_bundle(&bundle)?;
    Ok(bundle)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_path_traversal_in_manifest_filename() {
        assert!(join_catalog_url("https://example.com/catalog", "../secret.json").is_err());
        assert!(join_catalog_url("https://example.com/catalog", "https://evil.com/x.json").is_err());
        assert_eq!(
            join_catalog_url("https://example.com/catalog/", "/apps.json").unwrap(),
            "https://example.com/catalog/apps.json"
        );
    }
}
