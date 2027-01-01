use winreg::enums::{
    HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, HKEY_USERS, KEY_READ, KEY_WRITE,
    REG_BINARY, REG_DWORD, REG_EXPAND_SZ, REG_MULTI_SZ, REG_QWORD,
};
use winreg::{RegKey, RegValue};

#[derive(Debug, Clone)]
pub struct RegistryTarget {
    pub hive_name: String,
    pub subkey: String,
    pub value_name: String,
    pub reg_type: String,
}

#[derive(Debug, Clone)]
pub struct RegistryValueState {
    pub exists: bool,
    pub reg_type: Option<String>,
    pub data: Option<String>,
}

/// Parses catalog target format: `HIVE\SubKey|ValueName|REG_TYPE`
/// Special value name `(Default)` maps to the unnamed default value (`""`).
pub fn parse_target(target: &str) -> Result<RegistryTarget, String> {
    let mut parts = target.splitn(3, '|');
    let path_part = parts
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Định dạng mục cấu hình không hợp lệ (thiếu đường dẫn).".to_string())?;
    let value_part = parts
        .next()
        .map(str::trim)
        .ok_or_else(|| "Định dạng mục cấu hình không hợp lệ (thiếu tên khóa).".to_string())?;
    let type_part = parts
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("REG_SZ")
        .to_ascii_uppercase();

    let (hive_raw, subkey_raw) = path_part
        .split_once('\\')
        .ok_or_else(|| "Đường dẫn cấu hình hệ thống thiếu nhánh gốc.".to_string())?;

    let hive_name = normalize_hive_name(hive_raw)?;
    let value_name = if value_part.eq_ignore_ascii_case("(Default)") || value_part == "@" {
        String::new()
    } else {
        value_part.to_string()
    };

    Ok(RegistryTarget {
        hive_name,
        subkey: subkey_raw.to_string(),
        value_name,
        reg_type: type_part,
    })
}

fn normalize_hive_name(raw: &str) -> Result<String, String> {
    match raw.to_ascii_uppercase().as_str() {
        "HKCU" | "HKEY_CURRENT_USER" => Ok("HKCU".to_string()),
        "HKLM" | "HKEY_LOCAL_MACHINE" => Ok("HKLM".to_string()),
        "HKCR" | "HKEY_CLASSES_ROOT" => Ok("HKCR".to_string()),
        "HKU" | "HKEY_USERS" => Ok("HKU".to_string()),
        _ => Err(format!("Nhánh cấu hình không được hỗ trợ: {raw}")),
    }
}

fn open_hive(hive_name: &str) -> Result<RegKey, String> {
    match hive_name {
        "HKCU" => Ok(RegKey::predef(HKEY_CURRENT_USER)),
        "HKLM" => Ok(RegKey::predef(HKEY_LOCAL_MACHINE)),
        "HKCR" => Ok(RegKey::predef(HKEY_CLASSES_ROOT)),
        "HKU" => Ok(RegKey::predef(HKEY_USERS)),
        _ => Err("Nhánh cấu hình không hợp lệ.".to_string()),
    }
}

pub fn read_value(target: &RegistryTarget) -> Result<RegistryValueState, String> {
    let hive = open_hive(&target.hive_name)?;
    let key = match hive.open_subkey_with_flags(&target.subkey, KEY_READ) {
        Ok(k) => k,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return Ok(RegistryValueState {
                exists: false,
                reg_type: None,
                data: None,
            });
        }
        Err(err) => {
            return Err(format!("Không thể đọc cấu hình hệ thống: {err}"));
        }
    };

    let raw = match key.get_raw_value(&target.value_name) {
        Ok(v) => v,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return Ok(RegistryValueState {
                exists: false,
                reg_type: None,
                data: None,
            });
        }
        Err(err) => {
            return Err(format!("Không thể truy xuất giá trị cấu hình: {err}"));
        }
    };

    let (reg_type, data) = decode_reg_value(&raw);
    Ok(RegistryValueState {
        exists: true,
        reg_type: Some(reg_type),
        data: Some(data),
    })
}

pub fn write_value(target: &RegistryTarget, reg_type: &str, value: &str) -> Result<(), String> {
    if value == "__DELETE__" {
        return delete_value(target);
    }

    let hive = open_hive(&target.hive_name)?;
    let (key, _) = hive
        .create_subkey_with_flags(&target.subkey, KEY_WRITE | KEY_READ)
        .map_err(|err| format!("Không thể mở hoặc tạo mục cấu hình: {err}"))?;

    match reg_type.to_ascii_uppercase().as_str() {
        "REG_DWORD" => {
            let parsed = parse_u32(value)?;
            key.set_value(&target.value_name, &parsed)
                .map_err(|err| format!("Không thể lưu giá trị số 32-bit: {err}"))?;
        }
        "REG_QWORD" => {
            let parsed = parse_u64(value)?;
            key.set_value(&target.value_name, &parsed)
                .map_err(|err| format!("Không thể lưu giá trị số 64-bit: {err}"))?;
        }
        "REG_EXPAND_SZ" => {
            let mut bytes = encode_utf16_z(value);
            let reg_val = RegValue {
                bytes: std::mem::take(&mut bytes),
                vtype: REG_EXPAND_SZ,
            };
            key.set_raw_value(&target.value_name, &reg_val)
                .map_err(|err| format!("Không thể lưu giá trị chuỗi mở rộng: {err}"))?;
        }
        "REG_MULTI_SZ" => {
            let mut bytes = Vec::new();
            for line in value.split('\n') {
                bytes.extend(encode_utf16_z(line));
            }
            bytes.extend_from_slice(&[0, 0]);
            let reg_val = RegValue {
                bytes,
                vtype: REG_MULTI_SZ,
            };
            key.set_raw_value(&target.value_name, &reg_val)
                .map_err(|err| format!("Không thể lưu danh sách chuỗi: {err}"))?;
        }
        "REG_BINARY" => {
            let bytes = decode_hex(value)?;
            let reg_val = RegValue {
                bytes,
                vtype: REG_BINARY,
            };
            key.set_raw_value(&target.value_name, &reg_val)
                .map_err(|err| format!("Không thể lưu dữ liệu nhị phân: {err}"))?;
        }
        _ => {
            key.set_value(&target.value_name, &value)
                .map_err(|err| format!("Không thể lưu giá trị cấu hình: {err}"))?;
        }
    }

    Ok(())
}

pub fn delete_value(target: &RegistryTarget) -> Result<(), String> {
    let hive = open_hive(&target.hive_name)?;
    let key = match hive.open_subkey_with_flags(&target.subkey, KEY_WRITE) {
        Ok(k) => k,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(err) => return Err(format!("Không thể mở mục cấu hình để xóa: {err}")),
    };

    match key.delete_value(&target.value_name) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("Không thể xóa giá trị cấu hình: {err}")),
    }
}

pub fn restore_state(
    target: &RegistryTarget,
    existed: bool,
    previous_type: Option<&str>,
    previous_value: Option<&str>,
) -> Result<(), String> {
    if !existed {
        return delete_value(target);
    }

    let reg_type = previous_type.unwrap_or(&target.reg_type);
    let value = previous_value.unwrap_or("");
    write_value(target, reg_type, value)
}

pub fn values_match(state: &RegistryValueState, target_type: &str, apply_value: &str) -> bool {
    if apply_value == "__DELETE__" {
        return !state.exists;
    }
    if !state.exists {
        return false;
    }
    let Some(actual) = state.data.as_deref() else {
        return false;
    };

    match target_type.to_ascii_uppercase().as_str() {
        "REG_DWORD" => match (parse_u32(actual), parse_u32(apply_value)) {
            (Ok(a), Ok(b)) => a == b,
            _ => actual == apply_value,
        },
        "REG_QWORD" => match (parse_u64(actual), parse_u64(apply_value)) {
            (Ok(a), Ok(b)) => a == b,
            _ => actual == apply_value,
        },
        _ => actual == apply_value,
    }
}

fn decode_reg_value(raw: &RegValue) -> (String, String) {
    match raw.vtype {
        REG_DWORD => {
            let mut buf = [0u8; 4];
            let len = raw.bytes.len().min(4);
            buf[..len].copy_from_slice(&raw.bytes[..len]);
            ("REG_DWORD".to_string(), u32::from_le_bytes(buf).to_string())
        }
        REG_QWORD => {
            let mut buf = [0u8; 8];
            let len = raw.bytes.len().min(8);
            buf[..len].copy_from_slice(&raw.bytes[..len]);
            ("REG_QWORD".to_string(), u64::from_le_bytes(buf).to_string())
        }
        REG_EXPAND_SZ => ("REG_EXPAND_SZ".to_string(), decode_utf16(&raw.bytes)),
        REG_MULTI_SZ => {
            let s = decode_utf16(&raw.bytes);
            let lines: Vec<&str> = s.split('\0').filter(|p| !p.is_empty()).collect();
            ("REG_MULTI_SZ".to_string(), lines.join("\n"))
        }
        REG_BINARY => ("REG_BINARY".to_string(), encode_hex(&raw.bytes)),
        _ => ("REG_SZ".to_string(), decode_utf16(&raw.bytes)),
    }
}

fn decode_utf16(bytes: &[u8]) -> String {
    let u16s: Vec<u16> = bytes
        .chunks_exact(2)
        .map(|chunk| u16::from_le_bytes([chunk[0], chunk[1]]))
        .collect();
    let s = String::from_utf16_lossy(&u16s);
    s.trim_end_matches('\0').to_string()
}

fn encode_utf16_z(s: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity((s.len() + 1) * 2);
    for unit in s.encode_utf16() {
        out.extend_from_slice(&unit.to_le_bytes());
    }
    out.extend_from_slice(&[0, 0]);
    out
}

fn encode_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(out, "{b:02x}");
    }
    out
}

fn decode_hex(hex: &str) -> Result<Vec<u8>, String> {
    let clean: String = hex.chars().filter(|c| !c.is_whitespace()).collect();
    if !clean.len().is_multiple_of(2) {
        return Err("Dữ liệu nhị phân không đúng định dạng.".to_string());
    }
    (0..clean.len())
        .step_by(2)
        .map(|i| {
            u8::from_str_radix(&clean[i..i + 2], 16)
                .map_err(|_| "Ký tự nhị phân không hợp lệ.".to_string())
        })
        .collect()
}

fn parse_u32(input: &str) -> Result<u32, String> {
    let trimmed = input.trim();
    if let Some(hex) = trimmed
        .strip_prefix("0x")
        .or_else(|| trimmed.strip_prefix("0X"))
    {
        u32::from_str_radix(hex, 16).map_err(|_| "Giá trị số không hợp lệ.".to_string())
    } else {
        trimmed
            .parse::<u32>()
            .map_err(|_| "Giá trị số không hợp lệ.".to_string())
    }
}

fn parse_u64(input: &str) -> Result<u64, String> {
    let trimmed = input.trim();
    if let Some(hex) = trimmed
        .strip_prefix("0x")
        .or_else(|| trimmed.strip_prefix("0X"))
    {
        u64::from_str_radix(hex, 16).map_err(|_| "Giá trị số không hợp lệ.".to_string())
    } else {
        trimmed
            .parse::<u64>()
            .map_err(|_| "Giá trị số không hợp lệ.".to_string())
    }
}
