# 2FA Mail Vault (Nested Workspace in WinKit)

Đây là Cargo workspace lồng (nested Cargo workspace) của module **2FA Mail Vault** nằm trong `packages/vault/` của **WinKit** (tách riêng khỏi `src-tauri/`):
- `crates/vault-core`: Models, TOTP/HOTP (SHA-1/256/512, 6/8 số, 30/60s), `otpauth://` & `otpauth-migration://` protobuf, bulk parser/templates, duplicate diff, password generator, health report, `.vault.enc` AES-256-GCM archive, SVG QR encoder.
- `crates/vault-worker`: Cloudflare Worker (`workers-rs` 0.9) tương thích ngược AES-256-GCM, `session_version` revocation, rate-limit `change-pin`, Spaces, Version History, Soft-Delete 30 ngày, Snapshots (D1/R2), Audit Log, One-Time Share, Duress/Decoy Vault, Telegram Alerts, Cron `0 2 * * *`.
- `crates/vault-web`: Leptos 0.8 CSR WASM, 3 chế độ xem (`Lưới` / `Hàng ngang` / `Bảng`), Backup Codes, Bulk Actions, Command Palette `Ctrl+K`, Queue Copy, Privacy Blur, Auto-lock 5 phút, Xóa clipboard 45 giây.
- `migrations/`: Schema SQL cho Cloudflare D1.

## Cấu hình Cloudflare Worker

Trước khi deploy hoặc chạy local với Wrangler, sao chép file cấu hình mẫu và điền domain, `zone_id`, và `database_id` của bạn (`wrangler.jsonc` đã được đưa vào `.gitignore` để tránh commit ID thực):

```powershell
Copy-Item crates\vault-worker\wrangler.jsonc.example crates\vault-worker\wrangler.jsonc
```

## Lệnh build & test

Chạy bên trong `packages/vault/`:

```powershell
cargo test -p vault-core

# Tùy chọn (với toolchain GNU nếu môi trường có mingw64):
# $env:Path = "C:\tools\mingw64\bin;$env:Path"
# $env:RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-gnu"
# cargo test -p vault-core -p vault-worker

cd crates\vault-web
trunk build --release

cd ..\vault-worker
npx wrangler deploy
```
