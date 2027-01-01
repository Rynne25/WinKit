use crate::crypto::constant_time_eq;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionClaims {
    pub iat: i64,
    pub exp: i64,
    pub jti: String,
    #[serde(default)]
    pub ver: u64,
    #[serde(default)]
    pub decoy: bool,
}

fn sign_body(body_b64: &str, secret: &str) -> Vec<u8> {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes())
        .expect("HMAC accepts arbitrary key length");
    mac.update(body_b64.as_bytes());
    mac.finalize().into_bytes().to_vec()
}

pub fn create_session_token(
    secret: &str,
    ttl_seconds: i64,
    now_sec: i64,
    session_version: u64,
    decoy: bool,
) -> Result<String, String> {
    let claims = SessionClaims {
        iat: now_sec,
        exp: now_sec + ttl_seconds,
        jti: uuid::Uuid::new_v4().to_string(),
        ver: session_version,
        decoy,
    };
    let body_json = serde_json::to_vec(&claims).map_err(|e| format!("Session encode: {e}"))?;
    let body_b64 = URL_SAFE_NO_PAD.encode(body_json);
    let sig = sign_body(&body_b64, secret);
    Ok(format!("{body_b64}.{}", URL_SAFE_NO_PAD.encode(sig)))
}

pub fn verify_session_token(
    token: &str,
    secret: &str,
    now_sec: i64,
    current_version: u64,
) -> Option<SessionClaims> {
    let (body_b64, sig_b64) = token.split_once('.')?;
    if sig_b64.contains('.') {
        return None;
    }
    let expected = sign_body(body_b64, secret);
    let actual = URL_SAFE_NO_PAD.decode(sig_b64.as_bytes()).ok()?;
    if !constant_time_eq(&expected, &actual) {
        return None;
    }
    let body_bytes = URL_SAFE_NO_PAD.decode(body_b64.as_bytes()).ok()?;
    let claims: SessionClaims = serde_json::from_slice(&body_bytes).ok()?;
    if claims.exp <= now_sec || claims.ver != current_version {
        return None;
    }
    Some(claims)
}
