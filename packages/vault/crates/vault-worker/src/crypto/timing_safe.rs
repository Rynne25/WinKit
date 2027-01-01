use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use hmac::{Hmac, Mac};
use sha2::Sha256;

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// HMAC both inputs with a per-call random 32-byte key so length never leaks via timing.
pub fn verify_secret_timing_safe(input: &str, expected: &str) -> bool {
    if expected.is_empty() {
        return false;
    }
    let mut nonce = [0u8; 32];
    if getrandom::getrandom(&mut nonce).is_err() {
        return false;
    }
    let Ok(mut mac_a) = Hmac::<Sha256>::new_from_slice(&nonce) else {
        return false;
    };
    let Ok(mut mac_b) = Hmac::<Sha256>::new_from_slice(&nonce) else {
        return false;
    };
    mac_a.update(input.as_bytes());
    mac_b.update(expected.as_bytes());
    let sig_a = mac_a.finalize().into_bytes();
    let sig_b = mac_b.finalize().into_bytes();
    constant_time_eq(&sig_a, &sig_b)
}

pub fn hash_with_salt(value: &str, salt: &str) -> String {
    let key = if salt.is_empty() { "vault-salt" } else { salt };
    let mut mac = Hmac::<Sha256>::new_from_slice(key.as_bytes())
        .expect("HMAC accepts arbitrary key length");
    mac.update(value.as_bytes());
    URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes())
}
