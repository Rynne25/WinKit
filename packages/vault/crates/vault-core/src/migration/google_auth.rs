use crate::migration::protobuf::{
    read_bytes, read_varint, skip_field, write_bytes, write_varint_field,
};
use crate::models::{OtpAlgorithm, OtpConfig};
use crate::totp::{base32_decode, base32_encode};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MigratedOtpEntry {
    pub name: String,
    pub issuer: String,
    pub secret: String,
    pub otp: OtpConfig,
}

fn decode_entry(buf: &[u8]) -> Result<MigratedOtpEntry, String> {
    let mut pos = 0;
    let mut secret_bytes: Vec<u8> = Vec::new();
    let mut name = String::new();
    let mut issuer = String::new();
    let mut algorithm = OtpAlgorithm::Sha1;
    let mut digits = 6u32;
    let mut is_hotp = false;
    let mut counter = 0u64;

    while pos < buf.len() {
        let tag = read_varint(buf, &mut pos)?;
        let field = tag >> 3;
        let wire = tag & 0x7;
        match field {
            1 if wire == 2 => secret_bytes = read_bytes(buf, &mut pos)?.to_vec(),
            2 if wire == 2 => name = String::from_utf8_lossy(read_bytes(buf, &mut pos)?).to_string(),
            3 if wire == 2 => {
                issuer = String::from_utf8_lossy(read_bytes(buf, &mut pos)?).to_string()
            }
            4 if wire == 0 => {
                algorithm = match read_varint(buf, &mut pos)? {
                    2 => OtpAlgorithm::Sha256,
                    3 => OtpAlgorithm::Sha512,
                    _ => OtpAlgorithm::Sha1,
                }
            }
            5 if wire == 0 => {
                digits = if read_varint(buf, &mut pos)? == 2 {
                    8
                } else {
                    6
                }
            }
            6 if wire == 0 => is_hotp = read_varint(buf, &mut pos)? == 1,
            7 if wire == 0 => counter = read_varint(buf, &mut pos)?,
            _ => skip_field(buf, &mut pos, wire)?,
        }
    }

    if secret_bytes.is_empty() {
        return Err("Google Authenticator entry thiếu secret".to_string());
    }

    Ok(MigratedOtpEntry {
        name,
        issuer: issuer.clone(),
        secret: base32_encode(&secret_bytes),
        otp: OtpConfig {
            algorithm,
            digits,
            period: 30,
            is_hotp,
            counter,
            issuer,
        },
    })
}

pub fn decode_google_auth_migration(uri: &str) -> Result<Vec<MigratedOtpEntry>, String> {
    let trimmed = uri.trim();
    let rest = trimmed
        .strip_prefix("otpauth-migration://offline?")
        .ok_or_else(|| "URI phải bắt đầu bằng otpauth-migration://offline?".to_string())?;
    let raw_data = rest
        .split('&')
        .find_map(|pair| pair.strip_prefix("data="))
        .ok_or_else(|| "Thiếu tham số data=".to_string())?;

    let unescaped = raw_data
        .replace("%2B", "+")
        .replace("%2b", "+")
        .replace("%2F", "/")
        .replace("%2f", "/")
        .replace("%3D", "=")
        .replace("%3d", "=")
        .replace(' ', "+");

    let payload = STANDARD
        .decode(unescaped.as_bytes())
        .map_err(|e| format!("Base64 migration không hợp lệ: {e}"))?;

    let mut pos = 0;
    let mut entries = Vec::new();
    while pos < payload.len() {
        let tag = read_varint(&payload, &mut pos)?;
        let field = tag >> 3;
        let wire = tag & 0x7;
        if field == 1 && wire == 2 {
            let chunk = read_bytes(&payload, &mut pos)?;
            entries.push(decode_entry(chunk)?);
        } else {
            skip_field(&payload, &mut pos, wire)?;
        }
    }
    Ok(entries)
}

pub fn encode_google_auth_migration(entries: &[MigratedOtpEntry]) -> Result<String, String> {
    let mut root = Vec::new();
    for entry in entries {
        let secret_bytes = base32_decode(&entry.secret)?;
        let mut msg = Vec::new();
        write_bytes(&mut msg, 1, &secret_bytes);
        if !entry.name.is_empty() {
            write_bytes(&mut msg, 2, entry.name.as_bytes());
        }
        if !entry.issuer.is_empty() {
            write_bytes(&mut msg, 3, entry.issuer.as_bytes());
        }
        let alg_code = match entry.otp.algorithm {
            OtpAlgorithm::Sha1 => 1,
            OtpAlgorithm::Sha256 => 2,
            OtpAlgorithm::Sha512 => 3,
        };
        write_varint_field(&mut msg, 4, alg_code);
        write_varint_field(&mut msg, 5, if entry.otp.digits == 8 { 2 } else { 1 });
        write_varint_field(&mut msg, 6, if entry.otp.is_hotp { 1 } else { 2 });
        if entry.otp.is_hotp {
            write_varint_field(&mut msg, 7, entry.otp.counter);
        }
        write_bytes(&mut root, 1, &msg);
    }
    write_varint_field(&mut root, 2, 1);
    write_varint_field(&mut root, 3, 1);
    write_varint_field(&mut root, 4, 0);

    let b64 = STANDARD.encode(&root);
    let encoded = b64
        .replace('+', "%2B")
        .replace('/', "%2F")
        .replace('=', "%3D");
    Ok(format!("otpauth-migration://offline?data={encoded}"))
}
