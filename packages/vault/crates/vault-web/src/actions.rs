use crate::api::client::{get_json, send_json};
use crate::state::VaultState;
use leptos::prelude::*;
use serde::Deserialize;
use vault_core::models::{AccountRecord, Space};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AccountsResp {
    accounts: Vec<AccountRecord>,
    #[serde(default)]
    is_decoy: bool,
    #[serde(default)]
    server_time: i64,
}

#[derive(Deserialize)]
struct SpacesResp {
    spaces: Vec<Space>,
}

pub fn refresh_vault(state: VaultState) {
    wasm_bindgen_futures::spawn_local(async move {
        if let Ok(resp) = get_json::<AccountsResp>("/api/accounts").await {
            if resp.server_time > 0 {
                state
                    .time_offset_ms
                    .set(resp.server_time - (js_sys::Date::now() as i64));
            }
            state.is_decoy.set(resp.is_decoy);
            state.accounts.set(resp.accounts);
        }
        if let Ok(resp) = get_json::<SpacesResp>("/api/spaces").await {
            state.spaces.set(resp.spaces);
        }
    });
}

pub fn refresh_trash(state: VaultState) {
    wasm_bindgen_futures::spawn_local(async move {
        if let Ok(resp) = get_json::<AccountsResp>("/api/accounts?trash=1").await {
            state.trash_accounts.set(resp.accounts);
        }
    });
}

pub fn logout_now(state: VaultState) {
    wasm_bindgen_futures::spawn_local(async move {
        let _ = send_json::<serde_json::Value, serde_json::Value>(
            "POST",
            "/api/auth/logout",
            &serde_json::json!({}),
        )
        .await;
        state.authenticated.set(false);
        state.accounts.set(Vec::new());
        state.selected_ids.set(Vec::new());
    });
}
