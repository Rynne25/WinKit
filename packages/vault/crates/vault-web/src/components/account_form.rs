use crate::actions::refresh_vault;
use crate::api::client::send_json;
use crate::state::VaultState;
use leptos::prelude::*;
use vault_core::models::{
    AccountRecord, AccountStatus, AccountUpsertRequest, OtpAlgorithm, OtpConfig, ServiceType,
};
use vault_core::security::{estimate_password_strength, generate_password_from_entropy, PasswordOptions};

#[component]
pub fn AccountFormModal(editing: Option<AccountRecord>, state: VaultState) -> impl IntoView {
    let is_edit = editing.is_some();
    let edit_id = editing.as_ref().map(|a| a.id.clone());
    let email = RwSignal::new(editing.as_ref().map(|a| a.email.clone()).unwrap_or_default());
    let password = RwSignal::new(editing.as_ref().map(|a| a.password.clone()).unwrap_or_default());
    let secret = RwSignal::new(editing.as_ref().map(|a| a.secret.clone()).unwrap_or_default());
    let note = RwSignal::new(editing.as_ref().map(|a| a.note.clone()).unwrap_or_default());
    let recovery_email = RwSignal::new(editing.as_ref().map(|a| a.recovery_email.clone()).unwrap_or_default());
    let recovery_phone = RwSignal::new(editing.as_ref().map(|a| a.recovery_phone.clone()).unwrap_or_default());
    let tags = RwSignal::new(editing.as_ref().map(|a| a.tags.join(", ")).unwrap_or_default());
    let source = RwSignal::new(editing.as_ref().map(|a| a.source.clone()).unwrap_or_default());
    let proxy_hint = RwSignal::new(editing.as_ref().map(|a| a.proxy_hint.clone()).unwrap_or_default());
    let service = RwSignal::new(editing.as_ref().map(|a| a.service_type.as_str().to_string()).unwrap_or_else(|| "google".into()));
    let status = RwSignal::new(editing.as_ref().map(|a| a.status.as_str().to_string()).unwrap_or_else(|| "live".into()));
    let space_id = RwSignal::new(editing.as_ref().and_then(|a| a.space_id.clone()).unwrap_or_default());
    let alg = RwSignal::new(editing.as_ref().map(|a| a.otp.algorithm.as_str().to_string()).unwrap_or_else(|| "SHA1".into()));
    let digits = RwSignal::new(editing.as_ref().map(|a| a.otp.digits.to_string()).unwrap_or_else(|| "6".into()));
    let period = RwSignal::new(editing.as_ref().map(|a| a.otp.period.to_string()).unwrap_or_else(|| "30".into()));
    let err = RwSignal::new(Option::<String>::None);

    let gen_pass = move |_| {
        let mut buf = [0u8; 24];
        if let Some(c) = web_sys::window().and_then(|w| w.crypto().ok()) {
            let _ = c.get_random_values_with_u8_array(&mut buf);
        }
        if let Ok(pw) = generate_password_from_entropy(&PasswordOptions::default(), &buf) {
            password.set(pw);
        }
    };

    let on_submit = move |ev: web_sys::SubmitEvent| {
        ev.prevent_default();
        let tag_vec: Vec<String> = tags
            .get()
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        let sid = space_id.get();
        let req = AccountUpsertRequest {
            email: email.get(),
            password: Some(password.get()),
            secret: Some(secret.get()),
            note: Some(note.get()),
            recovery_email: Some(recovery_email.get()),
            recovery_phone: Some(recovery_phone.get()),
            source: Some(source.get()),
            proxy_hint: Some(proxy_hint.get()),
            tags: Some(tag_vec),
            space_id: Some(sid),
            service_type: Some(ServiceType::from_lossy(&service.get())),
            status: Some(AccountStatus::from_lossy(&status.get())),
            otp: Some(OtpConfig {
                algorithm: OtpAlgorithm::from_lossy(&alg.get()),
                digits: digits.get().parse().unwrap_or(6),
                period: period.get().parse().unwrap_or(30),
                ..Default::default()
            }),
            ..Default::default()
        };
        let id_opt = edit_id.clone();
        wasm_bindgen_futures::spawn_local(async move {
            let res = if let Some(id) = id_opt {
                send_json::<_, serde_json::Value>("PUT", &format!("/api/accounts/{id}"), &req).await
            } else {
                send_json::<_, serde_json::Value>("POST", "/api/accounts", &req).await
            };
            match res {
                Ok(_) => {
                    state.show_add_edit.set(None);
                    refresh_vault(state);
                    state.notify(if is_edit { "Đã cập nhật tài khoản" } else { "Đã thêm tài khoản" }, false);
                }
                Err(e) => err.set(Some(e)),
            }
        });
    };

    view! {
        <div class="modal-backdrop" on:click=move |_| state.show_add_edit.set(None)>
            <form class="modal-box glass-strong" on:click=|ev| ev.stop_propagation() on:submit=on_submit>
                <div class="card-head">
                    <h2 style="margin:0">{if is_edit { "Sửa tài khoản" } else { "Thêm tài khoản mới" }}</h2>
                    <button type="button" class="btn btn-sm" on:click=move |_| state.show_add_edit.set(None)>"✕"</button>
                </div>
                <div class="field-grid">
                    <div class="field">
                        <label>"Email / Tài khoản"</label>
                        <input class="input" required prop:value=move || email.get() on:input=move |e| email.set(event_target_value(&e)) />
                    </div>
                    <div class="field">
                        <label>"Dịch vụ"</label>
                        <select class="select" prop:value=move || service.get() on:change=move |e| service.set(event_target_value(&e))>
                            <option value="google">"Google / Gmail"</option>
                            <option value="roblox">"Roblox"</option>
                            <option value="discord">"Discord"</option>
                            <option value="github">"GitHub"</option>
                            <option value="facebook">"Facebook"</option>
                            <option value="steam">"Steam"</option>
                            <option value="bank">"Ngân hàng"</option>
                            <option value="custom">"Khác"</option>
                        </select>
                    </div>
                </div>
                <div class="field">
                    <label>{move || format!("Mật khẩu (Độ mạnh: {}/100)", estimate_password_strength(&password.get()))}</label>
                    <div style="display:flex;gap:8px">
                        <input class="input" prop:value=move || password.get() on:input=move |e| password.set(event_target_value(&e)) />
                        <button type="button" class="btn btn-info" on:click=gen_pass>"Sinh mạnh"</button>
                    </div>
                </div>
                <div class="field">
                    <label>"Mã bí mật 2FA (Base32)"</label>
                    <input class="input" style="font-family:var(--font-mono)" prop:value=move || secret.get() on:input=move |e| secret.set(event_target_value(&e)) />
                </div>
                <div class="field-grid">
                    <div class="field">
                        <label>"Thuật toán OTP"</label>
                        <select class="select" prop:value=move || alg.get() on:change=move |e| alg.set(event_target_value(&e))>
                            <option value="SHA1">"SHA-1"</option>
                            <option value="SHA256">"SHA-256"</option>
                            <option value="SHA512">"SHA-512"</option>
                        </select>
                    </div>
                    <div class="field">
                        <label>"Số chữ số / Chu kỳ"</label>
                        <div style="display:flex;gap:6px">
                            <select class="select" prop:value=move || digits.get() on:change=move |e| digits.set(event_target_value(&e))>
                                <option value="6">"6 số"</option>
                                <option value="8">"8 số"</option>
                            </select>
                            <select class="select" prop:value=move || period.get() on:change=move |e| period.set(event_target_value(&e))>
                                <option value="30">"30s"</option>
                                <option value="60">"60s"</option>
                            </select>
                        </div>
                    </div>
                </div>
                <div class="field-grid">
                    <div class="field">
                        <label>"Email khôi phục"</label>
                        <input class="input" prop:value=move || recovery_email.get() on:input=move |e| recovery_email.set(event_target_value(&e)) />
                    </div>
                    <div class="field">
                        <label>"SĐT khôi phục"</label>
                        <input class="input" prop:value=move || recovery_phone.get() on:input=move |e| recovery_phone.set(event_target_value(&e)) />
                    </div>
                    <div class="field">
                        <label>"Nguồn tạo/mua"</label>
                        <input class="input" prop:value=move || source.get() on:input=move |e| source.set(event_target_value(&e)) />
                    </div>
                    <div class="field">
                        <label>"Proxy / Thiết bị"</label>
                        <input class="input" prop:value=move || proxy_hint.get() on:input=move |e| proxy_hint.set(event_target_value(&e)) />
                    </div>
                    <div class="field">
                        <label>"Trạng thái"</label>
                        <select class="select" prop:value=move || status.get() on:change=move |e| status.set(event_target_value(&e))>
                            <option value="live">"Hoạt động"</option>
                            <option value="check">"Cần kiểm tra"</option>
                            <option value="die">"Lỗi"</option>
                        </select>
                    </div>
                    <div class="field">
                        <label>"Nhóm"</label>
                        <select class="select" prop:value=move || space_id.get() on:change=move |e| space_id.set(event_target_value(&e))>
                            <option value="">"Không phân nhóm"</option>
                            <For each=move || state.spaces.get() key=|s| s.id.clone() let:s>
                                <option value=s.id.clone()>{s.name.clone()}</option>
                            </For>
                        </select>
                    </div>
                </div>
                <div class="field">
                    <label>"Thẻ (cách nhau bởi dấu phẩy)"</label>
                    <input class="input" prop:value=move || tags.get() on:input=move |e| tags.set(event_target_value(&e)) />
                </div>
                <div class="field">
                    <label>"Ghi chú"</label>
                    <textarea class="textarea" rows="3" prop:value=move || note.get() on:input=move |e| note.set(event_target_value(&e)) />
                </div>
                <Show when=move || err.get().is_some()>
                    <div class="err-banner">{move || err.get().unwrap_or_default()}</div>
                </Show>
                <div class="card-actions" style="justify-content:flex-end">
                    <button type="button" class="btn" on:click=move |_| state.show_add_edit.set(None)>"Hủy"</button>
                    <button type="submit" class="btn btn-primary">"Lưu tài khoản"</button>
                </div>
            </form>
        </div>
    }
}
