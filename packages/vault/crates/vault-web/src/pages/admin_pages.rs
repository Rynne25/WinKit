use crate::actions::{refresh_trash, refresh_vault};
use crate::api::client::{delete_no_body, get_json, send_json};
use crate::state::VaultState;
use leptos::prelude::*;
use serde::Deserialize;
use std::collections::BTreeMap;
use vault_core::bulk::DuplicateGroup;
use vault_core::models::{AccountRecord, AccountStatus, AuditLogEntry};
use vault_core::security::{HealthIssue, HealthReport};

#[derive(Deserialize)]
struct DupResp {
    groups: Vec<DuplicateGroup>,
}

#[derive(Deserialize)]
struct AuditResp {
    logs: Vec<AuditLogEntry>,
}

fn format_ts(ms: i64) -> String {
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

fn days_remaining_trash(deleted_at: Option<i64>) -> Option<i64> {
    let del = deleted_at?;
    let purge_at = del + 30i64 * 24 * 60 * 60 * 1000;
    let now = js_sys::Date::now() as i64;
    let diff = purge_at - now;
    Some((diff as f64 / 86_400_000.0).ceil().max(0.0) as i64)
}

fn audit_category(ev: &str) -> &'static str {
    match ev {
        "login_ok" | "login_fail" | "login_decoy" | "logout" | "pin_changed" | "pin_change_fail" | "duress_pin_updated" => "auth",
        "account_create"
        | "account_created"
        | "account_update"
        | "account_updated"
        | "account_trash"
        | "account_deleted"
        | "account_restore"
        | "account_restored"
        | "account_hard_delete"
        | "account_purged"
        | "bulk_action"
        | "bulk_import"
        | "bulk_update"
        | "import"
        | "share_created"
        | "share_consumed" => "account",
        "export" | "snapshot_create" | "snapshot_created" | "snapshot_delete" => "backup",
        _ => "security",
    }
}

fn audit_event_label(ev: &str) -> (&'static str, &'static str) {
    match ev {
        "login_ok" => ("Đăng nhập thành công", "pill pill-live"),
        "login_fail" => ("Đăng nhập thất bại", "pill pill-die"),
        "login_decoy" => ("Đăng nhập kho mồi", "pill pill-check"),
        "logout" => ("Khóa kho", "pill"),
        "account_create" | "account_created" => ("Thêm tài khoản", "pill pill-live"),
        "account_update" | "account_updated" => ("Cập nhật tài khoản", "pill pill-info"),
        "account_trash" | "account_deleted" => ("Chuyển vào thùng rác", "pill pill-check"),
        "account_restore" | "account_restored" => ("Khôi phục tài khoản", "pill pill-live"),
        "account_hard_delete" | "account_purged" => ("Xóa vĩnh viễn", "pill pill-die"),
        "bulk_action" | "bulk_update" => ("Thao tác hàng loạt", "pill pill-info"),
        "bulk_import" | "import" => ("Nhập dữ liệu", "pill pill-info"),
        "export" => ("Xuất dữ liệu", "pill pill-check"),
        "snapshot_create" | "snapshot_created" => ("Tạo bản chụp", "pill pill-live"),
        "snapshot_delete" => ("Xóa bản chụp", "pill pill-check"),
        "prefs_update" | "prefs_updated" => ("Cập nhật cài đặt", "pill"),
        "duress_pin_updated" => ("Đổi PIN mồi", "pill pill-check"),
        "telegram_config_updated" => ("Cập nhật Telegram", "pill pill-info"),
        "pin_changed" => ("Đổi mã PIN chính", "pill pill-check"),
        "pin_change_fail" => ("Đổi PIN thất bại", "pill pill-die"),
        "share_created" => ("Tạo link chia sẻ", "pill pill-info"),
        "share_consumed" => ("Mở link chia sẻ", "pill pill-check"),
        "space_create" | "space_created" => ("Tạo nhóm", "pill pill-live"),
        "space_delete" | "space_deleted" => ("Xóa nhóm", "pill pill-check"),
        _ => ("Sự kiện hệ thống", "pill"),
    }
}

fn translate_audit_mode(mode: &str) -> &str {
    match mode {
        "merge" => "Gộp",
        "replace" => "Thay thế",
        "skip" => "Bỏ qua trùng",
        "json" => "JSON",
        "csv" => "CSV",
        "txt" => "TXT",
        "encrypted" => "Mã hóa",
        "full" => "Toàn bộ",
        "selected" => "Mục đã chọn",
        "set_status" => "Đổi trạng thái",
        "mark_checked" => "Đã kiểm tra",
        "soft_delete" => "Xóa mềm",
        other => other,
    }
}

fn format_audit_detail(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "{}" {
        return "—".into();
    }
    let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) else {
        return trimmed.to_string();
    };
    let Some(obj) = val.as_object() else {
        return trimmed.to_string();
    };
    if obj.is_empty() {
        return "—".into();
    }
    let mut parts = Vec::new();
    for (k, v) in obj {
        match k.as_str() {
            "decoy" => {
                if v.as_bool().unwrap_or(false) {
                    parts.push("Kho mồi".to_string());
                } else {
                    parts.push("Kho chính".to_string());
                }
            }
            "format" => {
                if let Some(f) = v.as_str() {
                    parts.push(format!("Định dạng: {}", f.to_ascii_uppercase()));
                }
            }
            "count" => {
                if let Some(c) = v.as_i64() {
                    parts.push(format!("{c} mục"));
                }
            }
            "mode" | "action" | "type" => {
                if let Some(m) = v.as_str() {
                    parts.push(format!("Chế độ: {}", translate_audit_mode(m)));
                }
            }
            "status" => {
                if let Some(s) = v.as_str() {
                    let lbl = match s {
                        "live" => "Hoạt động",
                        "check" => "Cần kiểm tra",
                        "die" => "Lỗi",
                        other => other,
                    };
                    parts.push(format!("Trạng thái: {lbl}"));
                }
            }
            "email" => {
                if let Some(e) = v.as_str() {
                    parts.push(e.to_string());
                }
            }
            "label" | "name" => {
                if let Some(l) = v.as_str() {
                    parts.push(l.to_string());
                }
            }
            "reason" => {
                if let Some(r) = v.as_str() {
                    parts.push(format!("Lý do: {r}"));
                }
            }
            "ip" => {
                if let Some(ip) = v.as_str() {
                    parts.push(format!("IP: {ip}"));
                }
            }
            "imported" => {
                if let Some(c) = v.as_i64() {
                    parts.push(format!("Đã nhập: {c}"));
                }
            }
            "added" => {
                if let Some(c) = v.as_i64() {
                    parts.push(format!("Thêm mới: {c}"));
                }
            }
            "created" => {
                if let Some(c) = v.as_i64() {
                    parts.push(format!("Tạo mới: {c}"));
                }
            }
            "updated" => {
                if let Some(c) = v.as_i64() {
                    parts.push(format!("Cập nhật: {c}"));
                }
            }
            "skipped" => {
                if let Some(c) = v.as_i64() {
                    parts.push(format!("Bỏ qua: {c}"));
                }
            }
            "deleted" => {
                if let Some(c) = v.as_i64() {
                    parts.push(format!("Đã xóa: {c}"));
                }
            }
            "restored" => {
                if let Some(c) = v.as_i64() {
                    parts.push(format!("Khôi phục: {c}"));
                }
            }
            other => {
                let txt = match v {
                    serde_json::Value::String(s) => s.clone(),
                    serde_json::Value::Bool(b) => if *b { "Có".into() } else { "Không".into() },
                    _ => v.to_string(),
                };
                parts.push(format!("{other}: {txt}"));
            }
        }
    }
    if parts.is_empty() {
        "—".into()
    } else {
        parts.join(" • ")
    }
}

fn severity_meta(sev: &str) -> (&'static str, &'static str) {
    match sev {
        "high" => ("Cao", "pill pill-die"),
        "medium" => ("Trung bình", "pill pill-check"),
        _ => ("Thấp", "pill pill-info"),
    }
}

fn score_label(score: u8) -> (&'static str, &'static str) {
    if score >= 90 {
        ("Rất tốt", "pill pill-live")
    } else if score >= 75 {
        ("Tốt", "pill pill-info")
    } else if score >= 50 {
        ("Cần chú ý", "pill pill-check")
    } else {
        ("Nguy hiểm", "pill pill-die")
    }
}

fn status_badge(status: &AccountStatus) -> (&'static str, &'static str) {
    match status {
        AccountStatus::Live => ("Hoạt động", "pill pill-live"),
        AccountStatus::Check => ("Cần kiểm tra", "pill pill-check"),
        AccountStatus::Die => ("Lỗi", "pill pill-die"),
    }
}

fn issue_code_title(code: &str) -> &'static str {
    match code {
        "missing_password" => "Thiếu mật khẩu",
        "missing_2fa" => "Thiếu mã 2FA TOTP",
        "weak_password" => "Mật khẩu yếu",
        "reused_password" => "Dùng lại mật khẩu",
        "missing_backup" => "Chưa có mã dự phòng",
        "low_backup" => "Còn ít mã dự phòng",
        "missing_recovery" => "Chưa bổ sung email/SĐT khôi phục",
        "stale_check" => "Quá 30 ngày chưa kiểm tra đăng nhập",
        _ => "Cảnh báo bảo mật khác",
    }
}

#[component]
pub fn HealthPage(state: VaultState) -> impl IntoView {
    let report = RwSignal::new(None::<HealthReport>);
    let loading = RwSignal::new(true);
    let sev_filter = RwSignal::new("all".to_string());
    let query = RwSignal::new(String::new());
    let grouped = RwSignal::new(true);

    let load = move || {
        loading.set(true);
        wasm_bindgen_futures::spawn_local(async move {
            match get_json::<HealthReport>("/api/health-report").await {
                Ok(r) => report.set(Some(r)),
                Err(e) => state.notify(e, true),
            }
            loading.set(false);
        });
    };
    load();

    view! {
        <div class="main-col">
            <div class="page-head">
                <div>
                    <h2>"Sức khỏe bảo mật"</h2>
                    <p>"Đánh giá độ mạnh mật khẩu, mã 2FA, mã dự phòng và thông tin khôi phục toàn kho."</p>
                </div>
                <button type="button" class="btn btn-sm" on:click=move |_| load()>
                    <svg class="btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
                    <span>"Quét lại"</span>
                </button>
            </div>

            {move || {
                if loading.get() && report.get().is_none() {
                    return view! { <div class="glass-panel empty-state">"Đang quét sức khỏe bảo mật..."</div> }.into_any();
                }
                let Some(r) = report.get() else {
                    return view! { <div class="glass-panel empty-state">"Không tải được báo cáo sức khỏe bảo mật."</div> }.into_any();
                };
                let missing_recovery = r.issues.iter().filter(|i| i.code == "missing_recovery").count();
                let stale_check = r.issues.iter().filter(|i| i.code == "stale_check").count();
                let high_cnt = r.issues.iter().filter(|i| i.severity == "high").count();
                let med_cnt = r.issues.iter().filter(|i| i.severity == "medium").count();
                let low_cnt = r.issues.iter().filter(|i| i.severity == "low").count();
                let (s_lbl, s_cls) = score_label(r.score);
                let circ = 2.0 * std::f64::consts::PI * 36.0;
                let offset = circ * (1.0 - (r.score as f64 / 100.0));
                let total_backup_warn = r.missing_backup + r.low_backup;
                let ring_stroke = if r.score >= 85 {
                    "#34d399"
                } else if r.score >= 60 {
                    "#fbbf24"
                } else {
                    "#f87171"
                };

                let all_issues = r.issues.clone();
                let issues_for_view = StoredValue::new(all_issues);

                view! {
                    <div class="glass-panel stat-strip">
                        <div class="score-ring-wrap">
                            <svg class="score-ring" viewBox="0 0 88 88" aria-hidden="true">
                                <circle cx="44" cy="44" r="36" fill="none" stroke="rgba(167,139,250,0.18)" stroke-width="8" />
                                <circle
                                    cx="44" cy="44" r="36" fill="none"
                                    stroke=ring_stroke
                                    stroke-width="8"
                                    stroke-linecap="round"
                                    stroke-dasharray=format!("{circ:.1}")
                                    stroke-dashoffset=format!("{offset:.1}")
                                    transform="rotate(-90 44 44)"
                                />
                            </svg>
                            <div class="score-ring-text">
                                <span class="score-num">{r.score}</span>
                                <span class="score-den">"/100"</span>
                            </div>
                            <span class=s_cls>{s_lbl}</span>
                        </div>
                        <div class="stat-grid stat-grid-health">
                            <div class="stat-tile">
                                <span class="stat-val">{r.total_accounts}</span>
                                <span class="stat-lbl">"Tổng tài khoản"</span>
                            </div>
                            {(r.missing_password > 0).then(|| view! {
                                <div class="stat-tile">
                                    <span class="stat-val" style="color:var(--danger)">{r.missing_password}</span>
                                    <span class="stat-lbl">"Thiếu mật khẩu"</span>
                                </div>
                            })}
                            {(r.missing_2fa > 0).then(|| view! {
                                <div class="stat-tile">
                                    <span class="stat-val" style="color:var(--danger)">{r.missing_2fa}</span>
                                    <span class="stat-lbl">"Thiếu mã 2FA"</span>
                                </div>
                            })}
                            {(r.weak_password > 0).then(|| view! {
                                <div class="stat-tile">
                                    <span class="stat-val" style="color:var(--warn)">{r.weak_password}</span>
                                    <span class="stat-lbl">"Mật khẩu yếu"</span>
                                </div>
                            })}
                            {(r.reused_password > 0).then(|| view! {
                                <div class="stat-tile">
                                    <span class="stat-val" style="color:var(--warn)">{r.reused_password}</span>
                                    <span class="stat-lbl">"Mật khẩu trùng"</span>
                                </div>
                            })}
                            {(total_backup_warn > 0).then(|| view! {
                                <div class="stat-tile">
                                    <span class="stat-val" style="color:var(--info)">{total_backup_warn}</span>
                                    <span class="stat-lbl">"Thiếu/ít dự phòng"</span>
                                </div>
                            })}
                            {(missing_recovery > 0).then(|| view! {
                                <div class="stat-tile">
                                    <span class="stat-val" style="color:var(--info)">{missing_recovery}</span>
                                    <span class="stat-lbl">"Thiếu khôi phục"</span>
                                </div>
                            })}
                            {(stale_check > 0).then(|| view! {
                                <div class="stat-tile">
                                    <span class="stat-val">{stale_check}</span>
                                    <span class="stat-lbl">"Lâu chưa kiểm tra"</span>
                                </div>
                            })}
                        </div>
                    </div>

                    <Show when=move || !issues_for_view.get_value().is_empty()
                        fallback=|| view! {
                            <div class="glass-panel empty-state empty-rich">
                                <svg class="empty-icon live" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="M9 12l2 2 4-4" /></svg>
                                <strong>"Kho đạt chuẩn an toàn tối đa"</strong>
                                <span>"Không phát hiện cảnh báo bảo mật nào trên toàn bộ tài khoản."</span>
                            </div>
                        }>
                        <div class="admin-toolbar">
                            <div class="chip-row">
                                <button type="button" class=move || if sev_filter.get() == "all" { "chip active" } else { "chip" }
                                    on:click=move |_| sev_filter.set("all".into())>{format!("Tất cả ({})", issues_for_view.get_value().len())}</button>
                                <Show when=move || (high_cnt != 0) || sev_filter.get() == "high">
                                    <button type="button" class=move || if sev_filter.get() == "high" { "chip active" } else { "chip" }
                                        on:click=move |_| sev_filter.set("high".into())>{format!("Cao ({high_cnt})")}</button>
                                </Show>
                                <Show when=move || (med_cnt != 0) || sev_filter.get() == "medium">
                                    <button type="button" class=move || if sev_filter.get() == "medium" { "chip active" } else { "chip" }
                                        on:click=move |_| sev_filter.set("medium".into())>{format!("Trung bình ({med_cnt})")}</button>
                                </Show>
                                <Show when=move || (low_cnt != 0) || sev_filter.get() == "low">
                                    <button type="button" class=move || if sev_filter.get() == "low" { "chip active" } else { "chip" }
                                        on:click=move |_| sev_filter.set("low".into())>{format!("Thấp ({low_cnt})")}</button>
                                </Show>
                            </div>
                            <div class="admin-toolbar-right">
                                <input class="input admin-search" placeholder="Tìm theo email hoặc lỗi..."
                                    prop:value=move || query.get()
                                    on:input=move |ev| query.set(event_target_value(&ev)) />
                                <button type="button" class=move || if grouped.get() { "btn btn-sm btn-info" } else { "btn btn-sm" }
                                    on:click=move |_| grouped.set(!grouped.get())>
                                    {move || if grouped.get() { "Đang gom nhóm" } else { "Xem phẳng" }}
                                </button>
                            </div>
                        </div>

                        {move || {
                            let sf = sev_filter.get();
                            let q = query.get().trim().to_lowercase();
                            let filtered: Vec<HealthIssue> = issues_for_view
                                .get_value()
                                .into_iter()
                                .filter(|i| sf == "all" || i.severity == sf)
                                .filter(|i| q.is_empty() || i.email.to_lowercase().contains(&q) || i.message.to_lowercase().contains(&q))
                                .collect();
                            if filtered.is_empty() {
                                return view! { <div class="glass-panel empty-state">"Không có cảnh báo khớp bộ lọc."</div> }.into_any();
                            }

                            if grouped.get() {
                                let mut by_code: BTreeMap<String, Vec<HealthIssue>> = BTreeMap::new();
                                for iss in filtered {
                                    by_code.entry(iss.code.clone()).or_default().push(iss);
                                }
                                let groups: Vec<(String, Vec<HealthIssue>)> = by_code.into_iter().collect();
                                return view! {
                                    <div class="admin-list">
                                        {groups.into_iter().map(|(code, items)| {
                                            let first_sev = items.first().map(|x| x.severity.as_str()).unwrap_or("low");
                                            let (sev_lbl, sev_cls) = severity_meta(first_sev);
                                            let cnt = items.len();
                                            let title = issue_code_title(&code);
                                            view! {
                                                <section class="glass-panel issue-group">
                                                    <div class="issue-group-head">
                                                        <div class="admin-row-main">
                                                            <span class=sev_cls>{sev_lbl}</span>
                                                            <strong>{title}</strong>
                                                        </div>
                                                        <span class="pill">{format!("{cnt} tài khoản")}</span>
                                                    </div>
                                                    <div class="issue-chips">
                                                        {items.into_iter().map(|iss| {
                                                            let acc_id = iss.account_id.clone();
                                                            let email = iss.email.clone();
                                                            view! {
                                                                <button type="button" class="issue-acc-chip sensitive" title="Bấm để mở sửa tài khoản này"
                                                                    on:click=move |_| {
                                                                        if let Some(a) = state.accounts.get_untracked().into_iter().find(|a| a.id == acc_id) {
                                                                            state.show_add_edit.set(Some(Some(a)));
                                                                        } else {
                                                                            state.notify("Không tìm thấy tài khoản tương ứng", true);
                                                                        }
                                                                    }>
                                                                    <span>{email}</span>
                                                                    <span class="chip-act">"Sửa"</span>
                                                                </button>
                                                            }
                                                        }).collect_view()}
                                                    </div>
                                                </section>
                                            }
                                        }).collect_view()}
                                    </div>
                                }.into_any();
                            }

                            view! {
                                <div class="admin-list">
                                    {filtered.into_iter().map(|iss| {
                                        let (sev_lbl, sev_cls) = severity_meta(&iss.severity);
                                        let acc_id = iss.account_id.clone();
                                        let email_disp = iss.email.clone();
                                        let msg = iss.message.clone();
                                        view! {
                                            <div class="glass-panel admin-row">
                                                <div class="admin-row-main">
                                                    <span class=sev_cls>{sev_lbl}</span>
                                                    <strong class="sensitive">{email_disp}</strong>
                                                    <span class="admin-row-sub">{msg}</span>
                                                </div>
                                                <button type="button" class="btn btn-sm btn-info" on:click=move |_| {
                                                    if let Some(a) = state.accounts.get_untracked().into_iter().find(|a| a.id == acc_id) {
                                                        state.show_add_edit.set(Some(Some(a)));
                                                    } else {
                                                        state.notify("Không tìm thấy tài khoản tương ứng", true);
                                                    }
                                                }>"Sửa nhanh"</button>
                                            </div>
                                        }
                                    }).collect_view()}
                                </div>
                            }.into_any()
                        }}
                    </Show>
                }.into_any()
            }}
        </div>
    }
}

#[component]
pub fn DuplicatesPage(state: VaultState) -> impl IntoView {
    let groups = RwSignal::new(Vec::<DuplicateGroup>::new());
    let loading = RwSignal::new(true);

    let load = move || {
        loading.set(true);
        wasm_bindgen_futures::spawn_local(async move {
            match get_json::<DupResp>("/api/duplicates").await {
                Ok(r) => groups.set(r.groups),
                Err(e) => state.notify(e, true),
            }
            loading.set(false);
        });
    };
    load();

    view! {
        <div class="main-col">
            <div class="page-head">
                <div>
                    <h2>"Kiểm tra trùng lặp"</h2>
                    <p>"Phát hiện tài khoản trùng email, trùng khóa 2FA hoặc dùng chung mật khẩu."</p>
                </div>
                <button type="button" class="btn btn-sm" on:click=move |_| load()>
                    <svg class="btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
                    <span>"Quét lại"</span>
                </button>
            </div>

            {move || {
                let all_groups = groups.get();
                let dup_email = all_groups.iter().filter(|g| g.kind == "email").count();
                let dup_2fa = all_groups.iter().filter(|g| g.kind == "2fa").count();
                let dup_pass = all_groups.iter().filter(|g| g.kind == "password").count();
                let total = all_groups.len();
                let accounts_live = state.accounts.get();

                if loading.get() && all_groups.is_empty() {
                    return view! { <div class="glass-panel empty-state">"Đang quét trùng lặp..."</div> }.into_any();
                }

                let groups_view = StoredValue::new(all_groups);
                view! {
                    {(total > 0).then(|| view! {
                        <div class="stat-grid stat-grid-compact">
                            <div class="glass-panel stat-tile">
                                <span class="stat-val" style="color:var(--warn)">{total}</span>
                                <span class="stat-lbl">"Tổng nhóm trùng"</span>
                            </div>
                            {(dup_email > 0).then(|| view! {
                                <div class="glass-panel stat-tile">
                                    <span class="stat-val">{dup_email}</span>
                                    <span class="stat-lbl">"Trùng Email"</span>
                                </div>
                            })}
                            {(dup_2fa > 0).then(|| view! {
                                <div class="glass-panel stat-tile">
                                    <span class="stat-val">{dup_2fa}</span>
                                    <span class="stat-lbl">"Trùng mã 2FA"</span>
                                </div>
                            })}
                            {(dup_pass > 0).then(|| view! {
                                <div class="glass-panel stat-tile">
                                    <span class="stat-val">{dup_pass}</span>
                                    <span class="stat-lbl">"Trùng mật khẩu"</span>
                                </div>
                            })}
                        </div>
                    })}

                    <Show when=move || !groups.get().is_empty()
                        fallback=|| view! {
                            <div class="glass-panel empty-state empty-rich">
                                <svg class="empty-icon live" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M8.5 12.5l2.5 2.5 4.5-5" /></svg>
                                <strong>"Không phát hiện tài khoản trùng lặp"</strong>
                                <span>"Toàn bộ email, khóa 2FA và mật khẩu đều tách biệt an toàn."</span>
                            </div>
                        }>
                        <div class="admin-grid">
                            {groups_view.get_value().into_iter().map(|g| {
                                let (kind_lbl, kind_cls) = match g.kind.as_str() {
                                    "email" => ("Trùng Email", "pill pill-check"),
                                    "2fa" => ("Trùng mã 2FA", "pill pill-die"),
                                    "password" => ("Trùng mật khẩu", "pill pill-info"),
                                    _ => ("Trùng lặp", "pill"),
                                };
                                let diff_txt = if g.diffs.is_empty() {
                                    "Cấu hình giống nhau".to_string()
                                } else {
                                    g.diffs.join(" • ")
                                };
                                let matched: Vec<(String, Option<AccountRecord>)> = g.account_ids.iter().map(|id| {
                                    let found = accounts_live.iter().find(|a| &a.id == id).cloned();
                                    (id.clone(), found)
                                }).collect();
                                view! {
                                    <div class="glass-panel setting-card">
                                        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                                            <span class=kind_cls>{kind_lbl}</span>
                                            <span class="pill">{format!("{} mục", matched.len())}</span>
                                        </div>
                                        <div class="dup-key sensitive">{g.key_masked}</div>
                                        <div class="dup-members">
                                            {matched.into_iter().map(|(id, acc_opt)| {
                                                let Some(acc) = acc_opt else {
                                                    let short_id: String = id.chars().take(8).collect();
                                                    return view! {
                                                        <div class="dup-member-row">
                                                            <span class="admin-row-sub">{format!("ID: {short_id}… (không còn trong kho)")}</span>
                                                        </div>
                                                    }.into_any();
                                                };
                                                let (st_lbl, st_cls) = status_badge(&acc.status);
                                                let svc = acc.service_type.issuer_label();
                                                let has_2fa = if acc.clean_secret.is_empty() { "Không 2FA" } else { "Có 2FA" };
                                                let acc_edit = StoredValue::new(acc.clone());
                                                let del_id = StoredValue::new(acc.id.clone());
                                                let del_email = StoredValue::new(acc.email.clone());
                                                let on_soft_del = move |_| {
                                                    let msg = format!("Chuyển \"{}\" vào thùng rác 30 ngày?", del_email.get_value());
                                                    let ok = web_sys::window().and_then(|w| w.confirm_with_message(&msg).ok()).unwrap_or(false);
                                                    if !ok { return; }
                                                    let tid = del_id.get_value();
                                                    wasm_bindgen_futures::spawn_local(async move {
                                                        if delete_no_body::<serde_json::Value>(&format!("/api/accounts/{tid}")).await.is_ok() {
                                                            refresh_vault(state);
                                                            refresh_trash(state);
                                                            state.notify("Đã chuyển vào thùng rác", false);
                                                            load();
                                                        }
                                                    });
                                                };
                                                view! {
                                                    <div class="dup-member-row">
                                                        <div style="min-width:0;flex:1">
                                                            <div class="sensitive dup-member-email">{acc.email}</div>
                                                            <div class="dup-member-meta">
                                                                <span class="pill pill-info">{svc}</span>
                                                                <span class=st_cls>{st_lbl}</span>
                                                                <span class="admin-row-sub">{has_2fa}</span>
                                                            </div>
                                                        </div>
                                                        <div class="dup-member-actions">
                                                            <button type="button" class="btn btn-sm" on:click=move |_| state.show_add_edit.set(Some(Some(acc_edit.get_value())))>"Sửa"</button>
                                                            <button type="button" class="btn btn-sm btn-danger" on:click=on_soft_del>"Xóa"</button>
                                                        </div>
                                                    </div>
                                                }.into_any()
                                            }).collect_view()}
                                        </div>
                                        <div class="admin-row-sub">{format!("Khác biệt: {diff_txt}")}</div>
                                    </div>
                                }
                            }).collect_view()}
                        </div>
                    </Show>
                }.into_any()
            }}
        </div>
    }
}

#[component]
pub fn TrashPage(state: VaultState) -> impl IntoView {
    let query = RwSignal::new(String::new());
    let loading = RwSignal::new(false);

    let reload = move || {
        loading.set(true);
        refresh_trash(state);
        gloo_timers::callback::Timeout::new(350, move || loading.set(false)).forget();
    };
    reload();

    let restore_all = move |_| {
        let items = state.trash_accounts.get_untracked();
        if items.is_empty() {
            return;
        }
        let msg = format!("Khôi phục toàn bộ {} tài khoản từ thùng rác?", items.len());
        let ok = web_sys::window()
            .and_then(|w| w.confirm_with_message(&msg).ok())
            .unwrap_or(false);
        if !ok {
            return;
        }
        wasm_bindgen_futures::spawn_local(async move {
            let mut ok_cnt = 0usize;
            for acc in items {
                let url = format!("/api/accounts/{}/restore", acc.id);
                if send_json::<_, serde_json::Value>("POST", &url, &serde_json::json!({})).await.is_ok() {
                    ok_cnt += 1;
                }
            }
            refresh_trash(state);
            refresh_vault(state);
            state.notify(format!("Đã khôi phục {ok_cnt} tài khoản"), false);
        });
    };

    let empty_trash = move |_| {
        let items = state.trash_accounts.get_untracked();
        if items.is_empty() {
            return;
        }
        let msg = format!(
            "XÓA VĨNH VIỄN toàn bộ {} tài khoản trong thùng rác? Hành động này không thể hoàn tác.",
            items.len()
        );
        let ok = web_sys::window()
            .and_then(|w| w.confirm_with_message(&msg).ok())
            .unwrap_or(false);
        if !ok {
            return;
        }
        wasm_bindgen_futures::spawn_local(async move {
            let mut del_cnt = 0usize;
            for acc in items {
                let url = format!("/api/accounts/{}?hard=1", acc.id);
                if delete_no_body::<serde_json::Value>(&url).await.is_ok() {
                    del_cnt += 1;
                }
            }
            refresh_trash(state);
            state.notify(format!("Đã xóa vĩnh viễn {del_cnt} tài khoản"), false);
        });
    };

    view! {
        <div class="main-col">
            <div class="page-head">
                <div>
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                        <h2>"Thùng rác 30 ngày"</h2>
                        <span class="pill">{move || format!("{} mục", state.trash_accounts.get().len())}</span>
                    </div>
                    <p>"Tài khoản đã xóa mềm được giữ 30 ngày để khôi phục trước khi tự động xóa vĩnh viễn."</p>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap">
                    <button type="button" class="btn btn-sm" on:click=move |_| reload()>
                        <svg class="btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
                        <span>"Làm mới"</span>
                    </button>
                    <Show when=move || !state.trash_accounts.get().is_empty()>
                        <button type="button" class="btn btn-sm btn-live" on:click=restore_all>"Khôi phục tất cả"</button>
                        <button type="button" class="btn btn-sm btn-danger" on:click=empty_trash>"Dọn sạch"</button>
                    </Show>
                </div>
            </div>

            <Show when=move || !state.trash_accounts.get().is_empty()>
                <div class="admin-toolbar">
                    <input class="input admin-search" placeholder="Tìm email trong thùng rác..."
                        prop:value=move || query.get()
                        on:input=move |ev| query.set(event_target_value(&ev)) />
                </div>
            </Show>

            {move || {
                if loading.get() && state.trash_accounts.get().is_empty() {
                    return view! { <div class="glass-panel empty-state">"Đang tải thùng rác..."</div> }.into_any();
                }
                let q = query.get().trim().to_lowercase();
                let list: Vec<AccountRecord> = state
                    .trash_accounts
                    .get()
                    .into_iter()
                    .filter(|a| q.is_empty() || a.email.to_lowercase().contains(&q))
                    .collect();
                if state.trash_accounts.get().is_empty() {
                    return view! {
                        <div class="glass-panel empty-state empty-rich">
                            <svg class="empty-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
                            <strong>"Thùng rác đang trống"</strong>
                            <span>"Các tài khoản bạn xóa mềm sẽ xuất hiện tại đây trong vòng 30 ngày."</span>
                        </div>
                    }.into_any();
                }
                if list.is_empty() {
                    return view! { <div class="glass-panel empty-state">"Không có mục khớp từ khóa tìm kiếm."</div> }.into_any();
                }
                view! {
                    <div class="admin-list">
                        <For each=move || {
                            let q2 = query.get().trim().to_lowercase();
                            state.trash_accounts.get().into_iter().filter(|a| q2.is_empty() || a.email.to_lowercase().contains(&q2)).collect::<Vec<_>>()
                        } key=|a| a.id.clone() let:acc>
                            {
                                let id_r = acc.id.clone();
                                let id_p = acc.id.clone();
                                let email_p = acc.email.clone();
                                let del_txt = acc.deleted_at.map(format_ts).unwrap_or_else(|| "—".into());
                                let days_left = days_remaining_trash(acc.deleted_at);
                                let days_cls = match days_left {
                                    Some(d) if d <= 3 => "pill pill-die",
                                    Some(d) if d <= 10 => "pill pill-check",
                                    _ => "pill pill-info",
                                };
                                let on_restore = move |_| {
                                    let id = id_r.clone();
                                    wasm_bindgen_futures::spawn_local(async move {
                                        let url = format!("/api/accounts/{id}/restore");
                                        if send_json::<_, serde_json::Value>("POST", &url, &serde_json::json!({})).await.is_ok() {
                                            refresh_trash(state);
                                            refresh_vault(state);
                                            state.notify("Đã khôi phục tài khoản", false);
                                        }
                                    });
                                };
                                let on_purge = move |_| {
                                    let msg = format!("Xóa vĩnh viễn \"{email_p}\"? Không thể hoàn tác.");
                                    let ok = web_sys::window().and_then(|w| w.confirm_with_message(&msg).ok()).unwrap_or(false);
                                    if !ok { return; }
                                    let id = id_p.clone();
                                    wasm_bindgen_futures::spawn_local(async move {
                                        let url = format!("/api/accounts/{id}?hard=1");
                                        if delete_no_body::<serde_json::Value>(&url).await.is_ok() {
                                            refresh_trash(state);
                                            state.notify("Đã xóa vĩnh viễn", false);
                                        }
                                    });
                                };
                                view! {
                                    <div class="glass-panel admin-row">
                                        <div class="admin-row-main">
                                            <strong class="sensitive">{acc.email}</strong>
                                            <span class="pill pill-info">{acc.service_type.issuer_label()}</span>
                                            <span class="admin-row-sub">{format!("Xóa lúc: {del_txt}")}</span>
                                            {days_left.map(|d| view! {
                                                <span class=days_cls>{format!("Còn {d} ngày")}</span>
                                            })}
                                        </div>
                                        <div style="display:flex;gap:6px;flex-wrap:wrap">
                                            <button type="button" class="btn btn-sm btn-live" on:click=on_restore>"Khôi phục"</button>
                                            <button type="button" class="btn btn-sm btn-danger" on:click=on_purge>"Xóa hẳn"</button>
                                        </div>
                                    </div>
                                }
                            }
                        </For>
                    </div>
                }.into_any()
            }}
        </div>
    }
}

#[component]
pub fn AuditPage(state: VaultState) -> impl IntoView {
    let logs = RwSignal::new(Vec::<AuditLogEntry>::new());
    let loading = RwSignal::new(true);
    let cat_filter = RwSignal::new("all".to_string());
    let query = RwSignal::new(String::new());

    let load = move || {
        loading.set(true);
        wasm_bindgen_futures::spawn_local(async move {
            match get_json::<AuditResp>("/api/audit").await {
                Ok(r) => logs.set(r.logs),
                Err(e) => state.notify(e, true),
            }
            loading.set(false);
        });
    };
    load();

    view! {
        <div class="main-col">
            <div class="page-head">
                <div>
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                        <h2>"Nhật ký hoạt động"</h2>
                        <span class="pill">{move || format!("{} sự kiện", logs.get().len())}</span>
                    </div>
                    <p>"Lịch sử đăng nhập, chỉnh sửa tài khoản, xuất dữ liệu và thay đổi cấu hình bảo mật."</p>
                </div>
                <button type="button" class="btn btn-sm" on:click=move |_| load()>
                    <svg class="btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
                    <span>"Làm mới"</span>
                </button>
            </div>

            <Show when=move || !logs.get().is_empty()>
                <div class="admin-toolbar">
                    <div class="chip-row">
                        {["all", "auth", "account", "backup", "security"].into_iter().map(|cat| {
                            let label = match cat {
                                "all" => "Tất cả",
                                "auth" => "Đăng nhập",
                                "account" => "Tài khoản",
                                "backup" => "Sao lưu",
                                "security" => "Bảo mật",
                                _ => cat,
                            };
                            let cat_cnt = move || {
                                if cat == "all" {
                                    logs.get().len()
                                } else {
                                    logs.get().iter().filter(|l| audit_category(&l.event_type) == cat).count()
                                }
                            };
                            view! {
                                <Show when=move || cat == "all" || cat_cnt() != 0 || cat_filter.get() == cat>
                                    <button type="button"
                                        class=move || if cat_filter.get() == cat { "chip active" } else { "chip" }
                                        on:click=move |_| cat_filter.set(cat.into())>
                                        {move || format!("{label} ({})", cat_cnt())}
                                    </button>
                                </Show>
                            }
                        }).collect_view()}
                    </div>
                    <input class="input admin-search" placeholder="Tìm email, sự kiện hoặc chi tiết..."
                        prop:value=move || query.get()
                        on:input=move |ev| query.set(event_target_value(&ev)) />
                </div>
            </Show>

            {move || {
                if loading.get() && logs.get().is_empty() {
                    return view! { <div class="glass-panel empty-state">"Đang tải nhật ký hoạt động..."</div> }.into_any();
                }
                let cf = cat_filter.get();
                let q = query.get().trim().to_lowercase();
                let accounts = state.accounts.get();
                let trash = state.trash_accounts.get();

                let resolved: Vec<(AuditLogEntry, String, String, String)> = logs
                    .get()
                    .into_iter()
                    .filter(|l| cf == "all" || audit_category(&l.event_type) == cf)
                    .map(|l| {
                        let (lbl, _cls) = audit_event_label(&l.event_type);
                        let target_disp = match l.target_id.as_deref() {
                            Some(id) if !id.is_empty() => {
                                accounts
                                    .iter()
                                    .chain(trash.iter())
                                    .find(|a| a.id == id)
                                    .map(|a| a.email.clone())
                                    .unwrap_or_else(|| {
                                        let short: String = id.chars().take(8).collect();
                                        format!("{short}…")
                                    })
                            }
                            _ => "—".into(),
                        };
                        let detail = format_audit_detail(&l.meta_json);
                        (l, lbl.to_string(), target_disp, detail)
                    })
                    .filter(|(_, lbl, target, detail)| {
                        q.is_empty()
                            || lbl.to_lowercase().contains(&q)
                            || target.to_lowercase().contains(&q)
                            || detail.to_lowercase().contains(&q)
                    })
                    .collect();

                if resolved.is_empty() {
                    return view! {
                        <div class="glass-panel empty-state empty-rich">
                            <svg class="empty-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h11M9 12h11M9 19h11M4 5h.01M4 12h.01M4 19h.01" /></svg>
                            <strong>"Không có bản ghi nhật ký phù hợp"</strong>
                            <span>"Thử đổi bộ lọc hoặc xóa từ khóa tìm kiếm."</span>
                        </div>
                    }.into_any();
                }

                let rows_for_cards = resolved.clone();

                view! {
                    <div class="glass-panel view-table-wrap audit-desktop">
                        <table class="vault-table audit-table">
                            <thead>
                                <tr>
                                    <th style="width:200px">"Sự kiện"</th>
                                    <th style="width:260px">"Mục tiêu"</th>
                                    <th>"Chi tiết"</th>
                                    <th style="width:150px">"Thời gian"</th>
                                </tr>
                            </thead>
                            <tbody>
                                {resolved.into_iter().map(|(l, lbl, target, detail)| {
                                    let (_, ev_cls) = audit_event_label(&l.event_type);
                                    let raw_id = l.target_id.clone().unwrap_or_default();
                                    let is_email = target.contains('@');
                                    let t_cls = if is_email { "sensitive audit-target" } else { "audit-meta" };
                                    let detail_title = detail.clone();
                                    view! {
                                        <tr>
                                            <td><span class=ev_cls>{lbl}</span></td>
                                            <td class=t_cls title=raw_id>{target}</td>
                                            <td class="audit-detail-cell" title=detail_title>{detail}</td>
                                            <td class="audit-time">{format_ts(l.created_at)}</td>
                                        </tr>
                                    }
                                }).collect_view()}
                            </tbody>
                        </table>
                    </div>

                    <div class="admin-list audit-mobile">
                        {rows_for_cards.into_iter().map(|(l, lbl, target, detail)| {
                            let (_, ev_cls) = audit_event_label(&l.event_type);
                            let has_detail = detail != "—";
                            view! {
                                <div class="glass-panel audit-card">
                                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                                        <span class=ev_cls>{lbl}</span>
                                        <span class="audit-time">{format_ts(l.created_at)}</span>
                                    </div>
                                    <div class="sensitive" style="font-size:13px;font-weight:600;word-break:break-all">{target}</div>
                                    {has_detail.then(|| view! { <div class="admin-row-sub">{detail}</div> })}
                                </div>
                            }
                        }).collect_view()}
                    </div>
                }.into_any()
            }}
        </div>
    }
}
