use crate::actions::refresh_vault;
use crate::api::client::{delete_no_body, send_json};
use crate::components::account_card::AccountCard;
use crate::components::service_badge::ServiceBadge;
use crate::state::{copy_to_clipboard, VaultState};
use leptos::prelude::*;
use vault_core::models::AccountStatus;
use vault_core::totp::generate_otp;

#[component]
pub fn VaultPage(state: VaultState) -> impl IntoView {
    let sort_col = RwSignal::new("pinned".to_string());
    let sort_asc = RwSignal::new(false);

    let toggle_sort = move |col: &'static str| {
        if sort_col.get_untracked() == col {
            sort_asc.set(!sort_asc.get_untracked());
        } else {
            sort_col.set(col.to_string());
            sort_asc.set(true);
        }
    };

    let base_scoped = move || {
        let sp = state.active_space.get();
        state
            .accounts
            .get()
            .into_iter()
            .filter(|acc| match sp.as_deref() {
                Some(sid) => acc.space_id.as_deref() == Some(sid),
                None => true,
            })
            .collect::<Vec<_>>()
    };

    let count_for = move |key: &str| -> usize {
        let list = base_scoped();
        match key {
            "all" => list.len(),
            "dup" => list.iter().filter(|a| a.duplicate_count >= 2).count(),
            "nopass" => list.iter().filter(|a| a.password.is_empty()).count(),
            "nobackup" => list.iter().filter(|a| a.backup_codes.is_empty()).count(),
            "live" => list.iter().filter(|a| a.status.as_str() == "live").count(),
            "check" => list.iter().filter(|a| a.status.as_str() == "check").count(),
            "die" => list.iter().filter(|a| a.status.as_str() == "die").count(),
            _ => list.len(),
        }
    };

    let filtered = move || {
        let q = state.search.get().trim().to_lowercase();
        let st = state.filter_status.get();
        let mut list = base_scoped()
            .into_iter()
            .filter(|acc| {
                match st.as_str() {
                    "dup" if acc.duplicate_count < 2 => return false,
                    "nopass" if !acc.password.is_empty() => return false,
                    "nobackup" if !acc.backup_codes.is_empty() => return false,
                    "live" if acc.status.as_str() != "live" => return false,
                    "check" if acc.status.as_str() != "check" => return false,
                    "die" if acc.status.as_str() != "die" => return false,
                    _ => {}
                }
                if !q.is_empty() {
                    let hay = format!(
                        "{} {} {} {}",
                        acc.email,
                        acc.note,
                        acc.tags.join(" "),
                        acc.service_type.as_str()
                    )
                    .to_lowercase();
                    if !hay.contains(&q) {
                        return false;
                    }
                }
                true
            })
            .collect::<Vec<_>>();
        let sc = sort_col.get();
        let asc = sort_asc.get();
        if sc != "pinned" {
            list.sort_by(|a, b| {
                let ord = match sc.as_str() {
                    "email" => a.email.to_lowercase().cmp(&b.email.to_lowercase()),
                    "service" => a.service_type.issuer_label().cmp(b.service_type.issuer_label()),
                    "status" => a.status.as_str().cmp(b.status.as_str()),
                    "backup" => {
                        let la = a.backup_codes.iter().filter(|x| !x.used).count();
                        let lb = b.backup_codes.iter().filter(|x| !x.used).count();
                        la.cmp(&lb)
                    }
                    _ => std::cmp::Ordering::Equal,
                };
                if asc { ord } else { ord.reverse() }
            });
        }
        list
    };

    let row_key = |a: &vault_core::models::AccountRecord| -> String {
        let unused = a.backup_codes.iter().filter(|b| !b.used).count();
        format!(
            "{}:{}:{}:{}:{}:{}:{}",
            a.id,
            a.updated_at,
            a.pinned,
            a.status.as_str(),
            unused,
            a.backup_codes.len(),
            a.duplicate_count
        )
    };

    let bulk_apply = move |action: serde_json::Value| {
        let ids = state.selected_ids.get();
        if ids.is_empty() {
            return;
        }
        wasm_bindgen_futures::spawn_local(async move {
            let body = serde_json::json!({ "ids": ids, "action": action });
            match send_json::<_, serde_json::Value>("POST", "/api/accounts/bulk", &body).await {
                Ok(_) => {
                    state.selected_ids.set(Vec::new());
                    refresh_vault(state);
                    state.notify("Đã thực hiện thao tác hàng loạt", false);
                }
                Err(e) => state.notify(e, true),
            }
        });
    };

    view! {
        <div class="main-col">
            <div class="deck-toolbar glass-panel">
                <div class="toolbar">
                    <div class="search-wrap">
                        <svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true">
                            <circle cx="11" cy="11" r="7" />
                            <path d="M20 20l-3.5-3.5" />
                        </svg>
                        <input class="input" placeholder="Lọc nhanh email, dịch vụ, thẻ, ghi chú..."
                            prop:value=move || state.search.get()
                            on:input=move |e| state.search.set(event_target_value(&e)) />
                    </div>
                    <div class="segmented" role="group" aria-label="Chế độ hiển thị">
                        <button type="button"
                            class=move || if state.view_mode.get() == "grid" { "seg-btn active" } else { "seg-btn" }
                            title="Dạng lưới"
                            on:click=move |_| state.set_view_mode("grid")>
                            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></svg>
                            <span>"Lưới"</span>
                        </button>
                        <button type="button"
                            class=move || if state.view_mode.get() == "row" { "seg-btn active" } else { "seg-btn" }
                            title="Dạng hàng ngang"
                            on:click=move |_| state.set_view_mode("row")>
                            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
                            <span>"Hàng ngang"</span>
                        </button>
                        <button type="button"
                            class=move || if state.view_mode.get() == "table" { "seg-btn active" } else { "seg-btn" }
                            title="Dạng bảng"
                            on:click=move |_| state.set_view_mode("table")>
                            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M3 10h18M9 10v10" /></svg>
                            <span>"Bảng"</span>
                        </button>
                    </div>
                </div>

                <Show when=move || !base_scoped().is_empty()>
                    <div class="badge-row">
                        {["all", "dup", "nopass", "nobackup", "live", "check", "die"].into_iter().map(|key| {
                            let label = match key {
                                "all" => "Tất cả",
                                "dup" => "Trùng",
                                "nopass" => "Thiếu mật khẩu",
                                "nobackup" => "Thiếu dự phòng",
                                "live" => "Hoạt động",
                                "check" => "Cần kiểm tra",
                                "die" => "Lỗi",
                                _ => key,
                            };
                            view! {
                                <Show when=move || key == "all" || count_for(key) != 0 || state.filter_status.get() == key>
                                    <button type="button"
                                        class=move || if state.filter_status.get() == key { "filter-chip active" } else { "filter-chip" }
                                        on:click=move |_| state.filter_status.set(key.into())
                                    >
                                        <span>{label}</span>
                                        <span class="filter-count">{move || count_for(key)}</span>
                                    </button>
                                </Show>
                            }
                        }).collect_view()}
                    </div>
                </Show>
            </div>

            {move || {
                let mode = state.view_mode.get();
                let list = filtered();
                if list.is_empty() {
                    return view! {
                        <div class="glass-panel empty-state">
                            "Không có tài khoản khớp bộ lọc."
                        </div>
                    }.into_any();
                }
                if mode == "table" {
                    let all_visible_selected = move || {
                        let vis = filtered();
                        let sel = state.selected_ids.get();
                        !vis.is_empty() && vis.iter().all(|a| sel.contains(&a.id))
                    };
                    let toggle_all = move |ev: web_sys::Event| {
                        let checked = event_target_checked(&ev);
                        if checked {
                            state.selected_ids.set(filtered().into_iter().map(|a| a.id).collect());
                        } else {
                            state.selected_ids.set(Vec::new());
                        }
                    };
                    let sort_arrow = move |col: &'static str| {
                        if sort_col.get() == col {
                            if sort_asc.get() { " ↑" } else { " ↓" }
                        } else {
                            ""
                        }
                    };
                    return view! {
                        <div class="glass-panel view-table-wrap">
                            <table class="vault-table">
                                <thead>
                                    <tr>
                                        <th style="width:36px">
                                            <input type="checkbox" aria-label="Chọn tất cả"
                                                prop:checked=all_visible_selected
                                                on:change=toggle_all />
                                        </th>
                                        <th><button type="button" class="th-sort" on:click=move |_| toggle_sort("email")>{move || format!("Email{}", sort_arrow("email"))}</button></th>
                                        <th><button type="button" class="th-sort" on:click=move |_| toggle_sort("service")>{move || format!("Dịch vụ{}", sort_arrow("service"))}</button></th>
                                        <th>"Mã 2FA"</th>
                                        <th>"Mật khẩu"</th>
                                        <th><button type="button" class="th-sort" on:click=move |_| toggle_sort("backup")>{move || format!("Dự phòng{}", sort_arrow("backup"))}</button></th>
                                        <th><button type="button" class="th-sort" on:click=move |_| toggle_sort("status")>{move || format!("Trạng thái{}", sort_arrow("status"))}</button></th>
                                        <th>"Thao tác"</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <For each=filtered key=row_key let:acc>
                                        {
                                            let id_sel = acc.id.clone();
                                            let id_sel_chk = acc.id.clone();
                                            let id_sel_row = acc.id.clone();
                                            let id_del = StoredValue::new(acc.id.clone());
                                            let email_del = StoredValue::new(acc.email.clone());
                                            let sec = acc.clean_secret.clone();
                                            let sec_disp = acc.clean_secret.clone();
                                            let sec_rem = acc.clean_secret.clone();
                                            let cfg = acc.otp.clone();
                                            let cfg_disp = acc.otp.clone();
                                            let cfg_rem = acc.otp.clone();
                                            let email_c = acc.email.clone();
                                            let pass_c = acc.password.clone();
                                            let pass_disp = acc.password.clone();
                                            let reveal = RwSignal::new(false);
                                            let acc_e = StoredValue::new(acc.clone());
                                            let acc_b = acc.clone();
                                            let acc_q = acc.clone();
                                            let acc_sh = StoredValue::new(acc.clone());
                                            let left = acc.backup_codes.iter().filter(|b| !b.used).count();
                                            let tot = acc.backup_codes.len();
                                            let has_session = acc.has_session_cookie();
                                            let st_cls = match acc.status {
                                                AccountStatus::Live => "pill pill-live",
                                                AccountStatus::Check => "pill pill-check",
                                                AccountStatus::Die => "pill pill-die",
                                            };
                                            let st_lbl = match acc.status {
                                                AccountStatus::Live => "Hoạt động",
                                                AccountStatus::Check => "Cần kiểm tra",
                                                AccountStatus::Die => "Lỗi",
                                            };
                                            let on_row_toggle = move |ev: web_sys::Event| {
                                                let checked = event_target_checked(&ev);
                                                let id = id_sel.clone();
                                                state.selected_ids.update(|ids| {
                                                    if checked {
                                                        if !ids.contains(&id) { ids.push(id); }
                                                    } else {
                                                        ids.retain(|x| x != &id);
                                                    }
                                                });
                                            };
                                            let on_del = move |_| {
                                                let msg = format!("Chuyển \"{}\" vào thùng rác 30 ngày?", email_del.get_value());
                                                let ok = web_sys::window().and_then(|w| w.confirm_with_message(&msg).ok()).unwrap_or(false);
                                                if !ok { return; }
                                                let tid = id_del.get_value();
                                                wasm_bindgen_futures::spawn_local(async move {
                                                    if delete_no_body::<serde_json::Value>(&format!("/api/accounts/{tid}")).await.is_ok() {
                                                        refresh_vault(state);
                                                        state.notify("Đã chuyển vào thùng rác", false);
                                                    }
                                                });
                                            };
                                            view! {
                                                <tr class=move || if state.selected_ids.get().contains(&id_sel_row) { "selected" } else { "" }>
                                                    <td>
                                                        <input type="checkbox" aria-label="Chọn tài khoản"
                                                            prop:checked=move || state.selected_ids.get().contains(&id_sel_chk)
                                                            on:change=on_row_toggle />
                                                    </td>
                                                    <td class="sensitive" style="cursor:pointer;font-weight:600" title="Bấm để sao chép email"
                                                        on:click=move |_| copy_to_clipboard(email_c.clone(), state, "email", false)>
                                                        {if acc.pinned { format!("★ {}", acc.email) } else { acc.email.clone() }}
                                                    </td>
                                                    <td>
                                                        <div class="table-service-cell">
                                                            <ServiceBadge service=acc.service_type.clone() />
                                                            <span>{acc.service_type.issuer_label()}</span>
                                                            {has_session.then(|| view! {
                                                                <span class="pill pill-live" title="Session Cookie còn hiệu lực (Đăng nhập nhanh)">"⚡ Cookie"</span>
                                                            })}
                                                        </div>
                                                    </td>
                                                    <td class="sensitive tabular" style="font-family:var(--font-mono);color:var(--accent);font-weight:700;cursor:pointer"
                                                        title="Bấm để sao chép mã 2FA"
                                                        on:click=move |_| {
                                                            if let Ok(t) = generate_otp(&sec, &cfg, state.now_sec.get_untracked()) {
                                                                copy_to_clipboard(t.code, state, "mã 2FA", true);
                                                            }
                                                        }>
                                                        <span>{move || generate_otp(&sec_disp, &cfg_disp, state.now_sec.get()).map(|t| t.formatted).unwrap_or_else(|_| "---".into())}</span>
                                                        <span class="otp-ring-inline" aria-hidden="true">
                                                            <svg viewBox="0 0 32 32">
                                                                <circle class="otp-ring-bg" cx="16" cy="16" r="12" />
                                                                <circle
                                                                    class="otp-ring-fg"
                                                                    cx="16"
                                                                    cy="16"
                                                                    r="12"
                                                                    stroke-dasharray="75.40"
                                                                    stroke-dashoffset={
                                                                        let sec_ring = sec_rem.clone();
                                                                        let cfg_ring = cfg_rem.clone();
                                                                        move || {
                                                                            let rem = generate_otp(&sec_ring, &cfg_ring, state.now_sec.get()).map(|t| t.remaining_seconds as f64).unwrap_or(0.0);
                                                                            let per = cfg_ring.period.max(1) as f64;
                                                                            format!("{:.2}", 75.40 * (1.0 - (rem / per).clamp(0.0, 1.0)))
                                                                        }
                                                                    }
                                                                />
                                                            </svg>
                                                            <span>{move || generate_otp(&sec_rem, &cfg_rem, state.now_sec.get()).map(|t| format!("{}", t.remaining_seconds)).unwrap_or_default()}</span>
                                                        </span>
                                                    </td>
                                                    <td>
                                                        {if pass_disp.is_empty() {
                                                            view! { <span style="color:var(--text-muted);font-size:12px">"Trống"</span> }.into_any()
                                                        } else {
                                                            view! {
                                                                <div style="display:flex;align-items:center;gap:5px">
                                                                    <button type="button" class="btn btn-sm" title="Hiện/Ẩn mật khẩu" on:click=move |_| reveal.set(!reveal.get())>
                                                                        {move || if reveal.get() { pass_disp.clone() } else { "••••".to_string() }}
                                                                    </button>
                                                                    <button type="button" class="btn btn-sm" on:click=move |_| copy_to_clipboard(pass_c.clone(), state, "mật khẩu", true)>"Chép"</button>
                                                                </div>
                                                            }.into_any()
                                                        }}
                                                    </td>
                                                    <td>
                                                        <button type="button" class="btn btn-sm btn-info" on:click=move |_| state.show_backup.set(Some(acc_b.clone()))>
                                                            {format!("{left}/{tot}")}
                                                        </button>
                                                    </td>
                                                    <td><span class=st_cls>{st_lbl}</span></td>
                                                    <td>
                                                        <div style="display:flex;gap:4px">
                                                            <button type="button" class="icon-btn-sm" title="Mã QR 2FA" aria-label="Mã QR 2FA" on:click=move |_| state.show_qr.set(Some(acc_q.clone()))>
                                                                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3zM20 14v7M14 20h4" /></svg>
                                                            </button>
                                                            <Show when=move || !state.is_decoy.get()>
                                                                <button type="button" class="icon-btn-sm" title="Chia sẻ 1 lần" aria-label="Chia sẻ 1 lần" on:click=move |_| state.show_share.set(Some(acc_sh.get_value()))>
                                                                    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" /></svg>
                                                                </button>
                                                                <button type="button" class="icon-btn-sm" title="Sửa tài khoản" aria-label="Sửa tài khoản" on:click=move |_| state.show_add_edit.set(Some(Some(acc_e.get_value())))>
                                                                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
                                                                </button>
                                                                <button type="button" class="icon-btn-sm danger" title="Chuyển vào thùng rác" aria-label="Xóa tài khoản" on:click=on_del>
                                                                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
                                                                </button>
                                                            </Show>
                                                        </div>
                                                    </td>
                                                </tr>
                                            }
                                        }
                                    </For>
                                </tbody>
                            </table>
                        </div>
                    }.into_any();
                }

                let is_row = mode == "row";
                view! {
                    <section class=if is_row { "accounts-row" } else { "accounts-grid" }>
                        <For each=filtered key=row_key let:acc>
                            <AccountCard acc=acc state=state row_layout=is_row />
                        </For>
                    </section>
                }.into_any()
            }}

            <Show when=move || !state.selected_ids.get().is_empty()>
                <div class="bulk-bar glass-strong">
                    <span class="pill pill-info">{move || format!("Đã chọn {}", state.selected_ids.get().len())}</span>
                    <button type="button" class="btn btn-sm btn-live" on:click=move |_| bulk_apply(serde_json::json!({ "type": "set_status", "status": "live" }))>"Hoạt động"</button>
                    <button type="button" class="btn btn-sm" on:click=move |_| bulk_apply(serde_json::json!({ "type": "set_status", "status": "check" }))>"Cần kiểm tra"</button>
                    <button type="button" class="btn btn-sm" on:click=move |_| bulk_apply(serde_json::json!({ "type": "mark_checked" }))>"Đã kiểm tra"</button>
                    <button type="button" class="btn btn-sm" on:click=move |_| state.show_export.set(true)>"Xuất mục chọn"</button>
                    <button type="button" class="btn btn-sm btn-danger" on:click=move |_| bulk_apply(serde_json::json!({ "type": "soft_delete" }))>"Xóa mềm"</button>
                    <button type="button" class="btn btn-sm" on:click=move |_| state.selected_ids.set(Vec::new())>"Bỏ chọn"</button>
                </div>
            </Show>
        </div>
    }
}
