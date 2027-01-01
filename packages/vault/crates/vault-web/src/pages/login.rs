use crate::actions::refresh_vault;
use crate::api::client::send_json;
use crate::state::VaultState;
use leptos::prelude::*;
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginResp {
    #[serde(default)]
    is_decoy: bool,
    #[serde(default)]
    server_time: i64,
}

#[component]
pub fn LoginPage(state: VaultState) -> impl IntoView {
    let pin = RwSignal::new(String::new());
    let remember = RwSignal::new(true);
    let busy = RwSignal::new(false);
    let err = RwSignal::new(Option::<String>::None);

    let on_submit = move |ev: web_sys::SubmitEvent| {
        ev.prevent_default();
        if busy.get() {
            return;
        }
        busy.set(true);
        err.set(None);
        let body = serde_json::json!({
            "pin": pin.get(),
            "remember": remember.get(),
        });
        wasm_bindgen_futures::spawn_local(async move {
            match send_json::<_, LoginResp>("POST", "/api/auth/login", &body).await {
                Ok(resp) => {
                    if resp.server_time > 0 {
                        state.time_offset_ms.set(resp.server_time - (js_sys::Date::now() as i64));
                    }
                    state.is_decoy.set(resp.is_decoy);
                    state.authenticated.set(true);
                    pin.set(String::new());
                    refresh_vault(state);
                }
                Err(e) => err.set(Some(e)),
            }
            busy.set(false);
        });
    };

    view! {
        <main class="login-screen">
            <form class="login-card glass-strong" on:submit=on_submit>
                <div style="display:flex;align-items:center;gap:14px">
                    <div class="login-emblem" aria-hidden="true">
                        <svg viewBox="0 0 24 24">
                            <path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3z" />
                            <path d="M9.5 12l1.8 1.8 3.4-3.6" />
                        </svg>
                    </div>
                    <div>
                        <h1 style="margin:0;font-size:21px;font-weight:800;letter-spacing:-0.025em">"Kho 2FA Gmail"</h1>
                        <div style="font-size:12.5px;color:var(--text-muted)">"Mã hóa AES-256-GCM • Bảo mật đa lớp"</div>
                    </div>
                </div>
                <div class="field">
                    <label>"Mã PIN bảo mật"</label>
                    <input class="input" type="password" required autofocus placeholder="Nhập mã PIN..."
                        prop:value=move || pin.get()
                        on:input=move |e| pin.set(event_target_value(&e)) />
                </div>
                <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--text-secondary)">
                    <input type="checkbox" prop:checked=move || remember.get()
                        on:change=move |e| remember.set(event_target_checked(&e)) />
                    "Ghi nhớ thiết bị 30 ngày"
                </label>
                <Show when=move || err.get().is_some()>
                    <div class="err-banner">{move || err.get().unwrap_or_default()}</div>
                </Show>
                <button type="submit" class="btn btn-primary" style="width:100%;padding:13px;font-size:14px" disabled=move || busy.get()>
                    {move || if busy.get() { "Đang mở khóa..." } else { "Mở khóa kho" }}
                </button>
            </form>
        </main>
    }
}
