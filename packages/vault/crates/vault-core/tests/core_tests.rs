use vault_core::bulk::{
    find_duplicate_groups, parse_bulk_lines, render_csv_export, render_export_template,
};
use vault_core::migration::{
    decode_google_auth_migration, encode_google_auth_migration, MigratedOtpEntry,
};
use vault_core::models::{
    AccountRecord, AccountStatus, BackupCode, OtpAlgorithm, OtpConfig, ServiceType,
};
use vault_core::qr::render_qr_svg;
use vault_core::security::{
    analyze_vault_health, decrypt_vault_archive, encrypt_vault_archive, estimate_password_strength,
    generate_password_from_entropy, PasswordOptions,
};
use vault_core::totp::{
    build_otpauth_uri, clean_secret, generate_totp_at, parse_backup_codes_text, parse_otpauth_uri,
};

fn sample_account(id: &str, email: &str, pass: &str, secret: &str) -> AccountRecord {
    let cleaned = clean_secret(secret).cleaned;
    AccountRecord {
        id: id.into(),
        email: email.into(),
        password: pass.into(),
        secret: secret.into(),
        clean_secret: cleaned,
        stripped_chars: String::new(),
        note: String::new(),
        backup_codes: vec![],
        recovery_email: String::new(),
        recovery_phone: String::new(),
        birth_date: String::new(),
        created_hint: String::new(),
        source: String::new(),
        proxy_hint: String::new(),
        app_passwords: vec![],
        custom_fields: vec![],
        otp: OtpConfig::default(),
        pinned: false,
        status: AccountStatus::Live,
        tags: vec!["main".into()],
        space_id: None,
        service_type: ServiceType::Google,
        is_decoy: false,
        last_checked_at: None,
        deleted_at: None,
        duplicate_count: 1,
        created_at: 1000,
        updated_at: 1000,
    }
}

#[test]
fn rfc6238_sha1_sha256_sha512_vectors() {
    let secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    let res = generate_totp_at(secret, 59, 8, 30, &OtpAlgorithm::Sha1).unwrap();
    assert_eq!(res.code, "94287082");

    let secret_256 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA";
    let res256 = generate_totp_at(secret_256, 59, 8, 30, &OtpAlgorithm::Sha256).unwrap();
    assert_eq!(res256.code, "46119246");

    let secret_512 =
        "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNA";
    let res512 = generate_totp_at(secret_512, 59, 8, 30, &OtpAlgorithm::Sha512).unwrap();
    assert_eq!(res512.code, "90693936");
}

#[test]
fn cleans_secret_and_parses_backup_codes() {
    let cleaned = clean_secret("eqah pnsd ykuq 4amv wvge n4oq fnd3 vdy3 @@");
    assert_eq!(cleaned.cleaned, "EQAHPNSDYKUQ4AMVWVGEN4OQFND3VDY3");
    assert_eq!(cleaned.stripped, "@@");

    let codes = parse_backup_codes_text("3318 4109\n- 3702 9907\n05590893\n3318 4109\ninvalid");
    assert_eq!(
        codes,
        vec![
            BackupCode { code: "3318 4109".into(), used: false },
            BackupCode { code: "3702 9907".into(), used: false },
            BackupCode { code: "0559 0893".into(), used: false },
        ]
    );

    let gh_codes = parse_backup_codes_text(
        "• 511c0-4b3bf  • c7070-bfea0\n1df5d-f161d\n511C0-4B3BF\nDownload\n6ed60-bb6bf",
    );
    assert_eq!(
        gh_codes,
        vec![
            BackupCode { code: "511c0-4b3bf".into(), used: false },
            BackupCode { code: "c7070-bfea0".into(), used: false },
            BackupCode { code: "1df5d-f161d".into(), used: false },
            BackupCode { code: "6ed60-bb6bf".into(), used: false },
        ]
    );
}

#[test]
fn otpauth_and_google_migration_roundtrip() {
    let cfg = OtpConfig {
        algorithm: OtpAlgorithm::Sha256,
        digits: 8,
        period: 30,
        is_hotp: false,
        counter: 0,
        issuer: "Google".into(),
    };
    let uri = build_otpauth_uri("user@gmail.com", "JBSWY3DPEHPK3PXP", &ServiceType::Google, &cfg)
        .unwrap();
    let parsed = parse_otpauth_uri(&uri).unwrap();
    assert_eq!(parsed.email, "user@gmail.com");
    assert_eq!(parsed.secret, "JBSWY3DPEHPK3PXP");
    assert_eq!(parsed.otp.algorithm, OtpAlgorithm::Sha256);
    assert_eq!(parsed.otp.digits, 8);

    let mig_uri = encode_google_auth_migration(&[MigratedOtpEntry {
        name: "user@gmail.com".into(),
        issuer: "Google".into(),
        secret: "JBSWY3DPEHPK3PXP".into(),
        otp: cfg,
    }])
    .unwrap();
    assert!(mig_uri.starts_with("otpauth-migration://offline?data="));
    let decoded = decode_google_auth_migration(&mig_uri).unwrap();
    assert_eq!(decoded.len(), 1);
    assert_eq!(decoded[0].secret, "JBSWY3DPEHPK3PXP");
    assert_eq!(decoded[0].name, "user@gmail.com");
}

#[test]
fn bulk_parser_templates_duplicates_and_health() {
    let lines = parse_bulk_lines("a@gmail.com|Zz12345678_|JBSWY3DPEHPK3PXP|note1\n#comment\nb@gmail.com||");
    assert_eq!(lines.len(), 2);
    assert_eq!(lines[0].note, "note1");

    let a1 = sample_account("1", "dup@gmail.com", "pass1", "JBSWY3DPEHPK3PXP");
    let a2 = sample_account("2", "dup@gmail.com", "pass1", "GEZDGNBVGY3TQOJQ");
    let a3 = sample_account("3", "empty@gmail.com", "", "");

    let groups = find_duplicate_groups(&[a1.clone(), a2.clone(), a3.clone()]);
    assert!(groups.iter().any(|g| g.kind == "email" && g.diffs.contains(&"khác mã 2FA".to_string())));
    assert!(groups.iter().any(|g| g.kind == "password"));

    let txt = render_export_template(&[a1.clone()], "{email}:{status}:{tags}");
    assert_eq!(txt, "dup@gmail.com:live:main");
    let csv = render_csv_export(&[a1.clone()]);
    assert!(csv.starts_with("email,password,secret,"));

    let report = analyze_vault_health(&[a1, a2, a3], 1000);
    assert_eq!(report.missing_password, 1);
    assert_eq!(report.missing_2fa, 1);
    assert_eq!(report.reused_password, 2);
    assert!(report.score < 100);
}

#[test]
fn duplicate_email_across_different_services_reports_service_diff() {
    let mut google = sample_account("g1", "shared@gmail.com", "samePass1!", "JBSWY3DPEHPK3PXP");
    google.service_type = ServiceType::Google;

    let mut github = sample_account("gh1", "shared@gmail.com", "samePass1!", "JBSWY3DPEHPK3PXP");
    github.service_type = ServiceType::Github;

    let cross_groups = find_duplicate_groups(&[google.clone(), github]);
    let email_group = cross_groups
        .iter()
        .find(|g| g.kind == "email")
        .expect("expected email duplicate group");
    assert!(
        email_group
            .diffs
            .iter()
            .any(|d| d.contains("khác dịch vụ") && d.contains("Google") && d.contains("GitHub")),
        "expected 'khác dịch vụ' with service labels, got: {:?}",
        email_group.diffs
    );
    assert!(
        !email_group.diffs.contains(&"trùng hoàn toàn".to_string()),
        "cross-service email match must not be marked as 'trùng hoàn toàn'"
    );

    let mut google_dup = sample_account("g2", "shared@gmail.com", "samePass1!", "JBSWY3DPEHPK3PXP");
    google_dup.service_type = ServiceType::Google;

    let same_groups = find_duplicate_groups(&[google, google_dup]);
    let same_email_group = same_groups
        .iter()
        .find(|g| g.kind == "email")
        .expect("expected email duplicate group");
    assert!(
        !same_email_group.diffs.iter().any(|d| d.contains("khác dịch vụ")),
        "same-service duplicates must not include 'khác dịch vụ', got: {:?}",
        same_email_group.diffs
    );
    assert!(same_email_group.diffs.contains(&"trùng hoàn toàn".to_string()));
}

#[test]
fn password_gen_qr_and_archive_roundtrip() {
    let entropy = (1u8..=32).collect::<Vec<_>>();
    let pw = generate_password_from_entropy(&PasswordOptions::default(), &entropy).unwrap();
    assert_eq!(pw.len(), 16);
    assert!(estimate_password_strength(&pw) >= 40);

    let svg = render_qr_svg("otpauth://totp/Google:a@b.com?secret=JBSWY3DPEHPK3PXP", 2).unwrap();
    assert!(svg.starts_with("<svg"));
    assert!(svg.contains("</svg>"));

    let salt = [7u8; 16];
    let iv = [9u8; 12];
    let enc = encrypt_vault_archive(r#"{"ok":true}"#, "StrongPass1!", &salt, &iv).unwrap();
    let dec = decrypt_vault_archive(&enc, "StrongPass1!").unwrap();
    assert_eq!(dec, r#"{"ok":true}"#);
    assert!(decrypt_vault_archive(&enc, "WrongPass1!").is_err());
}
