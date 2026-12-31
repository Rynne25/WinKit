# WinKit

Công cụ thiết lập, tối ưu và bảo trì Windows 10/11 nhẹ, giao diện tiếng Việt, kính mờ Mica/Acrylic theo chủ đề hệ thống.

## Cấu trúc chính

- `config.json`: cấu hình đường dẫn catalog online trên GitHub và thời gian chờ.
- `catalog/`: bộ dữ liệu mẫu JSON (`manifest.json`, `apps.json`, `tweaks.json`, `runtimes.json`, `tools.json`, `presets.json`).
- `src/`: giao diện React 19 + TypeScript + Tailwind CSS v4 + Framer Motion + Lucide React.
- `src-tauri/`: backend Tauri v2 (Rust), tự động yêu cầu quyền Administrator (UAC) và áp dụng hiệu ứng Mica/Acrylic.
- `CONTRACTS.md`: hợp đồng IPC giữa backend Rust và frontend TypeScript.

## Đưa `catalog/` lên GitHub và cập nhật `config.json`

WinKit tải danh mục phần mềm, tinh chỉnh, runtime, công cụ và preset **trực tuyến** từ GitHub Raw để bạn cập nhật nội dung bất kỳ lúc nào mà không cần build lại ứng dụng.

1. Tạo một repository GitHub công khai (ví dụ: `winkit-catalog`).
2. Sao chép toàn bộ thư mục `catalog/` vào gốc repository đó và push lên nhánh `main`:
   ```bash
   git init
   git add catalog/
   git commit -m "chore: initial winkit catalog"
   git branch -M main
   git remote add origin https://github.com/<ten-cua-ban>/winkit-catalog.git
   git push -u origin main
   ```
3. Kiểm tra đường dẫn raw mở được trên trình duyệt:
   ```text
   https://raw.githubusercontent.com/<ten-cua-ban>/winkit-catalog/main/catalog/manifest.json
   ```
4. Cập nhật `catalogBaseUrl` trong tệp `config.json` (nằm cạnh `WinKit.exe` hoặc tại gốc dự án khi chạy dev):
   ```json
   {
     "appName": "WinKit",
     "version": "0.1.0",
     "catalogBaseUrl": "https://raw.githubusercontent.com/<ten-cua-ban>/winkit-catalog/main/catalog",
     "catalogTimeoutSeconds": 10
   }
   ```
5. Khi cập nhật dữ liệu trên GitHub:
   - Chỉnh sửa các tệp trong `catalog/` (`apps.json`, `tweaks.json`, `runtimes.json`, `tools.json`, `presets.json`).
   - Tăng `version` và cập nhật `updatedAt` trong `catalog/manifest.json`.
   - Push lên nhánh `main`. Người dùng chỉ cần mở lại WinKit hoặc bấm **Tải lại** để nhận dữ liệu mới.

### Lưu ý khi tự thêm mục vào `catalog/`

- `apps.json`: dùng `wingetId` chính xác (kiểm tra bằng `winget show <id>`). `summary` nên ngắn gọn 1 dòng dễ hiểu.
- `tweaks.json`: mô tả `name` và `summary` thân thiện cho người mới. Ứng dụng sẽ tự ẩn khóa registry/lệnh kỹ thuật khỏi giao diện.
- `presets.json`: tham chiếu đúng `id` từ `apps.json`, `tweaks.json`, `runtimes.json`.

## Phát triển & Build

Yêu cầu: Node.js 20+, pnpm, Rust toolchain (MSVC), WebView2 Runtime.

```bash
pnpm install
pnpm build
cd src-tauri && cargo check
cd src-tauri && cargo test --no-default-features --lib
pnpm tauri:dev
pnpm tauri:build
```

Tệp thực thi sau khi build nằm trong `src-tauri/target/release/` và đã nhúng manifest UAC `requireAdministrator` (bật mặc định qua feature `require-admin`). `config.json` được tự động đóng gói trong `bundle.resources` khi chạy `pnpm tauri:build` và vẫn có thể chỉnh sửa cạnh `WinKit.exe`.
