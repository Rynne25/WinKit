use crate::api::client::{get_json, send_json};
use crate::state::{copy_to_clipboard, VaultState};
use leptos::prelude::*;
use serde::Deserialize;
use vault_core::models::{AccountRecord, ShareCreateResponse};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct QrResp {
    svg: String,
    uri: String,
    clean_secret: String,
}

#[component]
pub fn QrModal(acc: AccountRecord, state: VaultState) -> impl IntoView {
    let svg = RwSignal::new(String::new());
    let uri = RwSignal::new(String::new());
    let secret = RwSignal::new(acc.clean_secret.clone());
    let err = RwSignal::new(Option::<String>::None);
    let has_secret = !acc.clean_secret.is_empty();
    let id = acc.id.clone();

    if has_secret {
        wasm_bindgen_futures::spawn_local(async move {
            match get_json::<QrResp>(&format!("/api/accounts/{id}/qr")).await {
                Ok(r) => {
                    svg.set(r.svg);
                    uri.set(r.uri);
                    secret.set(r.clean_secret);
                }
                Err(e) => err.set(Some(e)),
            }
        });
    } else {
        err.set(Some("Tài khoản này chưa có mã bí mật 2FA.".into()));
    }

    view! {
        <div class="modal-backdrop" on:click=move |_| state.show_qr.set(None)>
            <div class="modal-box glass-strong" style="max-width:400px;text-align:center" on:click=|ev| ev.stop_propagation()>
                <div class="card-head">
                    <h2 style="margin:0">"Mã QR 2FA"</h2>
                    <button type="button" class="btn btn-sm" on:click=move |_| state.show_qr.set(None)>"✕"</button>
                </div>
                <div style="font-size:12px;color:var(--text-muted);overflow-wrap:anywhere">{acc.email.clone()}</div>
                {move || if let Some(msg) = err.get() {
                    view! { <div class="err-banner">{msg}</div> }.into_any()
                } else if svg.get().is_empty() {
                    view! { <div class="empty-state" style="padding:28px">"Đang tạo mã QR..."</div> }.into_any()
                } else {
                    view! {
                        <div class="qr-wrap" inner_html=move || svg.get()></div>
                    }.into_any()
                }}
                <Show when=move || !secret.get().is_empty()>
                    <div class="pass-line" style="justify-content:center;overflow-wrap:anywhere">{move || secret.get()}</div>
                    <div class="card-actions" style="justify-content:center">
                        <button type="button" class="btn btn-sm" on:click=move |_| copy_to_clipboard(secret.get(), state, "mã bí mật", true)>"Chép mã bí mật"</button>
                        <button type="button" class="btn btn-sm btn-primary" on:click=move |_| copy_to_clipboard(uri.get(), state, "đường dẫn otpauth", true)>"Chép liên kết"</button>
                    </div>
                </Show>
            </div>
        </div>
    }
}

#[component]
pub fn ShareModal(acc: AccountRecord, state: VaultState) -> impl IntoView {
    let inc_pass = RwSignal::new(false);
    let inc_secret = RwSignal::new(true);
    let inc_backup = RwSignal::new(false);
    let ttl_min = RwSignal::new("15".to_string());
    let link = RwSignal::new(String::new());
    let acc_id = acc.id.clone();

    let create_link = move |_| {
        let body = serde_json::json!({
            "accountId": acc_id,
            "ttlMinutes": ttl_min.get().parse::<u32>().unwrap_or(15),
            "maxViews": 1,
            "includePassword": inc_pass.get(),
            "includeSecret": inc_secret.get(),
            "includeBackupCodes": inc_backup.get(),
        });
        wasm_bindgen_futures::spawn_local(async move {
            match send_json::<_, ShareCreateResponse>("POST", "/api/shares", &body).await {
                Ok(resp) => {
                    let origin = web_sys::window()
                        .and_then(|w| w.location().origin().ok())
                        .unwrap_or_default();
                    let full = format!("{origin}/#share={}", resp.token);
                    link.set(full.clone());
                    copy_to_clipboard(full, state, "liên kết tự hủy 1 lần", true);
                }
                Err(e) => state.notify(e, true),
            }
        });
    };

    view! {
        <div class="modal-backdrop" on:click=move |_| state.show_share.set(None)>
            <div class="modal-box glass-strong" style="max-width:460px" on:click=|ev| ev.stop_propagation()>
                <div class="card-head">
                    <h2 style="margin:0">"Liên kết chia sẻ 1 lần (Tự hủy)"</h2>
                    <button class="btn btn-sm" on:click=move |_| state.show_share.set(None)>"✕"</button>
                </div>
                <label><input type="checkbox" prop:checked=move || inc_pass.get() on:change=move |e| inc_pass.set(event_target_checked(&e)) />" Kèm mật khẩu"</label>
                <label><input type="checkbox" prop:checked=move || inc_secret.get() on:change=move |e| inc_secret.set(event_target_checked(&e)) />" Kèm mã bí mật 2FA"</label>
                <label><input type="checkbox" prop:checked=move || inc_backup.get() on:change=move |e| inc_backup.set(event_target_checked(&e)) />" Kèm mã dự phòng chưa dùng"</label>
                <div class="field">
                    <label>"Hết hạn sau (phút)"</label>
                    <select class="select" prop:value=move || ttl_min.get() on:change=move |e| ttl_min.set(event_target_value(&e))>
                        <option value="5">"5 phút"</option>
                        <option value="15">"15 phút"</option>
                        <option value="60">"1 giờ"</option>
                        <option value="1440">"24 giờ"</option>
                    </select>
                </div>
                <Show when=move || !link.get().is_empty()>
                    <input class="input" readonly prop:value=move || link.get() />
                </Show>
                <div class="card-actions" style="justify-content:flex-end">
                    <button class="btn" on:click=move |_| state.show_share.set(None)>"Đóng"</button>
                    <button class="btn btn-primary" on:click=create_link>"Tạo liên kết tự hủy"</button>
                </div>
            </div>
        </div>
    }
}

#[component]
pub fn ChangePinModal(state: VaultState) -> impl IntoView {
    let old_pin = RwSignal::new(String::new());
    let new_pin = RwSignal::new(String::new());
    let confirm = RwSignal::new(String::new());
    let err = RwSignal::new(Option::<String>::None);

    let on_submit = move |ev: web_sys::SubmitEvent| {
        ev.prevent_default();
        if new_pin.get() != confirm.get() {
            err.set(Some("PIN mới và xác nhận không khớp".into()));
            return;
        }
        let body = serde_json::json!({
            "currentPin": old_pin.get(),
            "newPin": new_pin.get(),
        });
        wasm_bindgen_futures::spawn_local(async move {
            match send_json::<_, serde_json::Value>("POST", "/api/auth/change-pin", &body).await {
                Ok(_) => {
                    state.show_change_pin.set(false);
                    state.notify("Đã đổi PIN và thu hồi mọi phiên cũ!", false);
                }
                Err(e) => err.set(Some(e)),
            }
        });
    };

    view! {
        <div class="modal-backdrop" on:click=move |_| state.show_change_pin.set(false)>
            <form class="modal-box glass-strong" style="max-width:420px" on:click=|ev| ev.stop_propagation() on:submit=on_submit>
                <div class="card-head">
                    <h2 style="margin:0">"Đổi Mã PIN"</h2>
                    <button type="button" class="btn btn-sm" on:click=move |_| state.show_change_pin.set(false)>"✕"</button>
                </div>
                <div class="field"><label>"PIN hiện tại"</label><input class="input" type="password" required prop:value=move || old_pin.get() on:input=move |e| old_pin.set(event_target_value(&e)) /></div>
                <div class="field"><label>"PIN mới"</label><input class="input" type="password" required minlength="4" prop:value=move || new_pin.get() on:input=move |e| new_pin.set(event_target_value(&e)) /></div>
                <div class="field"><label>"Xác nhận PIN mới"</label><input class="input" type="password" required minlength="4" prop:value=move || confirm.get() on:input=move |e| confirm.set(event_target_value(&e)) /></div>
                <Show when=move || err.get().is_some()>
                    <div class="err-banner">{move || err.get().unwrap_or_default()}</div>
                </Show>
                <div class="card-actions" style="justify-content:flex-end">
                    <button type="button" class="btn" on:click=move |_| state.show_change_pin.set(false)>"Hủy"</button>
                    <button type="submit" class="btn btn-primary">"Lưu & Đăng xuất phiên cũ"</button>
                </div>
            </form>
        </div>
    }
}
