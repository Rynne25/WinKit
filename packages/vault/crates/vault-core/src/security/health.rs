use crate::models::AccountRecord;
use crate::security::estimate_password_strength;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthIssue {
    pub account_id: String,
    pub email: String,
    pub severity: String,
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthReport {
    pub score: u8,
    pub total_accounts: usize,
    pub missing_password: usize,
    pub missing_2fa: usize,
    pub missing_backup: usize,
    pub low_backup: usize,
    pub weak_password: usize,
    pub reused_password: usize,
    pub issues: Vec<HealthIssue>,
}

pub fn analyze_vault_health(accounts: &[AccountRecord], now_ms: i64) -> HealthReport {
    let active: Vec<&AccountRecord> = accounts.iter().filter(|a| a.deleted_at.is_none()).collect();
    let mut pass_counts: HashMap<&str, usize> = HashMap::new();
    for acc in &active {
        if !acc.password.is_empty() {
            *pass_counts.entry(acc.password.as_str()).or_insert(0) += 1;
        }
    }

    let mut report = HealthReport {
        score: 100,
        total_accounts: active.len(),
        missing_password: 0,
        missing_2fa: 0,
        missing_backup: 0,
        low_backup: 0,
        weak_password: 0,
        reused_password: 0,
        issues: Vec::new(),
    };

    let mut missing_recovery = 0usize;
    let stale_cutoff = now_ms - (30i64 * 24 * 60 * 60 * 1000);

    for acc in &active {
        if acc.password.is_empty() {
            report.missing_password += 1;
            report.issues.push(HealthIssue {
                account_id: acc.id.clone(),
                email: acc.email.clone(),
                severity: "high".into(),
                code: "missing_password".into(),
                message: "Chưa lưu mật khẩu".into(),
            });
        } else {
            if estimate_password_strength(&acc.password) < 55 {
                report.weak_password += 1;
                report.issues.push(HealthIssue {
                    account_id: acc.id.clone(),
                    email: acc.email.clone(),
                    severity: "medium".into(),
                    code: "weak_password".into(),
                    message: "Mật khẩu yếu (nên >= 12 ký tự, đủ hoa/thường/số/ký tự đặc biệt)".into(),
                });
            }
            if pass_counts.get(acc.password.as_str()).copied().unwrap_or(0) > 1 {
                report.reused_password += 1;
                report.issues.push(HealthIssue {
                    account_id: acc.id.clone(),
                    email: acc.email.clone(),
                    severity: "medium".into(),
                    code: "reused_password".into(),
                    message: "Mật khẩu dùng trùng với tài khoản khác".into(),
                });
            }
        }

        if acc.clean_secret.is_empty() {
            report.missing_2fa += 1;
            report.issues.push(HealthIssue {
                account_id: acc.id.clone(),
                email: acc.email.clone(),
                severity: "high".into(),
                code: "missing_2fa".into(),
                message: "Thiếu mã 2FA TOTP".into(),
            });
        }

        let unused_backup = acc.backup_codes.iter().filter(|b| !b.used).count();
        if acc.backup_codes.is_empty() {
            report.missing_backup += 1;
        } else if unused_backup <= 3 {
            report.low_backup += 1;
            report.issues.push(HealthIssue {
                account_id: acc.id.clone(),
                email: acc.email.clone(),
                severity: "low".into(),
                code: "low_backup".into(),
                message: format!("Chỉ còn {unused_backup} mã dự phòng chưa dùng"),
            });
        }

        if acc.recovery_email.is_empty() && acc.recovery_phone.is_empty() {
            missing_recovery += 1;
            report.issues.push(HealthIssue {
                account_id: acc.id.clone(),
                email: acc.email.clone(),
                severity: "low".into(),
                code: "missing_recovery".into(),
                message: "Chưa bổ sung email/SĐT khôi phục".into(),
            });
        }

        if let Some(checked) = acc.last_checked_at {
            if checked < stale_cutoff {
                report.issues.push(HealthIssue {
                    account_id: acc.id.clone(),
                    email: acc.email.clone(),
                    severity: "low".into(),
                    code: "stale_check".into(),
                    message: "Quá 30 ngày chưa kiểm tra đăng nhập".into(),
                });
            }
        }
    }

    if !active.is_empty() {
        let penalty = (report.missing_password * 15)
            + (report.missing_2fa * 15)
            + (report.weak_password * 6)
            + (report.reused_password * 4)
            + (report.missing_backup * 4)
            + (report.low_backup * 3)
            + (missing_recovery * 3);
        let avg_penalty = (penalty / active.len()).min(95) as u8;
        report.score = 100u8.saturating_sub(avg_penalty);
    }
    report
}
