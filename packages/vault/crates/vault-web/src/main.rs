mod actions;
mod api;
mod components;
mod pages;
mod state;

use actions::{logout_now, refresh_vault};
use api::client::get_json;
use components::account_form::AccountFormModal;
use components::backup_modal::BackupModal;
use components::command_palette::CommandPalette;
use components::import_export::{ExportModal, ImportModal};
use components::modals::{ChangePinModal, QrModal, ShareModal};
use components::sidebar::Sidebar;
use components::topbar::Topbar;
use leptos::prelude::*;
use pages::admin_pages::{AuditPage, DuplicatesPage, HealthPage, TrashPage};
use pages::login::LoginPage;
use pages::settings::SettingsPage;
use pages::share_view::ShareView;
use pages::vault::VaultPage;
use state::{Page, VaultState};
use vault_core::models::AuthStatusResponse;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::JsCast;

#[component]
pub fn App() -> impl IntoView {
    let state = VaultState::new();
    if let Some(s) = web_sys::window().and_then(|w| w.local_storage().ok().flatten()) {
        let _ = s.remove_item("mv_theme");
    }

    let share_token = web_sys::window()
        .and_then(|w| w.location().hash().ok())
        .and_then(|h| h.strip_prefix("#share=").map(|s| s.to_string()));
    if let Some(tok) = share_token {
        return view! { <ShareView token=tok /> }.into_any();
    }

    // Boot auth check
    wasm_bindgen_futures::spawn_local(async move {
        if let Ok(st) = get_json::<AuthStatusResponse>("/api/auth/status").await {
            state.time_offset_ms.set(st.server_time - (js_sys::Date::now() as i64));
            state.is_decoy.set(st.is_decoy);
            state.authenticated.set(st.authenticated);
            if st.authenticated {
                refresh_vault(state);
            }
        }
        state.checking_auth.set(false);
    });

    // 500ms clock & idle auto-lock ticker
    let tick = Closure::<dyn FnMut()>::new(move || {
        let now_ms = js_sys::Date::now() + state.time_offset_ms.get_untracked() as f64;
        state.now_sec.set((now_ms / 1000.0) as u64);
        if state.authenticated.get_untracked() {
            let max_idle_ms = state.prefs.get_untracked().auto_lock_minutes as f64 * 60_000.0;
            if max_idle_ms > 0.0 && (js_sys::Date::now() - state.last_activity_ms.get_untracked()) > max_idle_ms {
                logout_now(state);
                state.notify("Đã tự khóa do không thao tác", false);
            }
        }
    });
    if let Some(w) = web_sys::window() {
        let _ = w.set_interval_with_callback_and_timeout_and_arguments_0(tick.as_ref().unchecked_ref(), 500);
    }
    tick.forget();

    // Global keyboard shortcut: Ctrl+K / Escape
    if let Some(doc) = web_sys::window().and_then(|w| w.document()) {
        let kb = Closure::<dyn FnMut(web_sys::KeyboardEvent)>::new(move |ev: web_sys::KeyboardEvent| {
            state.last_activity_ms.set(js_sys::Date::now());
            if (ev.ctrl_key() || ev.meta_key()) && ev.key().eq_ignore_ascii_case("k") {
                if state.authenticated.get_untracked() {
                    ev.prevent_default();
                    state.show_palette.set(!state.show_palette.get_untracked());
                }
            } else if ev.key() == "Escape" {
                state.show_palette.set(false);
                state.show_add_edit.set(None);
                state.show_backup.set(None);
                state.show_qr.set(None);
                state.show_share.set(None);
                state.show_import.set(false);
                state.show_export.set(false);
                state.show_change_pin.set(false);
            }
        });
        let _ = doc.add_event_listener_with_callback("keydown", kb.as_ref().unchecked_ref());
        kb.forget();
    }

    view! {
        <div class=move || if state.privacy_blur.get() { "privacy-blur" } else { "" }
            on:mousemove=move |_| state.last_activity_ms.set(js_sys::Date::now())>
            <Show when=move || !state.checking_auth.get() fallback=|| view! {
                <div class="login-screen"><div class="glass-panel" style="padding:24px">"Đang khởi tạo kho..."</div></div>
            }>
                <Show when=move || state.authenticated.get() fallback=move || view! { <LoginPage state=state /> }>
                    <div class="app-shell">
                        <Topbar state=state />
                        <div class=move || if state.sidebar_collapsed.get() { "workspace rail-collapsed" } else { "workspace" }>
                            <Sidebar state=state />
                            {move || match state.page.get() {
                                Page::Vault => view! { <VaultPage state=state /> }.into_any(),
                                Page::Health => view! { <HealthPage state=state /> }.into_any(),
                                Page::Duplicates => view! { <DuplicatesPage state=state /> }.into_any(),
                                Page::Trash => view! { <TrashPage state=state /> }.into_any(),
                                Page::Audit => view! { <AuditPage state=state /> }.into_any(),
                                Page::Settings => view! { <SettingsPage state=state /> }.into_any(),
                            }}
                        </div>
                    </div>

                    {move || state.show_add_edit.get().map(|ed| view! { <AccountFormModal editing=ed state=state /> })}
                    {move || state.show_backup.get().map(|acc| view! { <BackupModal acc=acc state=state /> })}
                    {move || state.show_qr.get().map(|acc| view! { <QrModal acc=acc state=state /> })}
                    {move || state.show_share.get().map(|acc| view! { <ShareModal acc=acc state=state /> })}
                    <Show when=move || state.show_import.get()><ImportModal state=state /></Show>
                    <Show when=move || state.show_export.get()><ExportModal state=state /></Show>
                    <Show when=move || state.show_change_pin.get()><ChangePinModal state=state /></Show>
                    <Show when=move || state.show_palette.get()><CommandPalette state=state /></Show>
                </Show>
            </Show>

            <Show when=move || state.toast.get().is_some()>
                {move || state.toast.get().map(|(msg, is_err)| view! {
                    <div class=if is_err { "toast err" } else { "toast" }>{msg}</div>
                })}
            </Show>
        </div>
    }.into_any()
}

fn main() {
    console_error_panic_hook::set_once();
    leptos::mount::mount_to_body(App);
}
