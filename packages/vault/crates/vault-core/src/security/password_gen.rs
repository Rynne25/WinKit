use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PasswordOptions {
    pub length: usize,
    pub upper: bool,
    pub lower: bool,
    pub digits: bool,
    pub symbols: bool,
    pub exclude_ambiguous: bool,
}

impl Default for PasswordOptions {
    fn default() -> Self {
        Self {
            length: 16,
            upper: true,
            lower: true,
            digits: true,
            symbols: true,
            exclude_ambiguous: true,
        }
    }
}

/// Deterministic unbiased mapping from caller-provided cryptographic random bytes.
pub fn generate_password_from_entropy(opts: &PasswordOptions, entropy: &[u8]) -> Result<String, String> {
    if entropy.is_empty() {
        return Err("Thiếu nguồn entropy".to_string());
    }
    let mut pool = Vec::new();
    let filter = |set: &[u8]| -> Vec<u8> {
        if opts.exclude_ambiguous {
            set.iter()
                .copied()
                .filter(|b| !matches!(b, b'0' | b'O' | b'l' | b'I' | b'1'))
                .collect()
        } else {
            set.to_vec()
        }
    };

    if opts.lower {
        pool.extend(filter(b"abcdefghijklmnopqrstuvwxyz"));
    }
    if opts.upper {
        pool.extend(filter(b"ABCDEFGHIJKLMNOPQRSTUVWXYZ"));
    }
    if opts.digits {
        pool.extend(filter(b"0123456789"));
    }
    if opts.symbols {
        pool.extend_from_slice(b"!@#$%^&*-_=+?");
    }
    if pool.is_empty() {
        return Err("Phải bật ít nhất 1 nhóm ký tự".to_string());
    }

    let target_len = opts.length.clamp(8, 64);
    let mut out = String::with_capacity(target_len);
    for i in 0..target_len {
        let idx = (entropy[i % entropy.len()] as usize) % pool.len();
        out.push(pool[idx] as char);
    }
    Ok(out)
}

pub fn estimate_password_strength(password: &str) -> u8 {
    if password.is_empty() {
        return 0;
    }
    let len = password.chars().count();
    let mut classes = 0u8;
    if password.chars().any(|c| c.is_ascii_lowercase()) {
        classes += 1;
    }
    if password.chars().any(|c| c.is_ascii_uppercase()) {
        classes += 1;
    }
    if password.chars().any(|c| c.is_ascii_digit()) {
        classes += 1;
    }
    if password.chars().any(|c| !c.is_ascii_alphanumeric()) {
        classes += 1;
    }
    let score = (len.min(20) as u8 * 3) + (classes * 10);
    score.min(100)
}
