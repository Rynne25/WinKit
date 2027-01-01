use crate::models::OtpAlgorithm;
use hmac::{Hmac, Mac};
use sha1::Sha1;
use sha2::{Sha256, Sha512};

fn compute_hmac(alg: &OtpAlgorithm, key: &[u8], msg: &[u8]) -> Result<Vec<u8>, String> {
    match alg {
        OtpAlgorithm::Sha1 => {
            let mut mac =
                Hmac::<Sha1>::new_from_slice(key).map_err(|e| format!("HMAC SHA1 error: {e}"))?;
            mac.update(msg);
            Ok(mac.finalize().into_bytes().to_vec())
        }
        OtpAlgorithm::Sha256 => {
            let mut mac = Hmac::<Sha256>::new_from_slice(key)
                .map_err(|e| format!("HMAC SHA256 error: {e}"))?;
            mac.update(msg);
            Ok(mac.finalize().into_bytes().to_vec())
        }
        OtpAlgorithm::Sha512 => {
            let mut mac = Hmac::<Sha512>::new_from_slice(key)
                .map_err(|e| format!("HMAC SHA512 error: {e}"))?;
            mac.update(msg);
            Ok(mac.finalize().into_bytes().to_vec())
        }
    }
}

pub fn generate_hotp(
    secret_bytes: &[u8],
    counter: u64,
    digits: u32,
    alg: &OtpAlgorithm,
) -> Result<String, String> {
    if secret_bytes.is_empty() {
        return Err("Secret bytes rỗng".to_string());
    }
    let d = if digits == 8 { 8 } else { 6 };
    let digest = compute_hmac(alg, secret_bytes, &counter.to_be_bytes())?;
    let offset = (digest[digest.len() - 1] & 0x0f) as usize;
    let bin_code = (((digest[offset] & 0x7f) as u32) << 24)
        | ((digest[offset + 1] as u32) << 16)
        | ((digest[offset + 2] as u32) << 8)
        | (digest[offset + 3] as u32);
    let modulus = 10u32.pow(d);
    let code = bin_code % modulus;
    Ok(format!("{code:0width$}", width = d as usize))
}
