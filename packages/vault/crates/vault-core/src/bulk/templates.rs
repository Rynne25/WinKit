use crate::models::AccountRecord;

pub fn render_export_template(accounts: &[AccountRecord], template: &str) -> String {
    let tmpl = if template.trim().is_empty() {
        "{email}|{password}|{secret}"
    } else {
        template
    };

    accounts
        .iter()
        .map(|acc| {
            let backup_str = acc
                .backup_codes
                .iter()
                .filter(|b| !b.used)
                .map(|b| b.code.as_str())
                .collect::<Vec<_>>()
                .join(",");
            tmpl.replace("{email}", &acc.email)
                .replace("{password}", &acc.password)
                .replace("{secret}", &acc.clean_secret)
                .replace("{note}", &acc.note)
                .replace("{status}", acc.status.as_str())
                .replace("{service}", acc.service_type.as_str())
                .replace("{recovery_email}", &acc.recovery_email)
                .replace("{recovery_phone}", &acc.recovery_phone)
                .replace("{tags}", &acc.tags.join(","))
                .replace("{backup_codes}", &backup_str)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn render_csv_export(accounts: &[AccountRecord]) -> String {
    fn esc(val: &str) -> String {
        if val.contains([',', '"', '\n', '\r']) {
            format!("\"{}\"", val.replace('"', "\"\""))
        } else {
            val.to_string()
        }
    }

    let mut lines = Vec::with_capacity(accounts.len() + 1);
    lines.push("email,password,secret,service,status,tags,recovery_email,recovery_phone,note".to_string());
    for acc in accounts {
        let row = [
            esc(&acc.email),
            esc(&acc.password),
            esc(&acc.clean_secret),
            esc(acc.service_type.as_str()),
            esc(acc.status.as_str()),
            esc(&acc.tags.join(";")),
            esc(&acc.recovery_email),
            esc(&acc.recovery_phone),
            esc(&acc.note),
        ]
        .join(",");
        lines.push(row);
    }
    lines.join("\n")
}
