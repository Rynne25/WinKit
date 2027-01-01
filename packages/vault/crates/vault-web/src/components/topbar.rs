use crate::actions::{logout_now, refresh_vault};
use crate::state::{Page, VaultState};
use leptos::prelude::*;

#[component]
pub fn Topbar(state: VaultState) -> impl IntoView {
    let rem = move || 30 - (state.now_sec.get() % 30);
    let pct = move || format!("{}%", (rem() as f64 / 30.0) * 100.0);

    view! {
        <header class="topbar glass-panel">
            <div class="topbar-inner">
                <div class="brand-group">
                    <div class="brand-mark" aria-hidden="true">
                        <svg viewBox="0 0 24 24">
                            <path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3z" />
                            <path d="M9.5 12l1.8 1.8 3.4-3.6" />
                        </svg>
                    </div>
                    <span class="brand-title">"Kho 2FA"</span>
                    <span class="pill tabular" title="Tổng số tài khoản">{move || format!("{}", state.accounts.get().len())}</span>
                    <span class="pill pill-info tabular" title="Thời gian còn lại của mã hiện tại">{move || format!("{}s", rem())}</span>
                    <Show when=move || state.is_decoy.get()>
                        <span class="pill pill-check">"Kho giả"</span>
                    </Show>
                </div>

                <button
                    class="cmd-trigger"
                    type="button"
                    aria-label="Mở tìm nhanh"
                    on:click=move |_| state.show_palette.set(true)
                >
                    <span class="cmd-trigger-left">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <circle cx="11" cy="11" r="7" />
                            <path d="M20 20l-3.5-3.5" />
                        </svg>
                        <span>"Tìm nhanh email, thẻ, lệnh..."</span>
                    </span>
                    <span class="kbd-pill">"Ctrl K"</span>
                </button>

                <div class="top-actions">
                    <button
                        class="icon-btn cmd-trigger-mobile"
                        type="button"
                        title="Tìm nhanh (Ctrl+K)"
                        aria-label="Tìm nhanh"
                        on:click=move |_| state.show_palette.set(true)
                    >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <circle cx="11" cy="11" r="7" />
                            <path d="M20 20l-3.5-3.5" />
                        </svg>
                    </button>

                    <button
                        class=move || if state.privacy_blur.get() { "icon-btn active" } else { "icon-btn" }
                        type="button"
                        title=move || if state.privacy_blur.get() { "Hiện nội dung" } else { "Che mờ màn hình" }
                        aria-label="Che mờ màn hình"
                        on:click=move |_| {
                            let cur = state.privacy_blur.get();
                            state.privacy_blur.set(!cur);
                        }
                    >
                        {move || if state.privacy_blur.get() {
                            view! {
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M3 3l18 18" />
                                    <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                                    <path d="M9.9 5.2A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1" />
                                    <path d="M6.6 6.6C4.2 8.2 2 12 2 12s3.5 7 10 7a10.9 10.9 0 0 0 4.4-.9" />
                                </svg>
                            }.into_any()
                        } else {
                            view! {
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                                    <circle cx="12" cy="12" r="3" />
                                </svg>
                            }.into_any()
                        }}
                    </button>

                    <Show when=move || !state.is_decoy.get()>
                        <span class="topbar-sep" aria-hidden="true"></span>

                        <button
                            class="btn btn-primary btn-add"
                            type="button"
                            title="Thêm tài khoản mới"
                            on:click=move |_| state.show_add_edit.set(Some(None))
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M12 5v14M5 12h14" />
                            </svg>
                            <span>"Thêm tài khoản"</span>
                        </button>

                        <button
                            class="icon-btn"
                            type="button"
                            title="Nhập dữ liệu"
                            aria-label="Nhập dữ liệu"
                            on:click=move |_| state.show_import.set(true)
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M12 3v12" />
                                <path d="M7 10l5 5 5-5" />
                                <path d="M4 20h16" />
                            </svg>
                        </button>

                        <button
                            class="icon-btn"
                            type="button"
                            title="Xuất dữ liệu"
                            aria-label="Xuất dữ liệu"
                            on:click=move |_| state.show_export.set(true)
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M12 15V3" />
                                <path d="M7 8l5-5 5 5" />
                                <path d="M4 20h16" />
                            </svg>
                        </button>
                    </Show>

                    <button
                        class="icon-btn"
                        type="button"
                        title="Đồng bộ dữ liệu"
                        aria-label="Đồng bộ dữ liệu"
                        on:click=move |_| {
                            refresh_vault(state);
                            state.page.set(Page::Vault);
                            state.notify("Đã đồng bộ dữ liệu", false);
                        }
                    >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                            <path d="M21 3v6h-6" />
                        </svg>
                    </button>

                    <button
                        class="icon-btn danger"
                        type="button"
                        title="Khóa kho"
                        aria-label="Khóa kho"
                        on:click=move |_| logout_now(state)
                    >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <rect x="4" y="11" width="16" height="10" rx="2" />
                            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                        </svg>
                    </button>
                </div>
            </div>
            <div class="progress-track">
                <div class="progress-fill" style:width=pct></div>
            </div>
        </header>
    }
}
