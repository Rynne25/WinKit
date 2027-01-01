use crate::models::AccountRecord;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub kind: String,
    pub key_masked: String,
    pub account_ids: Vec<String>,
    pub diffs: Vec<String>,
}

fn mask_value(val: &str) -> String {
    let chars: Vec<char> = val.chars().collect();
    if chars.len() <= 4 {
        return "****".to_string();
    }
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("••••{tail}")
}

pub fn find_duplicate_groups(accounts: &[AccountRecord]) -> Vec<DuplicateGroup> {
    let mut by_email: HashMap<String, Vec<&AccountRecord>> = HashMap::new();
    let mut by_secret: HashMap<String, Vec<&AccountRecord>> = HashMap::new();
    let mut by_pass: HashMap<String, Vec<&AccountRecord>> = HashMap::new();

    for acc in accounts {
        if acc.deleted_at.is_some() {
            continue;
        }
        let email = acc.email.trim().to_ascii_lowercase();
        if !email.is_empty() {
            by_email.entry(email).or_default().push(acc);
        }
        if !acc.clean_secret.is_empty() {
            by_secret.entry(acc.clean_secret.clone()).or_default().push(acc);
        }
        if !acc.password.is_empty() {
            by_pass.entry(acc.password.clone()).or_default().push(acc);
        }
    }

    let mut groups = Vec::new();
    for (email, list) in by_email {
        if list.len() > 1 {
            let mut diffs = Vec::new();
            let mut unique_services = Vec::new();
            for a in &list {
                let lbl = if a.service_type == crate::models::ServiceType::Custom && !a.otp.issuer.trim().is_empty() {
                    a.otp.issuer.trim()
                } else {
                    a.service_type.issuer_label()
                };
                if !unique_services.contains(&lbl) {
                    unique_services.push(lbl);
                }
            }
            unique_services.sort_unstable();
            if unique_services.len() > 1 {
                let label = if unique_services.len() == 2 {
                    unique_services.join(" vs ")
                } else {
                    unique_services.join(", ")
                };
                diffs.push(format!("khác dịch vụ ({label})"));
            }

            let unique_secrets: std::collections::HashSet<&str> =
                list.iter().map(|a| a.clean_secret.as_str()).collect();
            let unique_passes: std::collections::HashSet<&str> =
                list.iter().map(|a| a.password.as_str()).collect();
            if unique_secrets.len() > 1 {
                diffs.push("khác mã 2FA".to_string());
            }
            if unique_passes.len() > 1 {
                diffs.push("khác mật khẩu".to_string());
            }
            if diffs.is_empty() {
                diffs.push("trùng hoàn toàn".to_string());
            }
            groups.push(DuplicateGroup {
                kind: "email".to_string(),
                key_masked: email,
                account_ids: list.iter().map(|a| a.id.clone()).collect(),
                diffs,
            });
        }
    }

    for (secret, list) in by_secret {
        if list.len() > 1 {
            groups.push(DuplicateGroup {
                kind: "secret".to_string(),
                key_masked: mask_value(&secret),
                account_ids: list.iter().map(|a| a.id.clone()).collect(),
                diffs: vec!["dùng chung mã 2FA".to_string()],
            });
        }
    }

    for (pass, list) in by_pass {
        if list.len() > 1 {
            groups.push(DuplicateGroup {
                kind: "password".to_string(),
                key_masked: format!("{} ký tự ({})", pass.chars().count(), mask_value(&pass)),
                account_ids: list.iter().map(|a| a.id.clone()).collect(),
                diffs: vec!["dùng lại mật khẩu".to_string()],
            });
        }
    }

    groups
}
