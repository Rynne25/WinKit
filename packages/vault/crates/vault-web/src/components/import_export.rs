use crate::actions::refresh_vault;
use crate::api::client::send_json;
use crate::state::{download_text_file, VaultState};
use leptos::prelude::*;
use wasm_bindgen::JsCast;

#[component]
pub fn ImportModal(state: VaultState) -> impl IntoView {
    let text = RwSignal::new(String::new());
    let tags = RwSignal::new(String::new());
    let file_name = RwSignal::new(String::new());
    let replace_all = RwSignal::new(false);

    let on_file = move |ev: web_sys::Event| {
        let Some(input) = ev.target().and_then(|t| t.dyn_into::<web_sys::HtmlInputElement>().ok()) else {
            return;
        };
        let Some(file) = input.files().and_then(|fl| fl.get(0)) else {
            return;
        };
        file_name.set(file.name());
        let reader = web_sys::FileReader::new().ok();
        if let Some(r) = reader {
            let r_clone = r.clone();
            let cb = wasm_bindgen::closure::Closure::<dyn FnMut()>::new(move || {
                if let Ok(val) = r_clone.result() {
                    if let Some(s) = val.as_string() {
                        let cur = text.get();
                        text.set(if cur.trim().is_empty() { s } else { format!("{cur}\n{s}") });
                    }
                }
            });
            r.set_onload(Some(cb.as_ref().unchecked_ref()));
            let _ = r.read_as_text(&file);
            cb.forget();
        }
    };

    let on_submit = move |ev: web_sys::SubmitEvent| {
        ev.prevent_default();
        let body = serde_json::json!({
            "text": text.get(),
            "tags": tags.get().split(',').map(|s| s.trim()).filter(|s| !s.is_empty()).collect::<Vec<_>>(),
            "spaceId": state.active_space.get(),
            "replaceAll": replace_all.get(),
        });
        wasm_bindgen_futures::spawn_local(async move {
            match send_json::<_, serde_json::Value>("POST", "/api/accounts/import", &body).await {
                Ok(v) => {
                    let count = v.get("imported").and_then(|n| n.as_u64()).unwrap_or(0);
                    state.show_import.set(false);
                    refresh_vault(state);
                    state.notify(format!("Đã nhập {count} tài khoản"), false);
                }
                Err(e) => state.notify(e, true),
            }
        });
    };

    view! {
        <div class="modal-backdrop" on:click=move |_| state.show_import.set(false)>
            <form class="modal-box glass-strong" on:click=|ev| ev.stop_propagation() on:submit=on_submit>
                <div class="card-head">
                    <h2 style="margin:0">"Nhập dữ liệu & Google Authenticator"</h2>
                    <button type="button" class="btn btn-sm" on:click=move |_| state.show_import.set(false)>"✕"</button>
                </div>
                <div class="dropzone">
                    <input type="file" accept=".txt,.csv,text/plain" on:change=on_file />
                    <strong>"Nhấp chọn file .txt hoặc kéo thả vào đây"</strong>
                    <span style="font-size:12px;color:var(--text-muted)">"Hỗ trợ email|pass|2fa, otpauth:// hoặc otpauth-migration://"</span>
                    <Show when=move || !file_name.get().is_empty()>
                        <span class="pill pill-info">{move || file_name.get()}</span>
                    </Show>
                </div>
                <div class="field">
                    <label>"Hoặc dán danh sách trực tiếp"</label>
                    <textarea class="textarea" rows="6" style="font-family:var(--font-mono)"
                        prop:value=move || text.get() on:input=move |e| text.set(event_target_value(&e)) />
                </div>
                <div class="field">
                    <label>"Gắn thẻ mặc định"</label>
                    <input class="input" prop:value=move || tags.get() on:input=move |e| tags.set(event_target_value(&e)) />
                </div>
                <label style="display:flex;align-items:center;gap:8px;font-size:12.5px">
                    <input type="checkbox" prop:checked=move || replace_all.get()
                        on:change=move |e| replace_all.set(event_target_checked(&e)) />
                    "Thay thế toàn bộ (tự chụp bản sao lưu trước khi chuyển dữ liệu cũ vào Thùng rác)"
                </label>
                <div class="card-actions" style="justify-content:flex-end">
                    <button type="button" class="btn" on:click=move |_| state.show_import.set(false)>"Hủy"</button>
                    <button type="submit" class="btn btn-primary">"Thực hiện nhập"</button>
                </div>
            </form>
        </div>
    }
}

#[component]
pub fn ExportModal(state: VaultState) -> impl IntoView {
    let format = RwSignal::new("txt".to_string());
    let template = RwSignal::new("{email}|{password}|{secret}".to_string());
    let passphrase = RwSignal::new(String::new());
    let preview = RwSignal::new(String::new());

    let run_export = move |_| {
        let fmt = format.get();
        let body = serde_json::json!({
            "format": fmt,
            "template": template.get(),
            "passphrase": passphrase.get(),
            "ids": state.selected_ids.get(),
        });
        wasm_bindgen_futures::spawn_local(async move {
            match send_json::<_, serde_json::Value>("POST", "/api/accounts/export", &body).await {
                Ok(v) => {
                    let content = v.get("content").and_then(|s| s.as_str()).unwrap_or("").to_string();
                    preview.set(content.clone());
                    let ext = match fmt.as_str() {
                        "csv" => "csv",
                        "json" => "json",
                        "encrypted" => "vault.enc",
                        _ => "txt",
                    };
                    download_text_file(&format!("mailvault-export.{ext}"), &content, "text/plain;charset=utf-8");
                    state.notify("Đã xuất dữ liệu", false);
                }
                Err(e) => state.notify(e, true),
            }
        });
    };

    view! {
        <div class="modal-backdrop" on:click=move |_| state.show_export.set(false)>
            <div class="modal-box glass-strong" on:click=|ev| ev.stop_propagation()>
                <div class="card-head">
                    <h2 style="margin:0">"Xuất & Mã hóa sao lưu"</h2>
                    <button class="btn btn-sm" on:click=move |_| state.show_export.set(false)>"✕"</button>
                </div>
                <div class="field">
                    <label>"Định dạng xuất"</label>
                    <select class="select" prop:value=move || format.get() on:change=move |e| format.set(event_target_value(&e))>
                        <option value="txt">"TXT theo mẫu tùy biến"</option>
                        <option value="csv">"CSV (Excel)"</option>
                        <option value="json">"JSON đầy đủ"</option>
                        <option value="migration">"Google Authenticator (otpauth-migration://)"</option>
                        <option value="encrypted">"Sao lưu mã hóa AES-256-GCM (.vault.enc)"</option>
                    </select>
                </div>
                <Show when=move || format.get() == "txt">
                    <div class="field">
                        <label>"Mẫu (hỗ trợ {email}, {password}, {secret}, {status}, {tags}, {note}, {backup_codes})"</label>
                        <input class="input" style="font-family:var(--font-mono)"
                            prop:value=move || template.get() on:input=move |e| template.set(event_target_value(&e)) />
                    </div>
                </Show>
                <Show when=move || format.get() == "encrypted">
                    <div class="field">
                        <label>"Mật khẩu mã hóa file sao lưu (tối thiểu 6 ký tự)"</label>
                        <input class="input" type="password"
                            prop:value=move || passphrase.get() on:input=move |e| passphrase.set(event_target_value(&e)) />
                    </div>
                </Show>
                <Show when=move || !preview.get().is_empty()>
                    <textarea class="textarea" rows="5" style="font-family:var(--font-mono)" readonly prop:value=move || preview.get() />
                </Show>
                <div class="card-actions" style="justify-content:flex-end">
                    <button class="btn" on:click=move |_| state.show_export.set(false)>"Đóng"</button>
                    <button class="btn btn-primary" on:click=run_export>"Tạo & Tải về"</button>
                </div>
            </div>
        </div>
    }
}
