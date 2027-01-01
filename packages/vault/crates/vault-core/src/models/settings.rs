use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecurityPrefs {
    #[serde(default = "default_auto_lock_minutes")]
    pub auto_lock_minutes: u32,
    #[serde(default = "default_clipboard_clear_seconds")]
    pub clipboard_clear_seconds: u32,
    #[serde(default)]
    pub privacy_blur_default: bool,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_view_mode")]
    pub view_mode: String,
}

fn default_auto_lock_minutes() -> u32 {
    5
}

fn default_clipboard_clear_seconds() -> u32 {
    45
}

fn default_theme() -> String {
    "dark".to_string()
}

fn default_view_mode() -> String {
    "grid".to_string()
}

impl Default for SecurityPrefs {
    fn default() -> Self {
        Self {
            auto_lock_minutes: default_auto_lock_minutes(),
            clipboard_clear_seconds: default_clipboard_clear_seconds(),
            privacy_blur_default: false,
            theme: default_theme(),
            view_mode: default_view_mode(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TelegramConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub bot_token: String,
    #[serde(default)]
    pub chat_id: String,
    #[serde(default = "default_true")]
    pub notify_login_ok: bool,
    #[serde(default = "default_true")]
    pub notify_login_fail: bool,
    #[serde(default = "default_true")]
    pub notify_backup: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsOverview {
    pub prefs: SecurityPrefs,
    pub duress_configured: bool,
    pub telegram_enabled: bool,
    #[serde(default)]
    pub telegram_token_configured: bool,
    pub telegram_chat_id_masked: String,
    #[serde(default = "default_true")]
    pub telegram_notify_login_ok: bool,
    #[serde(default = "default_true")]
    pub telegram_notify_login_fail: bool,
    #[serde(default = "default_true")]
    pub telegram_notify_backup: bool,
    pub r2_configured: bool,
}
