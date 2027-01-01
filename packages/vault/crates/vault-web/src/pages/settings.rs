use crate::api::client::{delete_no_body, get_json, send_json};
use crate::state::VaultState;
use leptos::prelude::*;
use serde::Deserialize;
use vault_core::models::{SecurityPrefs, SettingsOverview, SnapshotSummary, TelegramConfig};

#[derive(Deserialize)]
struct SnapResp {
    snapshots: Vec<SnapshotSummary>,
}

fn format_bytes(bytes: i64) -> String {
    if bytes >= 1024 * 1024 {
        format!("{:.2} MB", bytes as f64 / (1024.0 * 1024.0))
    } else if bytes >= 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{bytes} B")
    }
}

fn format_snap_ts(ms: i64) -> String {
    if ms <= 0 {
        return "—".into();
    }
    let d = js_sys::Date::new(&wasm_bindgen::JsValue::from_f64(ms as f64));
    let dd = d.get_date() as u32;
    let mm = d.get_month() as u32 + 1;
    let yy = d.get_full_year() as u32;
    let hh = d.get_hours() as u32;
    let mi = d.get_minutes() as u32;
    format!("{dd:02}/{mm:02}/{yy} {hh:02}:{mi:02}")
}

#[component]
pub fn SettingsPage(state: VaultState) -> impl IntoView {
    let auto_lock = RwSignal::new("5".to_string());
    let clip_clear = RwSignal::new("45".to_string());
    let blur_default = RwSignal::new(false);
    let prefs_err = RwSignal::new(Option::<String>::None);

    let duress_pin = RwSignal::new(String::new());
    let duress_configured = RwSignal::new(false);

    let tg_enabled = RwSignal::new(false);
    let tg_token = RwSignal::new(String::new());
    let tg_chat_id = RwSignal::new(String::new());
    let tg_token_configured = RwSignal::new(false);
    let tg_chat_masked = RwSignal::new(String::new());
    let tg_notify_login_ok = RwSignal::new(true);
    let tg_notify_login_fail = RwSignal::new(true);
    let tg_notify_backup = RwSignal::new(true);
    let tg_testing = RwSignal::new(false);

    let r2_ok = RwSignal::new(false);
    let snaps = RwSignal::new(Vec::<SnapshotSummary>::new());
    let loading = RwSignal::new(true);

    let load_all = move || {
        loading.set(true);
        wasm_bindgen_futures::spawn_local(async move {
            if let Ok(ov) = get_json::<SettingsOverview>("/api/settings").await {
                auto_lock.set(ov.prefs.auto_lock_minutes.to_string());
                clip_clear.set(ov.prefs.clipboard_clear_seconds.to_string());
                blur_default.set(ov.prefs.privacy_blur_default);
                duress_configured.set(ov.duress_configured);
                tg_enabled.set(ov.telegram_enabled);
                tg_token_configured.set(ov.telegram_token_configured);
                tg_chat_masked.set(ov.telegram_chat_id_masked);
                tg_notify_login_ok.set(ov.telegram_notify_login_ok);
                tg_notify_login_fail.set(ov.telegram_notify_login_fail);
                tg_notify_backup.set(ov.telegram_notify_backup);
                r2_ok.set(ov.r2_configured);
                state.prefs.set(ov.prefs);
            }
            if let Ok(sr) = get_json::<SnapResp>("/api/snapshots").await {
                snaps.set(sr.snapshots);
            }
            loading.set(false);
        });
    };
    load_all();

    let save_prefs = move |_| {
        prefs_err.set(None);
        let al_parsed = auto_lock.get().trim().parse::<u32>();
        let cc_parsed = clip_clear.get().trim().parse::<u32>();
        let Ok(al) = al_parsed else {
            prefs_err.set(Some("Thời gian tự khóa phải là số nguyên từ 1 đến 120 phút.".into()));
            return;
        };
        let Ok(cc) = cc_parsed else {
            prefs_err.set(Some("Thời gian xóa bộ nhớ tạm phải là số nguyên từ 10 đến 300 giây.".into()));
            return;
        };
        if !(1..=120).contains(&al) {
            prefs_err.set(Some("Thời gian tự khóa phải nằm trong khoảng 1–120 phút.".into()));
            return;
        }
        if !(10..=300).contains(&cc) {
            prefs_err.set(Some("Thời gian xóa bộ nhớ tạm phải nằm trong khoảng 10–300 giây.".into()));
            return;
        }
        let prefs = SecurityPrefs {
            auto_lock_minutes: al,
            clipboard_clear_seconds: cc,
            privacy_blur_default: blur_default.get(),
            theme: "dark".to_string(),
            view_mode: state.view_mode.get_untracked(),
        };
        wasm_bindgen_futures::spawn_local(async move {
            match send_json::<_, serde_json::Value>("PUT", "/api/settings/prefs", &prefs).await {
                Ok(_) => {
                    state.prefs.set(prefs);
                    state.notify("Đã lưu mặc định an toàn", false);
                }
                Err(e) => state.notify(e, true),
            }
        });
    };

    let save_duress = move |_| {
        let pin = duress_pin.get().trim().to_string();
        if !pin.is_empty() && pin.len() < 4 {
            state.notify("PIN mồi phải có tối thiểu 4 ký tự", true);
            return;
        }
        wasm_bindgen_futures::spawn_local(async move {
            match send_json::<_, serde_json::Value>(
                "PUT",
                "/api/settings/duress",
                &serde_json::json!({ "pin": pin }),
            )
            .await
            {
                Ok(_) => {
                    duress_configured.set(!pin.is_empty());
                    duress_pin.set(String::new());
                    state.notify("Đã cập nhật PIN mồi", false);
                }
                Err(e) => state.notify(e, true),
            }
        });
    };

    let save_tg = move |_| {
        let cfg = TelegramConfig {
            enabled: tg_enabled.get(),
            bot_token: tg_token.get().trim().to_string(),
            chat_id: tg_chat_id.get().trim().to_string(),
            notify_login_ok: tg_notify_login_ok.get(),
            notify_login_fail: tg_notify_login_fail.get(),
            notify_backup: tg_notify_backup.get(),
        };
        wasm_bindgen_futures::spawn_local(async move {
            match send_json::<_, serde_json::Value>("PUT", "/api/settings/telegram", &cfg).await {
                Ok(v) => {
                    tg_token.set(String::new());
                    tg_chat_id.set(String::new());
                    if let Some(ok_tok) = v.get("tokenConfigured").and_then(|x| x.as_bool()) {
                        tg_token_configured.set(ok_tok);
                    }
                    if let Some(masked) = v.get("chatIdMasked").and_then(|x| x.as_str()) {
                        tg_chat_masked.set(masked.to_string());
                    }
                    state.notify("Đã lưu cấu hình Telegram", false);
                }
                Err(e) => state.notify(e, true),
            }
        });
    };

    let test_tg = move |_| {
        tg_testing.set(true);
        wasm_bindgen_futures::spawn_local(async move {
            match send_json::<_, serde_json::Value>(
                "POST",
                "/api/settings/telegram/test",
                &serde_json::json!({}),
            )
            .await
            {
                Ok(_) => state.notify("Đã gửi tin nhắn kiểm tra tới Telegram", false),
                Err(e) => state.notify(e, true),
            }
            tg_testing.set(false);
        });
    };

    let take_snap = move |_| {
        wasm_bindgen_futures::spawn_local(async move {
            match send_json::<_, serde_json::Value>(
                "POST",
                "/api/snapshots",
                &serde_json::json!({}),
            )
            .await
            {
                Ok(_) => {
                    if let Ok(sr) = get_json::<SnapResp>("/api/snapshots").await {
                        snaps.set(sr.snapshots);
                    }
                    state.notify("Đã tạo bản chụp sao lưu", false);
                }
                Err(e) => state.notify(e, true),
            }
        });
    };

    view! {
        <div class="main-col">
            <div class="page-head">
                <div>
                    <h2>"Cài đặt & Sao lưu"</h2>
                    <p>"Cấu hình bảo mật, giao diện, mã PIN mồi, cảnh báo Telegram và bản chụp dữ liệu."</p>
                </div>
                <button type="button" class="btn btn-sm" on:click=move |_| load_all()>
                    <svg class="btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
                    <span>"Tải lại"</span>
                </button>
            </div>

            <div class="settings-grid">
                <section class="glass-panel setting-card">
                    <div class="setting-head">
                        <h3>"Mặc định an toàn & Giao diện"</h3>
                        <span class="pill pill-info">"Cục bộ & Đồng bộ"</span>
                    </div>
                    <p class="setting-card-desc">"Tự động khóa khi không hoạt động, xóa bộ nhớ tạm và chọn kiểu hiển thị mặc định."</p>
                    <div class="field-grid">
                        <div class="field">
                            <label>"Tự khóa sau (1–120 phút)"</label>
                            <input class="input" type="number" min="1" max="120"
                                prop:value=move || auto_lock.get()
                                on:input=move |ev| auto_lock.set(event_target_value(&ev)) />
                        </div>
                        <div class="field">
                            <label>"Xóa clipboard sau (10–300 giây)"</label>
                            <input class="input" type="number" min="10" max="300"
                                prop:value=move || clip_clear.get()
                                on:input=move |ev| clip_clear.set(event_target_value(&ev)) />
                        </div>
                    </div>
                    <div class="field">
                        <label>"Bố cục danh sách mặc định"</label>
                        <select class="select"
                            prop:value=move || state.view_mode.get()
                            on:change=move |ev| state.set_view_mode(&event_target_value(&ev))>
                            <option value="grid">"Lưới thẻ"</option>
                            <option value="row">"Hàng ngang"</option>
                            <option value="table">"Bảng"</option>
                        </select>
                    </div>
                    <label class="setting-check">
                        <input type="checkbox" prop:checked=move || blur_default.get()
                            on:change=move |ev| blur_default.set(event_target_checked(&ev)) />
                        <span>"Mặc định che mờ màn hình nhạy cảm khi mở kho"</span>
                    </label>
                    {move || prefs_err.get().map(|err| view! { <div class="err-banner">{err}</div> })}
                    <div class="setting-foot">
                        <button type="button" class="btn btn-sm btn-primary" on:click=save_prefs>"Lưu mặc định"</button>
                    </div>
                </section>

                <section class="glass-panel setting-card">
                    <div class="setting-head">
                        <h3>"Mã PIN chính & PIN mồi"</h3>
                        <span class=move || if duress_configured.get() { "pill pill-live" } else { "pill" }>
                            {move || if duress_configured.get() { "Đã bật PIN mồi" } else { "Chưa có PIN mồi" }}
                        </span>
                    </div>
                    <p class="setting-card-desc">"Đổi mã PIN mở khóa chính hoặc thiết lập PIN mồi mở kho giả khi bị ép."</p>
                    <div class="setting-inline-box">
                        <div>
                            <div style="font-size:13px;font-weight:700">"Mã PIN chính"</div>
                            <div class="admin-row-sub">"Dùng để mở toàn bộ kho tài khoản thật."</div>
                        </div>
                        <button type="button" class="btn btn-sm btn-info" on:click=move |_| state.show_change_pin.set(true)>"Đổi mã PIN"</button>
                    </div>
                    <div class="field">
                        <label>"PIN mồi (Decoy — để trống nếu muốn gỡ bỏ)"</label>
                        <input class="input" type="password" placeholder="Nhập PIN mồi mới (tối thiểu 4 ký tự)..."
                            prop:value=move || duress_pin.get()
                            on:input=move |ev| duress_pin.set(event_target_value(&ev)) />
                    </div>
                    <div class="setting-foot">
                        <button type="button" class="btn btn-sm btn-primary" on:click=save_duress>"Lưu PIN mồi"</button>
                    </div>
                </section>

                <section class="glass-panel setting-card">
                    <div class="setting-head">
                        <h3>"Cảnh báo Telegram Bot"</h3>
                        <div style="display:flex;gap:5px;flex-wrap:wrap">
                            <span class=move || if tg_token_configured.get() { "pill pill-live" } else { "pill" }>
                                {move || if tg_token_configured.get() { "Đã lưu Token" } else { "Chưa có Token" }}
                            </span>
                            <span class=move || if tg_enabled.get() { "pill pill-info" } else { "pill" }>
                                {move || if tg_enabled.get() { "Đang bật" } else { "Đang tắt" }}
                            </span>
                        </div>
                    </div>
                    <p class="setting-card-desc">"Chỉ gửi thông báo vận hành, tuyệt đối không gửi mật khẩu hay khóa 2FA."</p>
                    <label class="setting-check">
                        <input type="checkbox" prop:checked=move || tg_enabled.get()
                            on:change=move |ev| tg_enabled.set(event_target_checked(&ev)) />
                        <span>"Kích hoạt cảnh báo Telegram"</span>
                    </label>
                    <div class="field-grid">
                        <div class="field">
                            <label>"Bot Token (để trống để giữ token cũ)"</label>
                            <input class="input" type="password"
                                placeholder=move || if tg_token_configured.get() { "•••••••• (đã lưu)" } else { "123456:ABC-DEF..." }
                                prop:value=move || tg_token.get()
                                on:input=move |ev| tg_token.set(event_target_value(&ev)) />
                        </div>
                        <div class="field">
                            <label>{move || {
                                let m = tg_chat_masked.get();
                                if m.is_empty() { "Chat ID".to_string() } else { format!("Chat ID (hiện tại: {m})") }
                            }}</label>
                            <input class="input"
                                placeholder=move || if tg_chat_masked.get().is_empty() { "VD: -100123456789" } else { "Để trống để giữ Chat ID cũ" }
                                prop:value=move || tg_chat_id.get()
                                on:input=move |ev| tg_chat_id.set(event_target_value(&ev)) />
                        </div>
                    </div>
                    <div class="setting-checks-row">
                        <label class="setting-check">
                            <input type="checkbox" prop:checked=move || tg_notify_login_ok.get()
                                on:change=move |ev| tg_notify_login_ok.set(event_target_checked(&ev)) />
                            <span>"Đăng nhập thành công"</span>
                        </label>
                        <label class="setting-check">
                            <input type="checkbox" prop:checked=move || tg_notify_login_fail.get()
                                on:change=move |ev| tg_notify_login_fail.set(event_target_checked(&ev)) />
                            <span>"Đăng nhập sai"</span>
                        </label>
                        <label class="setting-check">
                            <input type="checkbox" prop:checked=move || tg_notify_backup.get()
                                on:change=move |ev| tg_notify_backup.set(event_target_checked(&ev)) />
                            <span>"Tạo bản sao lưu"</span>
                        </label>
                    </div>
                    <div class="setting-foot">
                        <button type="button" class="btn btn-sm btn-primary" on:click=save_tg>"Lưu cấu hình Telegram"</button>
                        <button type="button" class="btn btn-sm"
                            disabled=move || tg_testing.get() || !tg_token_configured.get()
                            on:click=test_tg>
                            {move || if tg_testing.get() { "Đang gửi..." } else { "Gửi tin nhắn thử" }}
                        </button>
                    </div>
                </section>

                <section class="glass-panel setting-card">
                    <div class="setting-head">
                        <h3>"Bản chụp & Sao lưu"</h3>
                        <span class=move || if r2_ok.get() { "pill pill-live" } else { "pill pill-info" }>
                            {move || if r2_ok.get() { "R2 + D1" } else { "Lưu tại D1" }}
                        </span>
                    </div>
                    <p class="setting-card-desc">"Bản chụp mã hóa lưu trữ trên hệ thống. Có thể xuất/nhập file JSON, CSV hoặc gói mã hóa."</p>
                    <div class="snap-list">
                        {move || {
                            if loading.get() && snaps.get().is_empty() {
                                return view! { <div class="snap-empty">"Đang tải danh sách bản chụp..."</div> }.into_any();
                            }
                            let list = snaps.get();
                            if list.is_empty() {
                                return view! {
                                    <div class="snap-empty">
                                        <svg class="empty-icon-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                                        <span>"Chưa có bản chụp nào. Bấm \"Chụp bản sao lưu ngay\" để tạo bản đầu tiên."</span>
                                    </div>
                                }.into_any();
                            }
                            view! {
                                <div class="admin-list">
                                    {list.into_iter().map(|s| {
                                        let id_del = StoredValue::new(s.id.clone());
                                        let lbl_del = StoredValue::new(s.label.clone());
                                        let on_del = move |_| {
                                            let msg = format!("Xóa bản chụp \"{}\"?", lbl_del.get_value());
                                            let ok = web_sys::window().and_then(|w| w.confirm_with_message(&msg).ok()).unwrap_or(false);
                                            if !ok { return; }
                                            let sid = id_del.get_value();
                                            wasm_bindgen_futures::spawn_local(async move {
                                                match delete_no_body::<serde_json::Value>(&format!("/api/snapshots/{sid}")).await {
                                                    Ok(_) => {
                                                        if let Ok(sr) = get_json::<SnapResp>("/api/snapshots").await {
                                                            snaps.set(sr.snapshots);
                                                        }
                                                        state.notify("Đã xóa bản chụp", false);
                                                    }
                                                    Err(e) => state.notify(e, true),
                                                }
                                            });
                                        };
                                        view! {
                                            <div class="snap-row">
                                                <div style="min-width:0;flex:1">
                                                    <div style="font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{s.label}</div>
                                                    <div class="admin-row-sub">
                                                        {format!("{} • {} TK • {} • {}", s.storage.to_ascii_uppercase(), s.account_count, format_bytes(s.size_bytes), format_snap_ts(s.created_at))}
                                                    </div>
                                                </div>
                                                <button type="button" class="icon-btn-sm danger" title="Xóa bản chụp" aria-label="Xóa bản chụp" on:click=on_del>
                                                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
                                                </button>
                                            </div>
                                        }
                                    }).collect_view()}
                                </div>
                            }.into_any()
                        }}
                    </div>
                    <div class="setting-foot">
                        <button type="button" class="btn btn-sm btn-primary" on:click=take_snap>"Chụp bản sao lưu ngay"</button>
                        <button type="button" class="btn btn-sm" on:click=move |_| state.show_export.set(true)>"Xuất file"</button>
                        <button type="button" class="btn btn-sm" on:click=move |_| state.show_import.set(true)>"Nhập file"</button>
                    </div>
                </section>
            </div>
        </div>
    }
}
