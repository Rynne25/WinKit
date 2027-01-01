use crate::actions::refresh_vault;
use crate::api::client::send_json;
use crate::state::{copy_to_clipboard, VaultState};
use leptos::prelude::*;
use vault_core::models::{AccountRecord, AccountUpsertRequest, BackupCode};
use vault_core::totp::parse_backup_codes_text;

#[component]
pub fn BackupModal(acc: AccountRecord, state: VaultState) -> impl IntoView {
    let codes = RwSignal::new(acc.backup_codes.clone());
    let new_text = RwSignal::new(String::new());
    let acc_id = acc.id.clone();
    let email = acc.email.clone();
    let save_codes = Callback::new(move |next: Vec<BackupCode>| {
        let id = acc_id.clone();
        let em = email.clone();
        let prev = codes.get_untracked();
        codes.set(next.clone());
        wasm_bindgen_futures::spawn_local(async move {
            let req = AccountUpsertRequest {
                email: em,
                backup_codes: Some(next),
                ..Default::default()
            };
            match send_json::<_, serde_json::Value>("PUT", &format!("/api/accounts/{id}"), &req).await {
                Ok(_) => refresh_vault(state),
                Err(e) => {
                    codes.set(prev);
                    state.notify(e, true);
                }
            }
        });
    });

    let save_new = move |_| {
        let parsed = parse_backup_codes_text(&new_text.get());
        if parsed.is_empty() {
            state.notify("Không tìm thấy mã dự phòng hợp lệ (ít nhất 6 ký tự chữ/số, ví dụ 3318 4109 hoặc 511c0-4b3bf)", true);
            return;
        }
        save_codes.run(parsed);
        new_text.set(String::new());
        state.notify("Đã cập nhật mã dự phòng", false);
    };

    let each_codes = move || {
        codes
            .get()
            .into_iter()
            .enumerate()
            .collect::<Vec<(usize, BackupCode)>>()
    };

    let copy_unused = move |_| {
        let txt = codes
            .get()
            .into_iter()
            .filter(|b| !b.used)
            .map(|b| b.code)
            .collect::<Vec<_>>()
            .join("\n");
        if txt.is_empty() {
            state.notify("Không còn mã khả dụng", true);
        } else {
            copy_to_clipboard(txt, state, "tất cả mã chưa dùng", true);
        }
    };

    view! {
        <div class="modal-backdrop" on:click=move |_| state.show_backup.set(None)>
            <div class="modal-box glass-strong" on:click=|ev| ev.stop_propagation()>
                <div class="card-head">
                    <div>
                        <h2 style="margin:0">"Mã dự phòng"</h2>
                        <div style="font-size:12px;color:var(--text-muted)">{acc.email.clone()}</div>
                    </div>
                    <button class="btn btn-sm" on:click=move |_| state.show_backup.set(None)>"✕"</button>
                </div>
                <div class="card-head">
                    <span class="pill pill-info">{move || {
                        let list = codes.get();
                        let left = list.iter().filter(|b| !b.used).count();
                        format!("{left}/{} mã khả dụng", list.len())
                    }}</span>
                    <button class="btn btn-sm btn-primary" on:click=copy_unused>"Chép tất cả chưa dùng"</button>
                </div>
                <div class="backup-grid">
                    <For each=each_codes key=|(i, b)| format!("{i}-{}-{}", b.code, b.used) let:pair>
                        {
                            let (idx, item) = pair;
                            let code_copy = item.code.replace(' ', "");
                            let code_label = item.code.clone();
                            let used = item.used;
                            view! {
                                <div class=if used { "backup-chip used" } else { "backup-chip" }
                                    on:click=move |_| copy_to_clipboard(code_copy.clone(), state, &code_label, true)>
                                    <span class="sensitive">{item.code}</span>
                                    <button class="btn btn-sm" on:click=move |ev| {
                                        ev.stop_propagation();
                                        let mut list = codes.get();
                                        if let Some(el) = list.get_mut(idx) {
                                            el.used = !el.used;
                                        }
                                        save_codes.run(list);
                                    }>{if used { "Khôi phục" } else { "Đã dùng" }}</button>
                                </div>
                            }
                        }
                    </For>
                </div>
                <div class="field">
                    <label>"Dán bộ mã dự phòng mới (8 số Google hoặc mã chữ-số GitHub/Discord)"</label>
                    <textarea class="textarea" rows="3" style="font-family:var(--font-mono)"
                        placeholder="3318 4109&#10;511c0-4b3bf&#10;c7070-bfea0"
                        prop:value=move || new_text.get()
                        on:input=move |e| new_text.set(event_target_value(&e)) />
                </div>
                <div class="card-actions" style="justify-content:flex-end">
                    <button class="btn btn-info" on:click=save_new>"Cập nhật mã"</button>
                    <button class="btn" on:click=move |_| state.show_backup.set(None)>"Đóng"</button>
                </div>
            </div>
        </div>
    }
}
