use crate::models::{OtpConfig, ServiceType};
use crate::totp::{clean_secret, parse_otpauth_uri};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedBulkLine {
    pub email: String,
    pub password: String,
    pub secret: String,
    pub note: String,
    pub recovery_email: String,
    pub service_type: ServiceType,
    pub otp: OtpConfig,
}

pub fn parse_bulk_lines(text: &str) -> Vec<ParsedBulkLine> {
    let mut out = Vec::new();
    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line.starts_with("otpauth://") {
            if let Ok(parsed) = parse_otpauth_uri(line) {
                let svc = infer_service(&parsed.issuer, &parsed.email);
                out.push(ParsedBulkLine {
                    email: parsed.email,
                    password: String::new(),
                    secret: parsed.secret,
                    note: String::new(),
                    recovery_email: String::new(),
                    service_type: svc,
                    otp: parsed.otp,
                });
            }
            continue;
        }

        let sep = if line.contains('|') {
            '|'
        } else if line.contains('\t') {
            '\t'
        } else {
            '|'
        };
        let parts: Vec<&str> = line.split(sep).map(|s| s.trim()).collect();
        if parts.is_empty() || parts[0].is_empty() {
            continue;
        }
        let email = parts[0].to_string();
        let password = parts.get(1).copied().unwrap_or("").to_string();
        let secret_raw = parts.get(2).copied().unwrap_or("");
        let secret = clean_secret(secret_raw).cleaned;
        let note = parts.get(3).copied().unwrap_or("").to_string();
        let recovery_email = parts.get(4).copied().unwrap_or("").to_string();

        out.push(ParsedBulkLine {
            service_type: infer_service("", &email),
            email,
            password,
            secret,
            note,
            recovery_email,
            otp: OtpConfig::default(),
        });
    }
    out
}

fn infer_service(issuer: &str, email: &str) -> ServiceType {
    let combined = format!("{issuer} {email}").to_ascii_lowercase();
    if combined.contains("roblox") {
        ServiceType::Roblox
    } else if combined.contains("discord") {
        ServiceType::Discord
    } else if combined.contains("github") {
        ServiceType::Github
    } else if combined.contains("facebook") || combined.contains("fb") {
        ServiceType::Facebook
    } else if combined.contains("steam") {
        ServiceType::Steam
    } else if combined.contains("bank") {
        ServiceType::Bank
    } else {
        ServiceType::Google
    }
}
