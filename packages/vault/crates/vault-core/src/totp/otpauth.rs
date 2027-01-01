use crate::models::{OtpAlgorithm, OtpConfig, ServiceType};
use crate::totp::clean_secret;

fn url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push('%');
            out.push_str(&format!("{b:02X}"));
        }
    }
    out
}

fn url_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

pub fn build_otpauth_uri(
    email: &str,
    secret: &str,
    service: &ServiceType,
    cfg: &OtpConfig,
) -> Result<String, String> {
    let cleaned = clean_secret(secret).cleaned;
    if cleaned.is_empty() {
        return Err("Thiếu mã 2FA secret hợp lệ".to_string());
    }
    let kind = if cfg.is_hotp { "hotp" } else { "totp" };
    let issuer = if cfg.issuer.trim().is_empty() {
        service.issuer_label()
    } else {
        cfg.issuer.trim()
    };
    let label = format!("{}:{}", url_encode(issuer), url_encode(email.trim()));
    let digits = if cfg.digits == 8 { 8 } else { 6 };
    let period = if cfg.period == 60 { 60 } else { 30 };

    let mut uri = format!(
        "otpauth://{kind}/{label}?secret={cleaned}&issuer={}&algorithm={}&digits={digits}",
        url_encode(issuer),
        cfg.algorithm.as_str()
    );
    if cfg.is_hotp {
        uri.push_str(&format!("&counter={}", cfg.counter));
    } else {
        uri.push_str(&format!("&period={period}"));
    }
    Ok(uri)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedOtpAuth {
    pub email: String,
    pub issuer: String,
    pub secret: String,
    pub otp: OtpConfig,
}

pub fn parse_otpauth_uri(uri: &str) -> Result<ParsedOtpAuth, String> {
    let trimmed = uri.trim();
    let rest = trimmed
        .strip_prefix("otpauth://")
        .ok_or_else(|| "URI phải bắt đầu bằng otpauth://".to_string())?;
    let (kind, after_kind) = rest
        .split_once('/')
        .ok_or_else(|| "URI otpauth thiếu đường dẫn".to_string())?;
    let is_hotp = match kind {
        "totp" => false,
        "hotp" => true,
        _ => return Err(format!("Loại otpauth không hỗ trợ: {kind}")),
    };
    let (raw_label, query) = after_kind.split_once('?').unwrap_or((after_kind, ""));
    let label = url_decode(raw_label);
    let (label_issuer, email) = match label.split_once(':') {
        Some((iss, acc)) => (iss.trim().to_string(), acc.trim().to_string()),
        None => (String::new(), label.trim().to_string()),
    };

    let mut secret = String::new();
    let mut issuer = label_issuer;
    let mut algorithm = OtpAlgorithm::Sha1;
    let mut digits = 6u32;
    let mut period = 30u64;
    let mut counter = 0u64;

    for pair in query.split('&') {
        let Some((k, v)) = pair.split_once('=') else {
            continue;
        };
        let key = k.trim().to_ascii_lowercase();
        let val = url_decode(v.trim());
        match key.as_str() {
            "secret" => secret = clean_secret(&val).cleaned,
            "issuer" => issuer = val,
            "algorithm" => algorithm = OtpAlgorithm::from_lossy(&val),
            "digits" => digits = val.parse::<u32>().unwrap_or(6),
            "period" => period = val.parse::<u64>().unwrap_or(30),
            "counter" => counter = val.parse::<u64>().unwrap_or(0),
            _ => {}
        }
    }

    if secret.is_empty() {
        return Err("URI otpauth thiếu tham số secret".to_string());
    }

    let otp = OtpConfig {
        algorithm,
        digits,
        period,
        is_hotp,
        counter,
        issuer: issuer.clone(),
    }
    .sanitized();

    Ok(ParsedOtpAuth {
        email: if email.is_empty() {
            "unknown@account".to_string()
        } else {
            email
        },
        issuer,
        secret,
        otp,
    })
}
