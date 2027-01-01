use crate::api::client::get_json;
use leptos::prelude::*;
use serde::Deserialize;
use vault_core::models::SharePayload;

#[derive(Deserialize)]
struct ShareResp {
    payload: SharePayload,
}

#[component]
pub fn ShareView(token: String) -> impl IntoView {
    let data = RwSignal::new(Option::<SharePayload>::None);
    let err = RwSignal::new(Option::<String>::None);

    wasm_bindgen_futures::spawn_local(async move {
        match get_json::<ShareResp>(&format!("/api/shares/{token}")).await {
            Ok(r) => data.set(Some(r.payload)),
            Err(e) => err.set(Some(e)),
        }
    });

    view! {
        <main class="login-screen">
            <div class="login-card glass-strong" style="max-width:480px">
                <div style="display:flex;align-items:center;gap:12px">
                    <div class="login-emblem" style="width:44px;height:44px;border-radius:16px" aria-hidden="true">
                        <svg viewBox="0 0 24 24" style="width:20px;height:20px">
                            <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
                            <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" />
                        </svg>
                    </div>
                    <div>
                        <h2 style="margin:0;font-size:19px;font-weight:800;letter-spacing:-0.02em">"Dữ liệu chia sẻ 1 lần"</h2>
                        <div style="font-size:12px;color:var(--text-muted)">"Tự động hủy ngay sau lượt xem đầu tiên"</div>
                    </div>
                </div>
                {move || if let Some(e) = err.get() {
                    view! { <div class="err-banner">{e}</div> }.into_any()
                } else if let Some(p) = data.get() {
                    view! {
                        <div class="pass-line"><span>"Email:"</span><strong>{p.email}</strong></div>
                        {p.password.map(|pw| view! { <div class="pass-line"><span>"Mật khẩu:"</span><strong>{pw}</strong></div> })}
                        {p.secret.map(|sc| view! { <div class="pass-line"><span>"2FA:"</span><strong>{sc}</strong></div> })}
                        {if !p.backup_codes.is_empty() {
                            Some(view! { <textarea class="textarea" rows="4" readonly prop:value=p.backup_codes.join("\n") /> })
                        } else { None }}
                        <span class="pill pill-check">"Liên kết đã tự hủy sau lượt xem này"</span>
                    }.into_any()
                } else {
                    view! { <div>"Đang mở liên kết..."</div> }.into_any()
                }}
            </div>
        </main>
    }
}
