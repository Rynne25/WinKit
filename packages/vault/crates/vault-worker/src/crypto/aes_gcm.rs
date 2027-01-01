use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::de::DeserializeOwned;
use serde::Serialize;
use sha2::{Digest, Sha256};

fn decode_base64url_lossy(raw: &str) -> Result<Vec<u8>, String> {
    let normalized = raw.trim().trim_end_matches('=').replace('+', "-").replace('/', "_");
    URL_SAFE_NO_PAD
        .decode(normalized.as_bytes())
        .map_err(|e| format!("Base64Url lỗi: {e}"))
}

/// Mirrors `importAesKey` from the legacy JS worker exactly so all existing
/// `v1.<iv>.<ct>` rows in D1 decrypt cleanly without re-encryption.
pub fn derive_aes_key(secret_key: &str) -> [u8; 32] {
    if let Ok(raw) = decode_base64url_lossy(secret_key) {
        if raw.len() == 32 {
            let mut key = [0u8; 32];
            key.copy_from_slice(&raw);
            return key;
        }
    }
    let digest = Sha256::digest(secret_key.as_bytes());
    let mut key = [0u8; 32];
    key.copy_from_slice(&digest);
    key
}

pub fn encrypt_json<T: Serialize>(value: &T, secret_key: &str) -> Result<String, String> {
    let key = derive_aes_key(secret_key);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| format!("AES init: {e}"))?;
    let mut iv = [0u8; 12];
    getrandom::getrandom(&mut iv).map_err(|e| format!("RNG error: {e}"))?;
    let plaintext = serde_json::to_vec(value).map_err(|e| format!("JSON encode: {e}"))?;
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&iv), plaintext.as_slice())
        .map_err(|_| "AES-GCM encrypt failed".to_string())?;
    Ok(format!(
        "v1.{}.{}",
        URL_SAFE_NO_PAD.encode(iv),
        URL_SAFE_NO_PAD.encode(ciphertext)
    ))
}

pub fn decrypt_json<T: DeserializeOwned>(encoded: &str, secret_key: &str) -> Result<T, String> {
    let mut parts = encoded.split('.');
    let ver = parts.next().unwrap_or("");
    let iv_b64 = parts.next().unwrap_or("");
    let ct_b64 = parts.next().unwrap_or("");
    if ver != "v1" || iv_b64.is_empty() || ct_b64.is_empty() || parts.next().is_some() {
        return Err("Định dạng bản mã không hợp lệ".to_string());
    }
    let iv = decode_base64url_lossy(iv_b64)?;
    let ct = decode_base64url_lossy(ct_b64)?;
    if iv.len() != 12 {
        return Err("Độ dài IV không hợp lệ".to_string());
    }
    let key = derive_aes_key(secret_key);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| format!("AES init: {e}"))?;
    let plaintext = cipher
        .decrypt(Nonce::from_slice(&iv), ct.as_slice())
        .map_err(|_| "Giải mã AES-256-GCM thất bại".to_string())?;
    serde_json::from_slice(&plaintext).map_err(|e| format!("JSON decode: {e}"))
}
