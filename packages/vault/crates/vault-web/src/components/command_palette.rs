use crate::actions::logout_now;
use crate::state::{copy_to_clipboard, Page, VaultState};
use leptos::prelude::*;
use vault_core::totp::generate_otp;

#[component]
pub fn CommandPalette(state: VaultState) -> impl IntoView {
    let query = RwSignal::new(String::new());

    let matched = move || {
        let q = query.get().trim().to_lowercase();
        state
            .accounts
            .get()
            .into_iter()
            .filter(|a| q.is_empty() || a.email.to_lowercase().contains(&q) || a.tags.iter().any(|t| t.to_lowercase().contains(&q)))
            .take(8)
            .collect::<Vec<_>>()
    };

    view! {
        <div class="modal-backdrop" on:click=move |_| state.show_palette.set(false)>
            <div class="modal-box glass-strong" style="max-width:520px" on:click=|ev| ev.stop_propagation()>
                <input class="input" placeholder="Gõ email hoặc lệnh nhanh..." autofocus
                    prop:value=move || query.get()
                    on:input=move |e| query.set(event_target_value(&e)) />
                <div style="display:flex;flex-wrap:wrap;gap:6px">
                    <button class="btn btn-sm" on:click=move |_| { state.show_add_edit.set(Some(None)); state.show_palette.set(false); }>"+ Thêm tài khoản"</button>
                    <button class="btn btn-sm" on:click=move |_| { state.page.set(Page::Health); state.show_palette.set(false); }>"Sức khỏe bảo mật"</button>
                    <button class="btn btn-sm" on:click=move |_| { state.page.set(Page::Duplicates); state.show_palette.set(false); }>"Kiểm tra trùng"</button>
                    <button class="btn btn-sm" on:click=move |_| { state.show_export.set(true); state.show_palette.set(false); }>"Xuất dữ liệu"</button>
                    <button class="btn btn-sm btn-danger" on:click=move |_| { logout_now(state); state.show_palette.set(false); }>"Khóa kho"</button>
                </div>
                <div style="display:flex;flex-direction:column;gap:6px">
                    <Show when=move || matched().is_empty()>
                        <div class="empty-state" style="padding:18px">"Không tìm thấy tài khoản phù hợp."</div>
                    </Show>
                    <For each=matched key=|a| a.id.clone() let:acc>
                        {
                            let sec = acc.clean_secret.clone();
                            let has_sec = !sec.trim().is_empty();
                            let cfg = acc.otp.clone();
                            let email = acc.email.clone();
                            view! {
                                <button class="nav-item" on:click=move |_| {
                                    if has_sec {
                                        if let Ok(t) = generate_otp(&sec, &cfg, state.now_sec.get_untracked()) {
                                            copy_to_clipboard(t.code, state, &format!("2FA {email}"), true);
                                        }
                                    } else {
                                        copy_to_clipboard(email.clone(), state, "email", false);
                                    }
                                    state.show_palette.set(false);
                                }>
                                    <span>{acc.email.clone()}</span>
                                    <span class={if has_sec { "pill pill-info" } else { "pill" }}>
                                        {if has_sec { "Chép 2FA" } else { "Chép Email" }}
                                    </span>
                                </button>
                            }
                        }
                    </For>
                </div>
            </div>
        </div>
    }
}
