use leptos::prelude::*;
use vault_core::models::{AccountRecord, SecurityPrefs, Space};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Page {
    Vault,
    Health,
    Duplicates,
    Trash,
    Audit,
    Settings,
}

#[derive(Clone, Copy)]
pub struct VaultState {
    pub authenticated: RwSignal<bool>,
    pub checking_auth: RwSignal<bool>,
    pub is_decoy: RwSignal<bool>,
    pub page: RwSignal<Page>,
    pub accounts: RwSignal<Vec<AccountRecord>>,
    pub trash_accounts: RwSignal<Vec<AccountRecord>>,
    pub spaces: RwSignal<Vec<Space>>,
    pub active_space: RwSignal<Option<String>>,
    pub search: RwSignal<String>,
    pub filter_status: RwSignal<String>,
    pub view_mode: RwSignal<String>,
    pub sidebar_collapsed: RwSignal<bool>,
    pub privacy_blur: RwSignal<bool>,
    pub prefs: RwSignal<SecurityPrefs>,
    pub selected_ids: RwSignal<Vec<String>>,
    pub now_sec: RwSignal<u64>,
    pub time_offset_ms: RwSignal<i64>,
    pub toast: RwSignal<Option<(String, bool)>>,
    pub show_add_edit: RwSignal<Option<Option<AccountRecord>>>,
    pub show_backup: RwSignal<Option<AccountRecord>>,
    pub show_qr: RwSignal<Option<AccountRecord>>,
    pub show_share: RwSignal<Option<AccountRecord>>,
    pub show_import: RwSignal<bool>,
    pub show_export: RwSignal<bool>,
    pub show_change_pin: RwSignal<bool>,
    pub show_palette: RwSignal<bool>,
    pub last_activity_ms: RwSignal<f64>,
}

impl VaultState {
    pub fn new() -> Self {
        let storage = web_sys::window().and_then(|w| w.local_storage().ok().flatten());
        let saved_view = storage
            .as_ref()
            .and_then(|s| s.get_item("mv_view").ok().flatten())
            .unwrap_or_else(|| "grid".into());
        let saved_collapsed = storage
            .as_ref()
            .and_then(|s| s.get_item("mv_rail_collapsed").ok().flatten())
            .map(|v| v == "1")
            .unwrap_or(false);

        Self {
            authenticated: RwSignal::new(false),
            checking_auth: RwSignal::new(true),
            is_decoy: RwSignal::new(false),
            page: RwSignal::new(Page::Vault),
            accounts: RwSignal::new(Vec::new()),
            trash_accounts: RwSignal::new(Vec::new()),
            spaces: RwSignal::new(Vec::new()),
            active_space: RwSignal::new(None),
            search: RwSignal::new(String::new()),
            filter_status: RwSignal::new("all".into()),
            view_mode: RwSignal::new(saved_view),
            sidebar_collapsed: RwSignal::new(saved_collapsed),
            privacy_blur: RwSignal::new(false),
            prefs: RwSignal::new(SecurityPrefs::default()),
            selected_ids: RwSignal::new(Vec::new()),
            now_sec: RwSignal::new((js_sys::Date::now() / 1000.0) as u64),
            time_offset_ms: RwSignal::new(0),
            toast: RwSignal::new(None),
            show_add_edit: RwSignal::new(None),
            show_backup: RwSignal::new(None),
            show_qr: RwSignal::new(None),
            show_share: RwSignal::new(None),
            show_import: RwSignal::new(false),
            show_export: RwSignal::new(false),
            show_change_pin: RwSignal::new(false),
            show_palette: RwSignal::new(false),
            last_activity_ms: RwSignal::new(js_sys::Date::now()),
        }
    }

    pub fn notify(&self, msg: impl Into<String>, is_err: bool) {
        let m = msg.into();
        self.toast.set(Some((m, is_err)));
        let toast_sig = self.toast;
        gloo_timers::callback::Timeout::new(2600, move || {
            toast_sig.set(None);
        })
        .forget();
    }

    pub fn toggle_sidebar(&self) {
        let next = !self.sidebar_collapsed.get_untracked();
        self.sidebar_collapsed.set(next);
        if let Some(s) = web_sys::window().and_then(|w| w.local_storage().ok().flatten()) {
            let _ = s.set_item("mv_rail_collapsed", if next { "1" } else { "0" });
        }
    }

    pub fn set_view_mode(&self, next: &str) {
        self.view_mode.set(next.to_string());
        if let Some(s) = web_sys::window().and_then(|w| w.local_storage().ok().flatten()) {
            let _ = s.set_item("mv_view", next);
        }
    }
}

pub fn copy_to_clipboard(text: String, state: VaultState, label: &str, sensitive: bool) {
    let label_owned = label.to_string();
    let clear_secs = state.prefs.get_untracked().clipboard_clear_seconds;
    wasm_bindgen_futures::spawn_local(async move {
        if let Some(win) = web_sys::window() {
            let clip = win.navigator().clipboard();
            let promise = clip.write_text(&text);
            let _ = wasm_bindgen_futures::JsFuture::from(promise).await;
            state.notify(format!("Đã copy {label_owned}"), false);
            if sensitive && clear_secs > 0 {
                gloo_timers::callback::Timeout::new(clear_secs * 1000, move || {
                    if let Some(w) = web_sys::window() {
                        let _ = w.navigator().clipboard().write_text("");
                    }
                })
                .forget();
            }
        }
    });
}

pub fn download_text_file(filename: &str, content: &str, mime: &str) {
    let parts = js_sys::Array::new();
    parts.push(&wasm_bindgen::JsValue::from_str(content));
    let opts = web_sys::BlobPropertyBag::new();
    opts.set_type(mime);
    if let Ok(blob) = web_sys::Blob::new_with_str_sequence_and_options(&parts, &opts) {
        if let Ok(url) = web_sys::Url::create_object_url_with_blob(&blob) {
            if let Some(doc) = web_sys::window().and_then(|w| w.document()) {
                if let Ok(el) = doc.create_element("a") {
                    let _ = el.set_attribute("href", &url);
                    let _ = el.set_attribute("download", filename);
                    if let Some(html) = wasm_bindgen::JsCast::dyn_ref::<web_sys::HtmlElement>(&el) {
                        html.click();
                    }
                }
            }
            let _ = web_sys::Url::revoke_object_url(&url);
        }
    }
}
