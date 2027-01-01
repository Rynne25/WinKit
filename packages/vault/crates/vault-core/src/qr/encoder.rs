use qrcodegen::{QrCode, QrCodeEcc};

pub fn render_qr_svg(content: &str, border: i32) -> Result<String, String> {
    let qr = QrCode::encode_text(content, QrCodeEcc::Medium)
        .map_err(|e| format!("Không thể tạo mã QR: {e:?}"))?;
    let size = qr.size();
    let total = size + border * 2;
    let mut path = String::new();

    for y in 0..size {
        for x in 0..size {
            if qr.get_module(x, y) {
                path.push_str(&format!("M{},{}h1v1h-1z ", x + border, y + border));
            }
        }
    }

    Ok(format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total} {total}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ffffff"/><path d="{path}" fill="#0b0614"/></svg>"##
    ))
}
