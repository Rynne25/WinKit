use crate::actions::{refresh_trash, refresh_vault};
use crate::api::client::{delete_no_body, send_json};
use crate::state::{Page, VaultState};
use leptos::prelude::*;
use vault_core::models::SpaceInput;

#[component]
pub fn Sidebar(state: VaultState) -> impl IntoView {
    let new_space_name = RwSignal::new(String::new());

    let add_space = move |ev: web_sys::SubmitEvent| {
        ev.prevent_default();
        let name = new_space_name.get().trim().to_string();
        if name.is_empty() {
            return;
        }
        new_space_name.set(String::new());
        wasm_bindgen_futures::spawn_local(async move {
            let input = SpaceInput {
                name,
                icon: "folder".into(),
                color: "#9156ff".into(),
                sort_order: 0,
            };
            match send_json::<_, serde_json::Value>("POST", "/api/spaces", &input).await {
                Ok(_) => {
                    refresh_vault(state);
                    state.notify("Đã tạo nhóm mới", false);
                }
                Err(e) => state.notify(e, true),
            }
        });
    };

    view! {
        <aside class="sidebar glass-panel">
            <div class="sidebar-top-row">
                <span class="nav-section-label" style="padding:2px 6px">"Kho bảo mật"</span>
                <button
                    type="button"
                    class="icon-btn-sm"
                    title=move || if state.sidebar_collapsed.get() { "Mở rộng thanh bên" } else { "Thu gọn thanh bên" }
                    aria-label=move || if state.sidebar_collapsed.get() { "Mở rộng thanh bên" } else { "Thu gọn thanh bên" }
                    on:click=move |_| state.toggle_sidebar()
                >
                    {move || if state.sidebar_collapsed.get() {
                        view! {
                            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                        }.into_any()
                    } else {
                        view! {
                            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
                        }.into_any()
                    }}
                </button>
            </div>

            <button
                type="button"
                title="Tất cả tài khoản"
                class=move || if state.page.get() == Page::Vault && state.active_space.get().is_none() { "nav-item active" } else { "nav-item" }
                on:click=move |_| { state.active_space.set(None); state.page.set(Page::Vault); }
            >
                <span class="nav-item-label">
                    <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M3 10h18M9 15h6" /></svg>
                    <span class="nav-text">"Tất cả tài khoản"</span>
                </span>
                <span class="pill nav-count tabular">{move || state.accounts.get().len()}</span>
            </button>

            <For each=move || state.spaces.get() key=|s| format!("{}:{}", s.id, s.name) let:sp>
                {
                    let sp_id = sp.id.clone();
                    let sp_id_cmp = sp.id.clone();
                    let sp_id_cnt = sp.id.clone();
                    let sp_id_del = StoredValue::new(sp.id.clone());
                    let sp_name = sp.name.clone();
                    let sp_title = sp.name.clone();
                    let sp_color = if sp.color.trim().is_empty() { "#9156ff".to_string() } else { sp.color.clone() };
                    let sp_name_del = StoredValue::new(sp.name.clone());
                    let on_del_space = move |ev: web_sys::MouseEvent| {
                        ev.stop_propagation();
                        let msg = format!("Xóa nhóm \"{}\"? Các tài khoản bên trong sẽ chuyển về không phân nhóm.", sp_name_del.get_value());
                        let ok = web_sys::window()
                            .and_then(|w| w.confirm_with_message(&msg).ok())
                            .unwrap_or(false);
                        if !ok {
                            return;
                        }
                        let id = sp_id_del.get_value();
                        wasm_bindgen_futures::spawn_local(async move {
                            if delete_no_body::<serde_json::Value>(&format!("/api/spaces/{id}")).await.is_ok() {
                                if state.active_space.get_untracked().as_deref() == Some(id.as_str()) {
                                    state.active_space.set(None);
                                }
                                refresh_vault(state);
                                state.notify("Đã xóa nhóm", false);
                            }
                        });
                    };
                    view! {
                        <div class="space-row">
                            <button
                                type="button"
                                title=sp_title
                                class=move || if state.page.get() == Page::Vault && state.active_space.get().as_deref() == Some(sp_id_cmp.as_str()) { "nav-item active" } else { "nav-item" }
                                on:click=move |_| { state.active_space.set(Some(sp_id.clone())); state.page.set(Page::Vault); }
                            >
                                <span class="nav-item-label">
                                    <span class="space-dot" style=format!("background:{sp_color}")></span>
                                    <span class="nav-text">{sp_name}</span>
                                </span>
                                <span class="pill nav-count tabular">{move || state.accounts.get().iter().filter(|a| a.space_id.as_deref() == Some(sp_id_cnt.as_str())).count()}</span>
                            </button>
                            <Show when=move || !state.is_decoy.get()>
                                <button type="button" class="space-del" title="Xóa nhóm" aria-label="Xóa nhóm" on:click=on_del_space>"×"</button>
                            </Show>
                        </div>
                    }
                }
            </For>

            <Show when=move || !state.is_decoy.get()>
                <form class="space-add-form" on:submit=add_space>
                    <input class="input" placeholder="+ Thêm nhóm mới"
                        prop:value=move || new_space_name.get()
                        on:input=move |ev| new_space_name.set(event_target_value(&ev)) />
                </form>

                <div class="nav-section-label">"Quản trị & Bảo mật"</div>
                <button type="button" title="Sức khỏe bảo mật"
                    class=move || if state.page.get() == Page::Health { "nav-item active" } else { "nav-item" }
                    on:click=move |_| state.page.set(Page::Health)>
                    <span class="nav-item-label">
                        <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="M9 12l2 2 4-4" /></svg>
                        <span class="nav-text">"Sức khỏe bảo mật"</span>
                    </span>
                </button>
                <button type="button" title="Kiểm tra trùng"
                    class=move || if state.page.get() == Page::Duplicates { "nav-item active" } else { "nav-item" }
                    on:click=move |_| state.page.set(Page::Duplicates)>
                    <span class="nav-item-label">
                        <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>
                        <span class="nav-text">"Kiểm tra trùng"</span>
                    </span>
                </button>
                <button type="button" title="Thùng rác 30 ngày"
                    class=move || if state.page.get() == Page::Trash { "nav-item active" } else { "nav-item" }
                    on:click=move |_| { refresh_trash(state); state.page.set(Page::Trash); }>
                    <span class="nav-item-label">
                        <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
                        <span class="nav-text">"Thùng rác 30 ngày"</span>
                    </span>
                    <Show when=move || !state.trash_accounts.get().is_empty()>
                        <span class="pill pill-die nav-count tabular">{move || state.trash_accounts.get().len()}</span>
                    </Show>
                </button>
                <button type="button" title="Nhật ký hoạt động"
                    class=move || if state.page.get() == Page::Audit { "nav-item active" } else { "nav-item" }
                    on:click=move |_| state.page.set(Page::Audit)>
                    <span class="nav-item-label">
                        <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h11M9 12h11M9 19h11M4 5h.01M4 12h.01M4 19h.01" /></svg>
                        <span class="nav-text">"Nhật ký hoạt động"</span>
                    </span>
                </button>
                <button type="button" title="Cài đặt & Sao lưu"
                    class=move || if state.page.get() == Page::Settings { "nav-item active" } else { "nav-item" }
                    on:click=move |_| state.page.set(Page::Settings)>
                    <span class="nav-item-label">
                        <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .66.39 1.26 1 1.51.31.13.65.2 1 .2H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
                        <span class="nav-text">"Cài đặt & Sao lưu"</span>
                    </span>
                </button>
            </Show>
        </aside>
    }
}
