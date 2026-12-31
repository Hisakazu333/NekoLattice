use super::*;

#[test]
fn workspace_grant_binding_requires_target_grant_and_rejects_root_switch() {
    let mut store = LocalAppAuthStore::new();
    let codex = register_and_confirm(&mut store, "codex", "Codex", 1_000);
    let pin = TrustedPeerPin {
        device_id: "win-pc".into(),
        fingerprint: "fp-win".into(),
        paired_at_ms: 10,
    };

    // Any workspace.* grant without a non-empty target_workspace_grant_id is refused.
    for missing in [None, Some("   ".into())] {
        assert_eq!(
            store
                .grant_workspace_access(
                    GrantWorkspaceAccessRequest {
                        app_id: codex.app.app_id.clone(),
                        target_device_id: pin.device_id.clone(),
                        target_fingerprint: pin.fingerprint.clone(),
                        target_paired_at_ms: pin.paired_at_ms,
                        target_workspace_grant_id: missing,
                        allowed_directories: vec![".".into()],
                        operations: vec![LocalAppOperation::WorkspaceStatus],
                        ttl_seconds: Some(300),
                    },
                    2_000,
                )
                .unwrap_err()
                .kind(),
            LocalAppAuthErrorKind::InvalidInput
        );
    }

    // Pure devices.list grant does not require a target workspace grant ID.
    let dev_only = grant_read_only(
        &mut store,
        &codex.app.app_id,
        pin.clone(),
        None,
        &["."],
        &[LocalAppOperation::DevicesList],
        300,
        2_000,
    );
    assert!(dev_only.target_workspace_grant_id.is_none());

    // Workspace grant pinned to target grant "tg-root-a" fails closed if target switches/revokes.
    let ws_grant = grant_read_only(
        &mut store,
        &codex.app.app_id,
        pin,
        Some("tg-root-a"),
        &["src"],
        &[
            LocalAppOperation::WorkspaceStatus,
            LocalAppOperation::WorkspaceList,
            LocalAppOperation::WorkspaceReadText,
        ],
        300,
        2_100,
    );
    assert_eq!(
        ws_grant.target_workspace_grant_id.as_deref(),
        Some("tg-root-a")
    );

    // Matching target grant succeeds for status (without explicit grant_id), list, and read.
    assert!(store
        .authorize_workspace_operation(WorkspaceAccessCheck {
            token: &codex.token,
            claimed_client_id: Some("codex"),
            operation: LocalAppOperation::WorkspaceStatus,
            target_device_id: "win-pc",
            current_target_fingerprint: "fp-win",
            current_target_paired_at_ms: 10,
            current_target_workspace_grant_id: Some("tg-root-a"),
            grant_id: None,
            relative_path: None,
            now_ms: 2_200,
        })
        .is_ok());

    // Target switches shared root ("tg-root-b") or revokes (None) -> immediate WorkspaceGrantChanged.
    for (op, grant_id, path) in [
        (LocalAppOperation::WorkspaceStatus, None, None),
        (
            LocalAppOperation::WorkspaceList,
            Some(ws_grant.grant_id.as_str()),
            Some("src"),
        ),
        (
            LocalAppOperation::WorkspaceReadText,
            Some(ws_grant.grant_id.as_str()),
            Some("src/lib.rs"),
        ),
    ] {
        for drifted in [Some("tg-root-b"), None] {
            assert_eq!(
                store
                    .authorize_workspace_operation(WorkspaceAccessCheck {
                        token: &codex.token,
                        claimed_client_id: Some("codex"),
                        operation: op,
                        target_device_id: "win-pc",
                        current_target_fingerprint: "fp-win",
                        current_target_paired_at_ms: 10,
                        current_target_workspace_grant_id: drifted,
                        grant_id,
                        relative_path: path,
                        now_ms: 2_300,
                    })
                    .unwrap_err()
                    .kind(),
                LocalAppAuthErrorKind::WorkspaceGrantChanged
            );
        }
    }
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
        Some("tg-win-1"),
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

    let mut missing_target_grant = store.to_snapshot();
    missing_target_grant.grants[0].target_workspace_grant_id = None;
    let loaded = LocalAppAuthStore::from_snapshot(missing_target_grant, 2_100).unwrap();
    assert!(loaded.list_grants(2_100).is_empty());
}
