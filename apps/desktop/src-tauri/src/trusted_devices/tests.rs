use super::*;

#[test]
fn pairing_code_is_symmetric() {
    let first = pairing_code_for_values("a", "sha256:111", "b", "sha256:222");
    let second = pairing_code_for_values("b", "sha256:222", "a", "sha256:111");

    assert_eq!(first, second);
    assert_eq!(first.len(), 7);
}

#[test]
fn sorts_trusted_devices_by_recent_activity() {
    let mut records = vec![
        trusted_record("old", "Old Mac", 100),
        trusted_record("new", "New PC", 300),
        trusted_record("middle", "Middle Laptop", 200),
    ];

    sort_trusted_devices(&mut records);

    assert_eq!(records[0].device_id, "new");
    assert_eq!(records[1].device_id, "middle");
    assert_eq!(records[2].device_id, "old");
}

#[test]
fn normalizes_duplicate_device_ids_to_latest_record() {
    let mut records = vec![
        trusted_record("device-a", "Old Mac", 100),
        trusted_record("device-a", "New Mac", 300),
        trusted_record("device-b", "Windows", 200),
    ];

    normalize_trusted_devices(&mut records);

    assert_eq!(records.len(), 2);
    assert_eq!(records[0].device_id, "device-a");
    assert_eq!(records[0].device_name, "New Mac");
    assert_eq!(
        records[0].public_key_fingerprint,
        test_public_key("device-a").fingerprint
    );
    assert_eq!(records[1].device_id, "device-b");
}

#[test]
fn refreshes_contact_only_for_matching_identity() {
    let mut records = vec![
        trusted_record("device-a", "Old Name", 100),
        trusted_record("device-b", "Other", 200),
    ];

    let changed = refresh_trusted_device_contact(
        &mut records,
        "device-a",
        &test_public_key("device-a").public_key,
        &test_public_key("device-a").fingerprint,
        Some("New Name"),
        300,
    );

    assert!(changed);
    assert_eq!(records[0].device_id, "device-a");
    assert_eq!(records[0].device_name, "New Name");
    assert_eq!(records[0].last_seen_at_ms, 300);

    let rejected = refresh_trusted_device_contact(
        &mut records,
        "device-a",
        &test_public_key("device-a").public_key,
        &test_public_key("device-b").fingerprint,
        Some("Wrong"),
        400,
    );

    assert!(!rejected);
    assert_eq!(records[0].device_name, "New Name");
    assert_eq!(records[0].last_seen_at_ms, 300);
}

#[test]
fn trusted_records_require_public_key_and_match_it() {
    let mut device = Device::new(
        nekolattice_core::DeviceId::new("device-a").unwrap(),
        "MacBook",
        DevicePlatform::MacOS,
        "192.168.1.20",
        45821,
    )
    .unwrap();
    let device_key = test_public_key("device-a");
    let other_key = test_public_key("device-b");
    device.public_key_fingerprint = Some(device_key.fingerprint.clone());
    device.public_key = Some(device_key.public_key.clone());
    let record = trusted_record("device-a", "MacBook", 100);

    assert!(trusted_record_matches(&device, &record));

    device.public_key = Some(other_key.public_key);

    assert!(!trusted_record_matches(&device, &record));

    let mut legacy = record;
    legacy.public_key.clear();
    assert!(validate_trusted_device(&legacy).is_err());
}

#[test]
fn drops_unusable_legacy_records_before_normalizing() {
    let mut records = vec![
        trusted_record("device-a", "MacBook", 100),
        trusted_record("device-b", "Old Windows", 200),
    ];
    records[1].public_key.clear();

    retain_usable_trusted_devices(&mut records);

    assert_eq!(records.len(), 1);
    assert_eq!(records[0].device_id, "device-a");
}

#[test]
fn parses_legacy_trusted_device_files_without_public_key_by_dropping_records() {
    let content = r#"[
      {
        "schema_version": 1,
        "device_id": "neko-device-d13c17bc86b1da42",
        "device_name": "HISAKAZU",
        "platform": "windows",
        "host": "192.168.3.210",
        "port": 45821,
        "public_key_fingerprint": "sha256:d13c17bc86b1da42ab579897e0c2b5abb4cd5eedbc5f2cde9fe698bd0546d35d",
        "pairing_code": "8EA-6DB",
        "paired_at_ms": 1781096267906,
        "last_seen_at_ms": 1781454291507
      }
    ]"#;

    let records = parse_trusted_devices(content, "trusted_devices.json").unwrap();

    assert!(records.is_empty());
}

fn trusted_record(
    device_id: impl Into<String>,
    device_name: impl Into<String>,
    last_seen_at_ms: u128,
) -> TrustedDeviceRecord {
    let device_id = device_id.into();
    let public_key = test_public_key(&device_id);
    TrustedDeviceRecord {
        schema_version: TRUSTED_DEVICES_SCHEMA_VERSION,
        device_name: device_name.into(),
        alias: None,
        platform: "macos".to_string(),
        host: "192.168.1.20".to_string(),
        port: 45821,
        public_key: public_key.public_key,
        public_key_fingerprint: public_key.fingerprint,
        pairing_code: "ABC-123".to_string(),
        paired_at_ms: 1,
        last_seen_at_ms,
        device_id,
    }
}

fn test_public_key(label: &str) -> DeviceIdentityPublicKey {
    let mut seed = [0_u8; nekolattice_protocol::DEVICE_IDENTITY_SIGNING_KEY_LEN];
    for (index, byte) in label.as_bytes().iter().enumerate() {
        seed[index % seed.len()] ^= *byte;
    }
    nekolattice_protocol::DeviceIdentitySigningKey::from_seed(seed).public_key()
}

#[test]
fn alias_roundtrip_set_clear_and_persist() {
    let mut records = vec![trusted_record("device-a", "MacBook Pro", 1)];
    // 设置：截断 32 字符
    let updated = set_alias_on_trusted_device(&mut records, "device-a", "  我的小黑  ").unwrap();
    assert_eq!(updated.alias.as_deref(), Some("我的小黑"));
    let long = "x".repeat(50);
    let updated = set_alias_on_trusted_device(&mut records, "device-a", &long).unwrap();
    assert_eq!(
        updated.alias.as_deref().map(|a| a.chars().count()),
        Some(32)
    );
    // 清除：空白即清除
    set_alias_on_trusted_device(&mut records, "device-a", "   ").unwrap();
    assert_eq!(records[0].alias, None);
    // 未知设备
    assert!(set_alias_on_trusted_device(&mut records, "device-b", "x").is_none());
    // 序列化往返保留 alias
    records[0].alias = Some("书房 iMac".to_string());
    let json = serde_json::to_string(&records).unwrap();
    let reloaded = parse_trusted_devices(&json, "test").unwrap();
    assert_eq!(reloaded[0].alias.as_deref(), Some("书房 iMac"));
}
