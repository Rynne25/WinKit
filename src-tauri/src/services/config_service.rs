use std::fs;
use std::path::{Path, PathBuf};

use crate::models::config::AppConfig;

const MIN_TIMEOUT_SECONDS: u64 = 3;
const MAX_TIMEOUT_SECONDS: u64 = 60;

fn candidate_config_paths() -> Vec<PathBuf> {
    let mut paths = Vec::new();

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            paths.push(exe_dir.join("config.json"));
            // Handle dev runs from target/{debug,release}/
            if let Some(parent) = exe_dir.parent() {
                if let Some(grandparent) = parent.parent() {
                    paths.push(grandparent.join("config.json"));
                    if let Some(root) = grandparent.parent() {
                        paths.push(root.join("config.json"));
                    }
                }
            }
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        paths.push(cwd.join("config.json"));
        if let Some(parent) = cwd.parent() {
            paths.push(parent.join("config.json"));
        }
    }

    paths
}

fn validate_and_normalize(mut cfg: AppConfig, source: String) -> Result<AppConfig, String> {
    let trimmed_url = cfg.catalog_base_url.trim().trim_end_matches('/').to_string();
    if trimmed_url.is_empty() {
        return Err("Đường dẫn catalog trong config.json đang trống.".to_string());
    }
    if !(trimmed_url.starts_with("https://") || trimmed_url.starts_with("http://")) {
        return Err(format!(
            "Đường dẫn catalog trong config.json không hợp lệ: {}",
            trimmed_url
        ));
    }

    if cfg.app_name.trim().is_empty() {
        cfg.app_name = "WinKit".to_string();
    }
    if cfg.version.trim().is_empty() {
        cfg.version = env!("CARGO_PKG_VERSION").to_string();
    }

    cfg.catalog_base_url = trimmed_url;
    cfg.catalog_timeout_seconds = cfg
        .catalog_timeout_seconds
        .clamp(MIN_TIMEOUT_SECONDS, MAX_TIMEOUT_SECONDS);
    let trimmed_vault_url = cfg.vault_api_url.trim().trim_end_matches('/').to_string();
    if !(trimmed_vault_url.is_empty()
        || trimmed_vault_url.starts_with("https://")
        || trimmed_vault_url.starts_with("http://"))
    {
        return Err(format!(
            "Đường dẫn vaultApiUrl trong config.json không hợp lệ: {}",
            trimmed_vault_url
        ));
    }
    cfg.vault_api_url = trimmed_vault_url;
    cfg.config_source = Some(source);

    Ok(cfg)
}

fn read_config_from_path(path: &Path) -> Result<AppConfig, String> {
    let raw = fs::read_to_string(path).map_err(|e| {
        format!(
            "Không thể đọc tệp cấu hình {}: {}",
            path.display(),
            e
        )
    })?;
    let parsed: AppConfig = serde_json::from_str(&raw).map_err(|e| {
        format!(
            "Tệp cấu hình {} sai định dạng JSON: {}",
            path.display(),
            e
        )
    })?;
    validate_and_normalize(parsed, path.display().to_string())
}

pub fn load_config() -> Result<AppConfig, String> {
    let mut first_parse_error: Option<String> = None;

    for path in candidate_config_paths() {
        if path.is_file() {
            match read_config_from_path(&path) {
                Ok(cfg) => return Ok(cfg),
                Err(err) => {
                    if first_parse_error.is_none() {
                        first_parse_error = Some(err);
                    }
                }
            }
        }
    }

    if let Some(err) = first_parse_error {
        return Err(err);
    }

    // Safe built-in fallback clearly marked with configSource = "default".
    Ok(AppConfig::default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_trailing_slash_and_clamps_timeout() {
        let raw = AppConfig {
            app_name: "WinKit".to_string(),
            version: "0.1.0".to_string(),
            catalog_base_url: "https://example.com/catalog///".to_string(),
            catalog_timeout_seconds: 120,
            vault_api_url: String::new(),
            config_source: None,
        };
        let normalized = validate_and_normalize(raw, "test".to_string()).unwrap();
        assert_eq!(normalized.catalog_base_url, "https://example.com/catalog");
        assert_eq!(normalized.catalog_timeout_seconds, MAX_TIMEOUT_SECONDS);
        assert_eq!(normalized.vault_api_url, "");
        assert_eq!(normalized.config_source.as_deref(), Some("test"));
    }

    #[test]
    fn rejects_invalid_scheme() {
        let raw = AppConfig {
            app_name: "WinKit".to_string(),
            version: "0.1.0".to_string(),
            catalog_base_url: "ftp://example.com/catalog".to_string(),
            catalog_timeout_seconds: 10,
            vault_api_url: String::new(),
            config_source: None,
        };
        assert!(validate_and_normalize(raw, "test".to_string()).is_err());
    }

    #[test]
    fn validates_and_normalizes_vault_api_url() {
        let valid = AppConfig {
            app_name: "WinKit".to_string(),
            version: "0.1.0".to_string(),
            catalog_base_url: "https://example.com/catalog".to_string(),
            catalog_timeout_seconds: 10,
            vault_api_url: "  https://vault.example.workers.dev///  ".to_string(),
            config_source: None,
        };
        let normalized = validate_and_normalize(valid, "test".to_string()).unwrap();
        assert_eq!(normalized.vault_api_url, "https://vault.example.workers.dev");

        let invalid = AppConfig {
            app_name: "WinKit".to_string(),
            version: "0.1.0".to_string(),
            catalog_base_url: "https://example.com/catalog".to_string(),
            catalog_timeout_seconds: 10,
            vault_api_url: "ftp://vault.example.com".to_string(),
            config_source: None,
        };
        assert!(validate_and_normalize(invalid, "test".to_string()).is_err());
    }
}
