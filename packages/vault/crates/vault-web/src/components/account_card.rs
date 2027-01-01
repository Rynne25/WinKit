use crate::actions::refresh_vault;
use crate::api::client::{delete_no_body, send_json};
use crate::components::service_badge::ServiceBadge;
use crate::state::{copy_to_clipboard, VaultState};
use leptos::prelude::*;
use vault_core::models::{AccountRecord, AccountStatus};
use vault_core::totp::generate_otp;

const RING_CIRC: f64 = 100.53096; // 2 * pi * 16

#[component]
pub fn AccountCard(acc: AccountRecord, state: VaultState, row_layout: bool) -> impl IntoView {
    let reveal_pass = RwSignal::new(false);
    let menu_open = RwSignal::new(false);

    let acc_id = StoredValue::new(acc.id.clone());
    let acc_for_backup = StoredValue::new(acc.clone());
    let acc_for_qr = StoredValue::new(acc.clone());
    let acc_for_share = StoredValue::new(acc.clone());
    let acc_for_edit = StoredValue::new(acc.clone());
    let email_copy = StoredValue::new(acc.email.clone());
    let email_display = acc.email.clone();
    let email_del = StoredValue::new(acc.email.clone());
    let email_str = StoredValue::new(acc.email.clone());
    let pass_copy = StoredValue::new(acc.password.clone());
    let pass_display = acc.password.clone();
    let pass_str = StoredValue::new(acc.password.clone());
    let secret_str = StoredValue::new(acc.clean_secret.clone());
    let otp_cfg = StoredValue::new(acc.otp.clone());
    let pinned = acc.pinned;
    let status = acc.status.clone();
    let service_type = acc.service_type.clone();
    let tags = acc.tags.clone();
    let has_session = acc.has_session_cookie();

    let svc_label = service_type.issuer_label();
    let svc_badge = service_type.clone();
    let svc_badge_row = service_type.clone();

    let period = acc.otp.period.max(1) as i64;
    let has_secret = !acc.clean_secret.trim().is_empty();

    let otp_now = move || {
        let now = state.now_sec.get();
        if !has_secret {
            return ("— — —".to_string(), String::new(), 0i64);
        }
        match generate_otp(&secret_str.get_value(), &otp_cfg.get_value(), now) {
            Ok(res) => (res.formatted, res.code, res.remaining_seconds as i64),
            Err(_) => ("— — —".to_string(), String::new(), 0i64),
        }
    };

    let remaining_backup = acc.backup_codes.iter().filter(|c| !c.used).count();
    let total_backup = acc.backup_codes.len();

    let (status_label, status_dot_cls, status_pill_cls) = match status {
        AccountStatus::Live => ("Hoạt động", "status-dot live", "pill pill-live"),
        AccountStatus::Check => ("Cần kiểm tra", "status-dot check", "pill pill-check"),
        AccountStatus::Die => ("Lỗi", "status-dot die", "pill pill-die"),
    };

    let is_selected = move || state.selected_ids.get().contains(&acc_id.get_value());
    let toggle_select = move |_| {
        let id = acc_id.get_value();
        let mut cur = state.selected_ids.get();
        if let Some(pos) = cur.iter().position(|x| x == &id) {
            cur.remove(pos);
        } else {
            cur.push(id);
        }
        state.selected_ids.set(cur);
    };

    let on_pin = move |_| {
        menu_open.set(false);
        let id = acc_id.get_value();
        wasm_bindgen_futures::spawn_local(async move {
            let body = serde_json::json!({ "pinned": !pinned });
            if send_json::<_, serde_json::Value>("PUT", &format!("/api/accounts/{id}"), &body)
                .await
                .is_ok()
            {
                refresh_vault(state);
                state.notify(if pinned { "Đã bỏ ghim" } else { "Đã ghim lên đầu" }, false);
            }
        });
    };

    let on_check = move |_| {
        menu_open.set(false);
        let id = acc_id.get_value();
        wasm_bindgen_futures::spawn_local(async move {
            if send_json::<_, serde_json::Value>(
                "POST",
                &format!("/api/accounts/{id}/check"),
                &serde_json::json!({}),
            )
            .await
            .is_ok()
            {
                refresh_vault(state);
                state.notify("Đã đánh dấu kiểm tra hôm nay", false);
            }
        });
    };

    let on_delete = move |_| {
        menu_open.set(false);
        let ok = web_sys::window()
            .and_then(|w| {
                w.confirm_with_message(&format!(
                    "Chuyển {} vào thùng rác 30 ngày?",
                    email_del.get_value()
                ))
                .ok()
            })
            .unwrap_or(false);
        if !ok {
            return;
        }
        let id = acc_id.get_value();
        wasm_bindgen_futures::spawn_local(async move {
            if delete_no_body::<serde_json::Value>(&format!("/api/accounts/{id}"))
                .await
                .is_ok()
            {
                refresh_vault(state);
                state.notify("Đã chuyển vào thùng rác", false);
            }
        });
    };

    let on_copy_string = move |_| {
        menu_open.set(false);
        let (_, raw, _) = otp_now();
        let line = format!("{}|{}|{}", email_str.get_value(), pass_str.get_value(), raw);
        copy_to_clipboard(line, state, "chuỗi tài khoản", true);
    };

    let on_open_qr = move |_| {
        menu_open.set(false);
        state.show_qr.set(Some(acc_for_qr.get_value()));
    };

    let on_open_share = move |_| {
        menu_open.set(false);
        state.show_share.set(Some(acc_for_share.get_value()));
    };

    let on_open_edit = move |_| {
        menu_open.set(false);
        state.show_add_edit.set(Some(Some(acc_for_edit.get_value())));
    };

    let do_copy_otp = move || {
        let (_, raw, _) = otp_now();
        if !raw.is_empty() {
            copy_to_clipboard(raw, state, "mã 2FA", true);
        }
    };

    let on_copy_otp = move |_| {
        do_copy_otp();
    };

    let on_key_otp = move |ev: web_sys::KeyboardEvent| {
        if ev.key() == "Enter" || ev.key() == " " {
            ev.prevent_default();
            do_copy_otp();
        }
    };

    let on_copy_pass = move |_| {
        let pw = pass_copy.get_value();
        if pw.is_empty() {
            state.notify("Chưa có mật khẩu", true);
        } else {
            copy_to_clipboard(pw, state, "mật khẩu", true);
        }
    };

    let card_class = move || {
        let base = if row_layout {
            "account-row glass-panel"
        } else {
            "account-card glass-panel"
        };
        let mut s = String::from(base);
        if pinned {
            s.push_str(" pinned");
        }
        if menu_open.get() {
            s.push_str(" menu-open");
        }
        s
    };

    let totp_tray = view! {
        <div
            class="totp-panel"
            role="button"
            tabindex="0"
            title="Bấm để chép mã 2FA"
            on:click=on_copy_otp
            on:keydown=on_key_otp
        >
            <div class="totp-left">
                <span class=move || {
                    let (_, _, rem) = otp_now();
                    if !has_secret {
                        "totp-digits sensitive"
                    } else if rem <= 5 {
                        "totp-digits crit sensitive"
                    } else if rem <= 10 {
                        "totp-digits warn sensitive"
                    } else {
                        "totp-digits sensitive"
                    }
                }>
                    {move || otp_now().0}
                </span>
                <Show when=move || !row_layout && !has_secret>
                    <span class="totp-hint">"Chưa có mã bí mật 2FA"</span>
                </Show>
            </div>

            <Show when=move || has_secret>
                <div class="otp-ring-wrap" aria-hidden="true">
                    <svg class="otp-ring" viewBox="0 0 40 40">
                        <circle class="otp-ring-bg" cx="20" cy="20" r="16" />
                        <circle
                            class=move || {
                                let (_, _, rem) = otp_now();
                                if rem <= 5 {
                                    "otp-ring-fg crit"
                                } else if rem <= 10 {
                                    "otp-ring-fg warn"
                                } else {
                                    "otp-ring-fg"
                                }
                            }
                            cx="20"
                            cy="20"
                            r="16"
                            stroke-dasharray=format!("{RING_CIRC:.2}")
                            stroke-dashoffset=move || {
                                let (_, _, rem) = otp_now();
                                let ratio = (rem.max(0) as f64) / (period as f64);
                                format!("{:.2}", RING_CIRC * (1.0 - ratio.clamp(0.0, 1.0)))
                            }
                        />
                    </svg>
                    <span class="otp-ring-num">{move || otp_now().2}</span>
                </div>
            </Show>
        </div>
    };

    let make_overflow_menu = move || {
        view! {
            <div class="menu-anchor">
                <button
                    type="button"
                    class=move || if menu_open.get() { "icon-btn-sm active" } else { "icon-btn-sm" }
                    title="Thêm thao tác"
                    aria-label="Mở menu thao tác"
                    aria-expanded=move || if menu_open.get() { "true" } else { "false" }
                    on:click=move |ev: web_sys::MouseEvent| {
                        ev.stop_propagation();
                        menu_open.update(|v| *v = !*v);
                    }
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <circle cx="12" cy="5" r="1.5" fill="currentColor" stroke="none" />
                        <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
                        <circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none" />
                    </svg>
                </button>

                <Show when=move || menu_open.get()>
                    <div class="overflow-backdrop" on:click=move |_| menu_open.set(false)></div>
                    <div class="overflow-menu" role="menu">
                        <button type="button" class="overflow-item" role="menuitem" on:click=on_copy_string>
                            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>
                            <span>"Chép chuỗi email|pass|2fa"</span>
                        </button>
                        <Show when=move || has_secret>
                            <button type="button" class="overflow-item" role="menuitem" on:click=on_open_qr>
                                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3zM20 14v3M14 20h7" /></svg>
                                <span>"Xem mã QR 2FA"</span>
                            </button>
                        </Show>
                        <Show when=move || !state.is_decoy.get()>
                            <div class="overflow-sep"></div>
                            <button type="button" class="overflow-item" role="menuitem" on:click=on_pin>
                                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17v5M9 3h6l-1 6 4 4v2H6v-2l4-4-1-6z" /></svg>
                                <span>{if pinned { "Bỏ ghim" } else { "Ghim lên đầu" }}</span>
                            </button>
                            <button type="button" class="overflow-item live" role="menuitem" on:click=on_check>
                                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>
                                <span>"Đánh dấu đã kiểm tra"</span>
                            </button>
                            <button type="button" class="overflow-item" role="menuitem" on:click=on_open_share>
                                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" /><path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" /></svg>
                                <span>"Chia sẻ 1 lần"</span>
                            </button>
                            <button type="button" class="overflow-item" role="menuitem" on:click=on_open_edit>
                                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
                                <span>"Chỉnh sửa"</span>
                            </button>
                            <div class="overflow-sep"></div>
                            <button type="button" class="overflow-item danger" role="menuitem" on:click=on_delete>
                                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
                                <span>"Chuyển vào thùng rác"</span>
                            </button>
                        </Show>
                    </div>
                </Show>
            </div>
        }
    };

    view! {
        <article class=card_class>
            {if row_layout {
                view! {
                    <div class="row-identity">
                        <div class="card-id-left">
                            <input type="checkbox" aria-label="Chọn tài khoản" prop:checked=is_selected on:change=toggle_select />
                            <ServiceBadge service=svc_badge_row />
                            <Show when=move || pinned>
                                <span class="pin-dot" title="Đã ghim">"★"</span>
                            </Show>
                            <button
                                type="button"
                                class="email-title sensitive"
                                title="Bấm để chép email"
                                on:click=move |_| copy_to_clipboard(email_copy.get_value(), state, "email", false)
                            >
                                {email_display}
                            </button>
                        </div>
                        <div class="badge-row">
                            <span class=status_pill_cls>{status_label}</span>
                            <span class="pill pill-info">{svc_label}</span>
                            {has_session.then(|| view! {
                                <span class="pill pill-live" title="Session Cookie còn hiệu lực (Đăng nhập nhanh)">"⚡ Cookie"</span>
                            })}
                            {tags.clone().into_iter().take(2).map(|t| view! { <span class="pill">{t}</span> }).collect_view()}
                        </div>
                    </div>
                }.into_any()
            } else {
                view! {
                    <div class="card-head">
                        <div class="card-id-left">
                            <input type="checkbox" aria-label="Chọn tài khoản" prop:checked=is_selected on:change=toggle_select />
                            <ServiceBadge service=svc_badge />
                            <button
                                type="button"
                                class="email-title sensitive"
                                title="Bấm để chép email"
                                on:click=move |_| copy_to_clipboard(email_copy.get_value(), state, "email", false)
                            >
                                {email_display}
                            </button>
                        </div>
                        <div class="card-head-right">
                            <Show when=move || pinned>
                                <span class="pin-dot" title="Đã ghim">"★"</span>
                            </Show>
                            <span class=status_dot_cls title=status_label></span>
                            {make_overflow_menu()}
                        </div>
                    </div>
                }.into_any()
            }}

            {totp_tray}

            <div class="pass-line">
                <span class="sensitive" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                    {move || if pass_display.is_empty() { "Chưa có mật khẩu".into() } else if reveal_pass.get() { pass_display.clone() } else { "••••••••••".into() }}
                </span>
                <Show when=move || !pass_copy.get_value().is_empty()>
                    <div class="pass-line-btns">
                        <button
                            type="button"
                            class="icon-btn-sm"
                            title=move || if reveal_pass.get() { "Ẩn mật khẩu" } else { "Hiện mật khẩu" }
                            aria-label="Ẩn/hiện mật khẩu"
                            on:click=move |_| reveal_pass.set(!reveal_pass.get())
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
                        </button>
                        <button
                            type="button"
                            class="icon-btn-sm"
                            title="Chép mật khẩu"
                            aria-label="Chép mật khẩu"
                            on:click=on_copy_pass
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>
                        </button>
                    </div>
                </Show>
            </div>

            {if row_layout {
                view! {
                    <div class="card-actions">
                        <button
                            type="button"
                            class="btn btn-sm btn-info btn-backup tabular"
                            on:click=move |_| state.show_backup.set(Some(acc_for_backup.get_value()))
                        >
                            {format!("Dự phòng ({remaining_backup}/{total_backup})")}
                        </button>
                        {make_overflow_menu()}
                    </div>
                }.into_any()
            } else {
                view! {
                    <div class="card-actions">
                        <button
                            type="button"
                            class="btn btn-sm btn-info btn-backup tabular"
                            on:click=move |_| state.show_backup.set(Some(acc_for_backup.get_value()))
                        >
                            {format!("Dự phòng ({remaining_backup}/{total_backup})")}
                        </button>
                        {has_session.then(|| view! {
                            <span class="pill pill-live" title="Session Cookie còn hiệu lực (Đăng nhập nhanh)">"⚡ Cookie"</span>
                        })}
                        <span class="card-actions-spacer"></span>
                        {(status != AccountStatus::Live).then(|| view! {
                            <span class=status_pill_cls>{status_label}</span>
                        })}
                        {tags.into_iter().take(1).map(|t| view! { <span class="pill">{t}</span> }).collect_view()}
                    </div>
                }.into_any()
            }}
        </article>
    }
}
