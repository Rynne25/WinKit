use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum AccountStatus {
    #[default]
    Live,
    Check,
    Die,
}

impl AccountStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Live => "live",
            Self::Check => "check",
            Self::Die => "die",
        }
    }

    pub fn from_lossy(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "check" => Self::Check,
            "die" => Self::Die,
            _ => Self::Live,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ServiceType {
    #[default]
    Google,
    Roblox,
    Discord,
    Github,
    Facebook,
    Steam,
    Bank,
    Custom,
}

impl ServiceType {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Google => "google",
            Self::Roblox => "roblox",
            Self::Discord => "discord",
            Self::Github => "github",
            Self::Facebook => "facebook",
            Self::Steam => "steam",
            Self::Bank => "bank",
            Self::Custom => "custom",
        }
    }

    pub fn issuer_label(&self) -> &'static str {
        match self {
            Self::Google => "Google",
            Self::Roblox => "Roblox",
            Self::Discord => "Discord",
            Self::Github => "GitHub",
            Self::Facebook => "Facebook",
            Self::Steam => "Steam",
            Self::Bank => "Bank",
            Self::Custom => "Vault",
        }
    }

    pub fn from_lossy(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "roblox" => Self::Roblox,
            "discord" => Self::Discord,
            "github" => Self::Github,
            "facebook" => Self::Facebook,
            "steam" => Self::Steam,
            "bank" => Self::Bank,
            "custom" => Self::Custom,
            _ => Self::Google,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "UPPERCASE")]
pub enum OtpAlgorithm {
    #[default]
    Sha1,
    Sha256,
    Sha512,
}

impl OtpAlgorithm {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Sha1 => "SHA1",
            Self::Sha256 => "SHA256",
            Self::Sha512 => "SHA512",
        }
    }

    pub fn from_lossy(raw: &str) -> Self {
        match raw.trim().to_ascii_uppercase().as_str() {
            "SHA256" | "SHA-256" => Self::Sha256,
            "SHA512" | "SHA-512" => Self::Sha512,
            _ => Self::Sha1,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OtpConfig {
    #[serde(default)]
    pub algorithm: OtpAlgorithm,
    #[serde(default = "default_digits")]
    pub digits: u32,
    #[serde(default = "default_period")]
    pub period: u64,
    #[serde(default)]
    pub is_hotp: bool,
    #[serde(default)]
    pub counter: u64,
    #[serde(default)]
    pub issuer: String,
}

fn default_digits() -> u32 {
    6
}

fn default_period() -> u64 {
    30
}

impl Default for OtpConfig {
    fn default() -> Self {
        Self {
            algorithm: OtpAlgorithm::Sha1,
            digits: 6,
            period: 30,
            is_hotp: false,
            counter: 0,
            issuer: String::new(),
        }
    }
}

impl OtpConfig {
    pub fn sanitized(mut self) -> Self {
        self.digits = if self.digits == 8 { 8 } else { 6 };
        self.period = if self.period == 60 { 60 } else { 30 };
        self.issuer = self.issuer.trim().chars().take(64).collect();
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BackupCode {
    pub code: String,
    #[serde(default)]
    pub used: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CustomField {
    pub label: String,
    pub value: String,
    #[serde(default = "default_true")]
    pub secret: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AppPassword {
    pub label: String,
    pub password: String,
}

/// Encrypted JSON payload stored inside `accounts.payload_enc`.
/// All new fields use `#[serde(default)]` to preserve 100% compatibility
/// with existing JS v1 payloads.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountPayload {
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub secret: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub backup_codes: Vec<BackupCode>,
    #[serde(default)]
    pub recovery_email: String,
    #[serde(default)]
    pub recovery_phone: String,
    #[serde(default)]
    pub birth_date: String,
    #[serde(default)]
    pub created_hint: String,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub proxy_hint: String,
    #[serde(default)]
    pub app_passwords: Vec<AppPassword>,
    #[serde(default)]
    pub custom_fields: Vec<CustomField>,
    #[serde(default)]
    pub otp: OtpConfig,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountRecord {
    pub id: String,
    pub email: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub secret: String,
    #[serde(default)]
    pub clean_secret: String,
    #[serde(default)]
    pub stripped_chars: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub backup_codes: Vec<BackupCode>,
    #[serde(default)]
    pub recovery_email: String,
    #[serde(default)]
    pub recovery_phone: String,
    #[serde(default)]
    pub birth_date: String,
    #[serde(default)]
    pub created_hint: String,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub proxy_hint: String,
    #[serde(default)]
    pub app_passwords: Vec<AppPassword>,
    #[serde(default)]
    pub custom_fields: Vec<CustomField>,
    #[serde(default)]
    pub otp: OtpConfig,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub status: AccountStatus,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub space_id: Option<String>,
    #[serde(default)]
    pub service_type: ServiceType,
    #[serde(default)]
    pub is_decoy: bool,
    #[serde(default)]
    pub last_checked_at: Option<i64>,
    #[serde(default)]
    pub deleted_at: Option<i64>,
    #[serde(default)]
    pub duplicate_count: usize,
    pub created_at: i64,
    pub updated_at: i64,
}

impl AccountRecord {
    pub fn has_session_cookie(&self) -> bool {
        self.custom_fields
            .iter()
            .any(|f| f.label == "session_state" && !f.value.is_empty())
            || self.note.contains("⚡Cookie")
            || self.note.contains("⚡ Cookie")
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountUpsertRequest {
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub secret: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub backup_codes: Option<Vec<BackupCode>>,
    #[serde(default)]
    pub recovery_email: Option<String>,
    #[serde(default)]
    pub recovery_phone: Option<String>,
    #[serde(default)]
    pub birth_date: Option<String>,
    #[serde(default)]
    pub created_hint: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub proxy_hint: Option<String>,
    #[serde(default)]
    pub app_passwords: Option<Vec<AppPassword>>,
    #[serde(default)]
    pub custom_fields: Option<Vec<CustomField>>,
    #[serde(default)]
    pub otp: Option<OtpConfig>,
    #[serde(default)]
    pub pinned: Option<bool>,
    #[serde(default)]
    pub status: Option<AccountStatus>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    #[serde(default)]
    pub space_id: Option<String>,
    #[serde(default)]
    pub service_type: Option<ServiceType>,
    #[serde(default)]
    pub is_decoy: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountVersion {
    pub id: String,
    pub account_id: String,
    pub reason: String,
    pub status: AccountStatus,
    pub tags: Vec<String>,
    pub payload: AccountPayload,
    pub created_at: i64,
}

pub fn sanitize_tags(raw: &[String]) -> Vec<String> {
    let mut seen = Vec::new();
    let mut out = Vec::new();
    for item in raw {
        let trimmed: String = item.trim().chars().take(32).collect();
        if trimmed.is_empty() {
            continue;
        }
        let lower = trimmed.to_lowercase();
        if seen.iter().any(|s: &String| s == &lower) {
            continue;
        }
        seen.push(lower);
        out.push(trimmed);
        if out.len() >= 15 {
            break;
        }
    }
    out
}
