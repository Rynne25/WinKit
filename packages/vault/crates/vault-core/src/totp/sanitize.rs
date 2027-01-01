use crate::models::BackupCode;

const BASE32_ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CleanedSecret {
    pub cleaned: String,
    pub stripped: String,
}

pub fn clean_secret(raw: &str) -> CleanedSecret {
    let mut cleaned = String::new();
    let mut stripped = String::new();
    for ch in raw.chars() {
        if ch.is_whitespace() || ch == '=' || ch == '-' {
            continue;
        }
        let up = ch.to_ascii_uppercase();
        if up.is_ascii() && BASE32_ALPHABET.contains(&(up as u8)) {
            cleaned.push(up);
        } else {
            stripped.push(ch);
        }
    }
    CleanedSecret { cleaned, stripped }
}

pub fn base32_decode(raw: &str) -> Result<Vec<u8>, String> {
    let clean = clean_secret(raw).cleaned;
    if clean.is_empty() {
        return Err("Secret Base32 trống hoặc không hợp lệ".to_string());
    }
    let mut bits: u32 = 0;
    let mut buffer: u32 = 0;
    let mut out = Vec::with_capacity((clean.len() * 5) / 8);

    for b in clean.bytes() {
        let val = BASE32_ALPHABET
            .iter()
            .position(|&c| c == b)
            .ok_or_else(|| format!("Ký tự Base32 không hợp lệ: {}", b as char))? as u32;
        buffer = (buffer << 5) | val;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            out.push(((buffer >> bits) & 0xff) as u8);
        }
    }
    Ok(out)
}

pub fn base32_encode(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    let mut out = String::with_capacity((bytes.len() * 8 + 4) / 5);
    let mut buffer: u32 = 0;
    let mut bits: u32 = 0;

    for &b in bytes {
        buffer = (buffer << 8) | (b as u32);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            let idx = ((buffer >> bits) & 0x1f) as usize;
            out.push(BASE32_ALPHABET[idx] as char);
        }
    }
    if bits > 0 {
        let idx = ((buffer << (5 - bits)) & 0x1f) as usize;
        out.push(BASE32_ALPHABET[idx] as char);
    }
    out
}

pub fn sanitize_backup_codes(raw: &[BackupCode]) -> Vec<BackupCode> {
    let mut out = Vec::new();
    let mut seen = Vec::new();
    for item in raw {
        let trimmed = item.code.trim().trim_matches('-').trim();
        if trimmed.is_empty()
            || !trimmed
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == ' ')
        {
            continue;
        }
        let alnum: String = trimmed
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .collect();
        if !alnum.chars().any(|c| c.is_ascii_digit()) {
            continue;
        }
        let (key, formatted) = if alnum.len() == 8 && alnum.chars().all(|c| c.is_ascii_digit()) {
            (alnum.clone(), format!("{} {}", &alnum[..4], &alnum[4..]))
        } else if (6..=32).contains(&alnum.len()) {
            let compact: String = trimmed.chars().filter(|c| !c.is_ascii_whitespace()).collect();
            let normalized = compact.trim_matches('-').to_string();
            if normalized.is_empty() {
                continue;
            }
            (alnum.to_ascii_lowercase(), normalized)
        } else {
            continue;
        };
        if seen.iter().any(|s: &String| s == &key) {
            continue;
        }
        seen.push(key);
        out.push(BackupCode {
            code: formatted,
            used: item.used,
        });
        if out.len() >= 32 {
            break;
        }
    }
    out
}

pub fn parse_backup_codes_text(text: &str) -> Vec<BackupCode> {
    let mut items = Vec::new();
    for line in text.lines() {
        let trimmed = line
            .trim()
            .trim_start_matches(|c: char| c == '-' || c == '*' || c == '•' || c == '·')
            .trim();
        if trimmed.is_empty() {
            continue;
        }
        let digits_only_line = trimmed
            .chars()
            .all(|c| c.is_ascii_digit() || c == ' ' || c == '-');
        if digits_only_line {
            let mut digits = String::new();
            for ch in trimmed.chars() {
                if ch.is_ascii_digit() {
                    digits.push(ch);
                    if digits.len() == 8 {
                        items.push(BackupCode {
                            code: format!("{} {}", &digits[..4], &digits[4..]),
                            used: false,
                        });
                        digits.clear();
                    }
                } else if ch != ' ' && ch != '-' && !digits.is_empty() {
                    digits.clear();
                }
            }
        } else {
            for token in trimmed.split(|c: char| c.is_whitespace() || c == ',' || c == ';') {
                let clean_tok = token
                    .trim_matches(|c: char| matches!(c, '•' | '·' | '*' | '-'))
                    .trim();
                if !clean_tok.is_empty() {
                    items.push(BackupCode {
                        code: clean_tok.to_string(),
                        used: false,
                    });
                }
            }
        }
    }
    sanitize_backup_codes(&items)
}

pub fn format_secret_grouped(raw: &str) -> String {
    let clean = clean_secret(raw).cleaned;
    clean
        .as_bytes()
        .chunks(4)
        .map(|chunk| std::str::from_utf8(chunk).unwrap_or_default())
        .collect::<Vec<_>>()
        .join(" ")
}
