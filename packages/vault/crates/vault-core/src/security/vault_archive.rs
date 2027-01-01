use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use pbkdf2::pbkdf2_hmac;
use serde::{Deserialize, Serialize};
use sha2::Sha256;

const ARCHIVE_MAGIC: &str = "MAILVAULT_ENC_V1";
const PBKDF2_ITERATIONS: u32 = 100_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultArchive {
    pub magic: String,
    pub iterations: u32,
    pub salt_b64: String,
    pub iv_b64: String,
    pub ct_b64: String,
}

fn derive_key(passphrase: &str, salt: &[u8], iterations: u32) -> [u8; 32] {
    let mut key = [0u8; 32];
    pbkdf2_hmac::<Sha256>(passphrase.as_bytes(), salt, iterations, &mut key);
    key
}

pub fn encrypt_vault_archive(
    plaintext_json: &str,
    passphrase: &str,
    salt: &[u8; 16],
    iv: &[u8; 12],
) -> Result<VaultArchive, String> {
    if passphrase.chars().count() < 6 {
        return Err("Mật khẩu file backup tối thiểu 6 ký tự".to_string());
    }
    let key = derive_key(passphrase, salt, PBKDF2_ITERATIONS);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| format!("Key error: {e}"))?;
    let ct = cipher
        .encrypt(Nonce::from_slice(iv), plaintext_json.as_bytes())
        .map_err(|_| "Mã hóa archive thất bại".to_string())?;

    Ok(VaultArchive {
        magic: ARCHIVE_MAGIC.to_string(),
        iterations: PBKDF2_ITERATIONS,
        salt_b64: STANDARD.encode(salt),
        iv_b64: STANDARD.encode(iv),
        ct_b64: STANDARD.encode(ct),
    })
}

pub fn decrypt_vault_archive(archive: &VaultArchive, passphrase: &str) -> Result<String, String> {
    if archive.magic != ARCHIVE_MAGIC {
        return Err("Định dạng file backup không hợp lệ".to_string());
    }
    let salt = STANDARD
        .decode(archive.salt_b64.as_bytes())
        .map_err(|_| "Salt lỗi".to_string())?;
    let iv = STANDARD
        .decode(archive.iv_b64.as_bytes())
        .map_err(|_| "IV lỗi".to_string())?;
    let ct = STANDARD
        .decode(archive.ct_b64.as_bytes())
        .map_err(|_| "Ciphertext lỗi".to_string())?;
    if iv.len() != 12 {
        return Err("Độ dài IV không hợp lệ".to_string());
    }
    let key = derive_key(passphrase, &salt, archive.iterations.max(10_000));
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| format!("Key error: {e}"))?;
    let plain = cipher
        .decrypt(Nonce::from_slice(&iv), ct.as_slice())
        .map_err(|_| "Sai mật khẩu giải mã hoặc file backup bị hỏng".to_string())?;
    String::from_utf8(plain).map_err(|_| "Nội dung UTF-8 không hợp lệ".to_string())
}
