use super::*;

#[test]
fn fine_grained_grant_enforces_device_identity_directory_and_operation_bounds() {
    let mut store = LocalAppAuthStore::new();
    let codex = register_and_confirm(&mut store, "codex", "Codex", 1_000);
    let claude = register_and_confirm(&mut store, "claude-code", "Claude Code", 1_100);

    let grant = grant_read_only(
        &mut store,
        &codex.app.app_id,
        TrustedPeerPin {
            device_id: "win-pc".into(),
            fingerprint: "fp-win-1".into(),
            paired_at_ms: 500,
        },
        &["packages/web", "docs"],
        &[
            LocalAppOperation::DevicesList,
            LocalAppOperation::WorkspaceStatus,
            LocalAppOperation::WorkspaceList,
            LocalAppOperation::WorkspaceReadText,
        ],
        600,
        2_000,
    );

    // Authorized read inside allowed directory passes and normalizes path.
    let ok = store
        .authorize_workspace_operation(WorkspaceAccessCheck {
            token: &codex.token,
            claimed_client_id: Some("codex"),
            operation: LocalAppOperation::WorkspaceReadText,
            target_device_id: "win-pc",
            current_target_fingerprint: "fp-win-1",
            current_target_paired_at_ms: 500,
            grant_id: Some(&grant.grant_id),
            relative_path: Some("packages/web/package.json"),
            now_ms: 3_000,
        })
        .unwrap();
    assert_eq!(ok.app.app_id, codex.app.app_id);
    assert_eq!(ok.grant.grant_id, grant.grant_id);
    assert_eq!(
        ok.normalized_path.as_deref(),
        Some("packages/web/package.json")
    );

    // Listing the exact granted directory itself is allowed.
    let ok_dir = store
        .authorize_workspace_operation(WorkspaceAccessCheck {
            token: &codex.token,
            claimed_client_id: Some("codex"),
            operation: LocalAppOperation::WorkspaceList,
            target_device_id: "win-pc",
            current_target_fingerprint: "fp-win-1",
            current_target_paired_at_ms: 500,
            grant_id: Some(&grant.grant_id),
            relative_path: Some("packages/web"),
            now_ms: 3_001,
        })
        .unwrap();
    assert_eq!(ok_dir.normalized_path.as_deref(), Some("packages/web"));

    // Accessing another device with the same grant is refused.
    assert_eq!(
        store
            .authorize_workspace_operation(WorkspaceAccessCheck {
                token: &codex.token,
                claimed_client_id: Some("codex"),
                operation: LocalAppOperation::WorkspaceReadText,
                target_device_id: "other-pc",
                current_target_fingerprint: "fp-win-1",
                current_target_paired_at_ms: 500,
                grant_id: Some(&grant.grant_id),
                relative_path: Some("packages/web/package.json"),
                now_ms: 3_002,
            })
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::DeviceNotAllowed
    );

    // Changed fingerprint or re-paired generation invalidates the grant immediately.
    assert_eq!(
        store
            .authorize_workspace_operation(WorkspaceAccessCheck {
                token: &codex.token,
                claimed_client_id: Some("codex"),
                operation: LocalAppOperation::WorkspaceReadText,
                target_device_id: "win-pc",
                current_target_fingerprint: "fp-win-2",
                current_target_paired_at_ms: 500,
                grant_id: Some(&grant.grant_id),
                relative_path: Some("packages/web/package.json"),
                now_ms: 3_003,
            })
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::DeviceIdentityChanged
    );
    assert_eq!(
        store
            .authorize_workspace_operation(WorkspaceAccessCheck {
                token: &codex.token,
                claimed_client_id: Some("codex"),
                operation: LocalAppOperation::WorkspaceReadText,
                target_device_id: "win-pc",
                current_target_fingerprint: "fp-win-1",
                current_target_paired_at_ms: 501,
                grant_id: Some(&grant.grant_id),
                relative_path: Some("packages/web/package.json"),
                now_ms: 3_004,
            })
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::DeviceIdentityChanged
    );

    // Another app cannot borrow codex's grant_id.
    assert_eq!(
        store
            .authorize_workspace_operation(WorkspaceAccessCheck {
                token: &claude.token,
                claimed_client_id: Some("claude-code"),
                operation: LocalAppOperation::WorkspaceReadText,
                target_device_id: "win-pc",
                current_target_fingerprint: "fp-win-1",
                current_target_paired_at_ms: 500,
                grant_id: Some(&grant.grant_id),
                relative_path: Some("packages/web/package.json"),
                now_ms: 3_005,
            })
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::GrantNotOwned
    );

    // Sibling prefix, parent directory, root ".", and traversal/absolute paths are blocked.
    for out_of_scope in [
        ".",
        "packages",
        "packages/web2/package.json",
        "packages/web-extra/a.txt",
        "docs2/readme.md",
        "secret.env",
    ] {
        assert_eq!(
            store
                .authorize_workspace_operation(WorkspaceAccessCheck {
                    token: &codex.token,
                    claimed_client_id: Some("codex"),
                    operation: LocalAppOperation::WorkspaceReadText,
                    target_device_id: "win-pc",
                    current_target_fingerprint: "fp-win-1",
                    current_target_paired_at_ms: 500,
                    grant_id: Some(&grant.grant_id),
                    relative_path: Some(out_of_scope),
                    now_ms: 3_006,
                })
                .unwrap_err()
                .kind(),
            LocalAppAuthErrorKind::PathOutOfScope,
            "expected PathOutOfScope for {out_of_scope}"
        );
    }
    for invalid in [
        "packages/web/../secret.env",
        "../outside",
        "/etc/passwd",
        "C:\\Windows\\win.ini",
        "packages\\web\\a.txt",
        "packages/web//a.txt",
        "packages/web/CON.txt",
        "packages/web/trailing ",
    ] {
        assert_eq!(
            store
                .authorize_workspace_operation(WorkspaceAccessCheck {
                    token: &codex.token,
                    claimed_client_id: Some("codex"),
                    operation: LocalAppOperation::WorkspaceReadText,
                    target_device_id: "win-pc",
                    current_target_fingerprint: "fp-win-1",
                    current_target_paired_at_ms: 500,
                    grant_id: Some(&grant.grant_id),
                    relative_path: Some(invalid),
                    now_ms: 3_007,
                })
                .unwrap_err()
                .kind(),
            LocalAppAuthErrorKind::InvalidPath,
            "expected InvalidPath for {invalid}"
        );
    }
}

#[test]
fn operation_allowlist_expiry_revocation_and_authorized_devices_filter() {
    let mut store = LocalAppAuthStore::new();
    let codex = register_and_confirm(&mut store, "codex", "Codex", 1_000);

    // Grant only WorkspaceList + DevicesList on win-pc for 10 seconds.
    let list_only = grant_read_only(
        &mut store,
        &codex.app.app_id,
        TrustedPeerPin {
            device_id: "win-pc".into(),
            fingerprint: "fp-win".into(),
            paired_at_ms: 10,
        },
        &["."],
        &[
            LocalAppOperation::DevicesList,
            LocalAppOperation::WorkspaceList,
        ],
        10,
        2_000,
    );

    // WorkspaceList succeeds, WorkspaceReadText is rejected.
    assert!(store
        .authorize_workspace_operation(WorkspaceAccessCheck {
            token: &codex.token,
            claimed_client_id: Some("codex"),
            operation: LocalAppOperation::WorkspaceList,
            target_device_id: "win-pc",
            current_target_fingerprint: "fp-win",
            current_target_paired_at_ms: 10,
            grant_id: Some(&list_only.grant_id),
            relative_path: Some("src"),
            now_ms: 2_500,
        })
        .is_ok());
    assert_eq!(
        store
            .authorize_workspace_operation(WorkspaceAccessCheck {
                token: &codex.token,
                claimed_client_id: Some("codex"),
                operation: LocalAppOperation::WorkspaceReadText,
                target_device_id: "win-pc",
                current_target_fingerprint: "fp-win",
                current_target_paired_at_ms: 10,
                grant_id: Some(&list_only.grant_id),
                relative_path: Some("src/main.rs"),
                now_ms: 2_500,
            })
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::OperationNotAllowed
    );

    // authorized_devices exposes only trusted devices matching active grant + pin.
    let peers = vec![
        TrustedPeerPin {
            device_id: "win-pc".into(),
            fingerprint: "fp-win".into(),
            paired_at_ms: 10,
        },
        TrustedPeerPin {
            device_id: "nas".into(),
            fingerprint: "fp-nas".into(),
            paired_at_ms: 20,
        },
    ];
    let (_, visible) = store
        .authorized_devices(&codex.token, Some("codex"), &peers, 2_500)
        .unwrap();
    assert_eq!(visible, vec![peers[0].clone()]);

    // At exact expiry boundary (2_000 + 10_000 = 12_000), access is rejected and device disappears.
    assert_eq!(
        store
            .authorize_workspace_operation(WorkspaceAccessCheck {
                token: &codex.token,
                claimed_client_id: Some("codex"),
                operation: LocalAppOperation::WorkspaceList,
                target_device_id: "win-pc",
                current_target_fingerprint: "fp-win",
                current_target_paired_at_ms: 10,
                grant_id: Some(&list_only.grant_id),
                relative_path: Some("src"),
                now_ms: 12_000,
            })
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::GrantExpired
    );
    let (_, visible_after_expiry) = store
        .authorized_devices(&codex.token, Some("codex"), &peers, 12_000)
        .unwrap();
    assert!(visible_after_expiry.is_empty());

    // Explicit revocation takes effect immediately before expiry.
    let active_grant = grant_read_only(
        &mut store,
        &codex.app.app_id,
        TrustedPeerPin {
            device_id: "win-pc".into(),
            fingerprint: "fp-win".into(),
            paired_at_ms: 10,
        },
        &["."],
        &[LocalAppOperation::WorkspaceReadText],
        600,
        13_000,
    );
    assert!(store.revoke_grant(&active_grant.grant_id, 13_500));
    assert!(!store.revoke_grant(&active_grant.grant_id, 13_501));
    assert_eq!(
        store
            .authorize_workspace_operation(WorkspaceAccessCheck {
                token: &codex.token,
                claimed_client_id: Some("codex"),
                operation: LocalAppOperation::WorkspaceReadText,
                target_device_id: "win-pc",
                current_target_fingerprint: "fp-win",
                current_target_paired_at_ms: 10,
                grant_id: Some(&active_grant.grant_id),
                relative_path: Some("README.md"),
                now_ms: 13_600,
            })
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::GrantRevoked
    );
}

#[test]
fn persisted_snapshot_rejects_bad_schema_and_drops_tampered_paths() {
    let mut store = LocalAppAuthStore::new();
    let codex = register_and_confirm(&mut store, "codex", "Codex", 1_000);
    let _grant = grant_read_only(
        &mut store,
        &codex.app.app_id,
        TrustedPeerPin {
            device_id: "win-pc".into(),
            fingerprint: "fp-win".into(),
            paired_at_ms: 10,
        },
        &["docs"],
        &[LocalAppOperation::WorkspaceReadText],
        600,
        2_000,
    );

    let mut bad_version = store.to_snapshot();
    bad_version.schema_version = 99;
    assert_eq!(
        LocalAppAuthStore::from_snapshot(bad_version, 2_100)
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::InvalidInput
    );

    let mut tampered = store.to_snapshot();
    tampered.grants[0].allowed_directories = vec!["../escape".into()];
    let loaded = LocalAppAuthStore::from_snapshot(tampered, 2_100).unwrap();
    assert!(loaded.list_grants(2_100).is_empty());
}
