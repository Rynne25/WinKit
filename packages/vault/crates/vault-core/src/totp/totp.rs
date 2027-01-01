use crate::models::{OtpAlgorithm, OtpConfig};
use crate::totp::{base32_decode, generate_hotp};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TotpCode {
    pub code: String,
    pub formatted: String,
    pub remaining_seconds: u64,
    pub period: u64,
}

pub fn format_otp_code(code: &str) -> String {
    if code.len() == 6 {
        format!("{} {}", &code[..3], &code[3..])
    } else if code.len() == 8 {
        format!("{} {}", &code[..4], &code[4..])
    } else {
        code.to_string()
    }
}

pub fn generate_totp_at(
    secret: &str,
    unix_seconds: u64,
    digits: u32,
    period: u64,
    alg: &OtpAlgorithm,
) -> Result<TotpCode, String> {
    let key = base32_decode(secret)?;
    let p = if period == 60 { 60 } else { 30 };
    let counter = unix_seconds / p;
    let code = generate_hotp(&key, counter, digits, alg)?;
    let remaining_seconds = p - (unix_seconds % p);
    Ok(TotpCode {
        formatted: format_otp_code(&code),
        code,
        remaining_seconds,
        period: p,
    })
}

pub fn generate_otp(secret: &str, cfg: &OtpConfig, unix_seconds: u64) -> Result<TotpCode, String> {
    if cfg.is_hotp {
        let key = base32_decode(secret)?;
        let code = generate_hotp(&key, cfg.counter, cfg.digits, &cfg.algorithm)?;
        Ok(TotpCode {
            formatted: format_otp_code(&code),
            code,
            remaining_seconds: 0,
            period: 0,
        })
    } else {
        generate_totp_at(secret, unix_seconds, cfg.digits, cfg.period, &cfg.algorithm)
    }
}
