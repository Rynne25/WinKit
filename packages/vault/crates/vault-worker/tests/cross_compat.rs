use vault_core::models::{AccountPayload, BackupCode};
use vault_worker::crypto::aes_gcm::{decrypt_json, encrypt_json};

#[test]
fn decrypts_legacy_js_v1_aes_256_gcm_payload() {
    let key = "QkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkI";
    let enc = "v1.ytkKHYBe8mo81GVi.NpLe-1BK5jJUmae0MqQZEh7jmSJwgjQIXdyCEo3lOv2yISeR13vrCW6Qew8v02o5zyQYfAJ25PQdImtosKeyth3ISZ9EBdYdHQo2FRB7nS-hnlTCtjBSyX6lf36r-1zd-sC386_BMh6U80evgK34NcZOG4evL055Z_DvWuW5JubSRcir7x9HZH8ABQKnyReFQTrMCTB-oKwdDadU6tv4882w";
    let decoded: AccountPayload = decrypt_json(enc, key).expect("must decrypt legacy JS payload");
    assert_eq!(decoded.email, "compat@gmail.com");
    assert_eq!(decoded.password, "Zz12345678_");
    assert_eq!(decoded.secret, "JBSWY3DPEHPK3PXP");
    assert_eq!(decoded.note, "hello");
    assert_eq!(
        decoded.backup_codes,
        vec![BackupCode {
            code: "3318 4109".into(),
            used: false
        }]
    );
}

#[test]
fn rust_roundtrip_and_tamper_rejection() {
    let key = "QkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkI";
    let payload = AccountPayload {
        email: "rust@gmail.com".into(),
        password: "StrongPassword123!".into(),
        secret: "GEZDGNBVGY3TQOJQ".into(),
        ..Default::default()
    };
    let enc = encrypt_json(&payload, key).unwrap();
    let dec: AccountPayload = decrypt_json(&enc, key).unwrap();
    assert_eq!(dec, payload);
    assert!(decrypt_json::<AccountPayload>(&format!("{enc}x"), key).is_err());
    assert!(decrypt_json::<AccountPayload>(&enc, "wrong-key").is_err());
}
