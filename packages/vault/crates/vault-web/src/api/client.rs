use gloo_net::http::Request;
use serde::de::DeserializeOwned;
use serde::Serialize;

pub async fn get_json<T: DeserializeOwned>(url: &str) -> Result<T, String> {
    let resp = Request::get(url)
        .send()
        .await
        .map_err(|e| format!("Lỗi mạng: {e}"))?;
    if !resp.ok() {
        let msg = extract_error(resp).await;
        return Err(msg);
    }
    resp.json::<T>()
        .await
        .map_err(|e| format!("Lỗi dữ liệu: {e}"))
}

pub async fn send_json<B: Serialize, T: DeserializeOwned>(
    method: &str,
    url: &str,
    body: &B,
) -> Result<T, String> {
    let builder = match method {
        "PUT" => Request::put(url),
        "DELETE" => Request::delete(url),
        _ => Request::post(url),
    };
    let req = builder
        .json(body)
        .map_err(|e| format!("Lỗi đóng gói JSON: {e}"))?;
    let resp = req.send().await.map_err(|e| format!("Lỗi mạng: {e}"))?;
    if !resp.ok() {
        return Err(extract_error(resp).await);
    }
    resp.json::<T>()
        .await
        .map_err(|e| format!("Lỗi dữ liệu: {e}"))
}

pub async fn delete_no_body<T: DeserializeOwned>(url: &str) -> Result<T, String> {
    let resp = Request::delete(url)
        .send()
        .await
        .map_err(|e| format!("Lỗi mạng: {e}"))?;
    if !resp.ok() {
        return Err(extract_error(resp).await);
    }
    resp.json::<T>()
        .await
        .map_err(|e| format!("Lỗi dữ liệu: {e}"))
}

async fn extract_error(resp: gloo_net::http::Response) -> String {
    if let Ok(val) = resp.json::<serde_json::Value>().await {
        if let Some(msg) = val.get("error").and_then(|v| v.as_str()) {
            return msg.to_string();
        }
    }
    format!("HTTP {}", resp.status())
}
