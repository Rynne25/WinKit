use thiserror::Error;
use worker::{Headers, Response, Result as WorkerResult};

#[derive(Debug, Error)]
pub enum ApiError {
    #[error("{0}")]
    BadRequest(String),
    #[error("{0}")]
    Unauthorized(String),
    #[error("{0}")]
    NotFound(String),
    #[error("{0}")]
    TooManyRequests(String),
    #[error("{0}")]
    Internal(String),
}

impl ApiError {
    pub fn status(&self) -> u16 {
        match self {
            Self::BadRequest(_) => 400,
            Self::Unauthorized(_) => 401,
            Self::NotFound(_) => 404,
            Self::TooManyRequests(_) => 429,
            Self::Internal(_) => 500,
        }
    }

    pub fn into_response(self) -> WorkerResult<Response> {
        let body = serde_json::json!({ "error": self.to_string() });
        json_response(&body, self.status(), &[])
    }
}

pub fn apply_security_headers(headers: &Headers) -> WorkerResult<()> {
    headers.set("X-Content-Type-Options", "nosniff")?;
    headers.set("X-Frame-Options", "DENY")?;
    headers.set("Referrer-Policy", "no-referrer")?;
    headers.set(
        "Permissions-Policy",
        "camera=(self), microphone=(), geolocation=()",
    )?;
    headers.set(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self';",
    )?;
    Ok(())
}

pub fn json_response<T: serde::Serialize>(
    value: &T,
    status: u16,
    extra_headers: &[(&str, &str)],
) -> WorkerResult<Response> {
    let text = serde_json::to_string(value).unwrap_or_else(|_| "{}".to_string());
    let mut resp = Response::ok(text)?.with_status(status);
    let headers = resp.headers_mut();
    headers.set("Content-Type", "application/json; charset=utf-8")?;
    headers.set("Cache-Control", "no-store")?;
    for (k, v) in extra_headers {
        headers.set(k, v)?;
    }
    apply_security_headers(headers)?;
    Ok(resp)
}
