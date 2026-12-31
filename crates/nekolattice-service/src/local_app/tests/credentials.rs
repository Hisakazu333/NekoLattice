use super::*;

#[test]
fn registration_requires_explicit_confirmation_and_issues_verifiable_token() {
    let mut store = LocalAppAuthStore::new();
    let pending = store
        .request_registration(
            RegisterLocalAppRequest {
                request_id: "req-1".into(),
                client_id: "codex".into(),
                display_name: "Codex CLI".into(),
                app_kind: "mcp_client".into(),
                reason: "Inspect remote repository".into(),
                ttl_seconds: Some(120),
            },
            1_000,
        )
        .unwrap();
    let prompt = store.pending_registration_prompt(1_050).unwrap();
    assert_eq!(prompt.decision_id, pending.decision_id);
    assert_eq!(prompt.client_id, "codex");

    // Wrong decision id, wrong code, and expired pending request are all refused.
    assert_eq!(
        store
            .confirm_registration(pending.decision_id + 1, &pending.confirmation_code, 1_100)
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::PendingNotFound
    );
    assert_eq!(
        store
            .confirm_registration(pending.decision_id, "000-000", 1_100)
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::ConfirmationCodeMismatch
    );
    assert_eq!(
        store
            .confirm_registration(
                pending.decision_id,
                &pending.confirmation_code,
                pending.expires_at_ms
            )
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::PendingNotFound
    );

    let issued = store
        .confirm_registration(pending.decision_id, &pending.confirmation_code, 1_200)
        .unwrap();
    assert!(issued.app.app_id.starts_with("app_"));
    assert!(issued.app.credential_id.starts_with("cred_"));
    assert!(issued.token.starts_with("nlk_app_cred_"));
    assert!(store.pending_registration_prompt(1_201).is_none());

    // Snapshot persists only the SHA-256 secret hash, never the plaintext token.
    let snapshot = store.to_snapshot();
    assert_eq!(snapshot.apps.len(), 1);
    assert_ne!(snapshot.apps[0].secret_hash, issued.token);
    assert!(!format!("{snapshot:?}").contains(&issued.token));

    // Reloading from snapshot still verifies the issued token.
    let mut reloaded = LocalAppAuthStore::from_snapshot(snapshot, 1_300).unwrap();
    let verified = reloaded
        .verify_credential(&issued.token, Some("codex"), 1_300)
        .unwrap();
    assert_eq!(verified.app_id, issued.app.app_id);
    assert_eq!(verified.last_used_at_ms, Some(1_300));
}

#[test]
fn spoofed_client_id_missing_or_wrong_credentials_are_rejected() {
    let mut store = LocalAppAuthStore::new();
    let codex = register_and_confirm(&mut store, "codex", "Codex", 1_000);
    let other = register_and_confirm(&mut store, "other-app", "Other App", 2_000);

    // Missing token while claiming an approved client_id fails.
    assert_eq!(
        store
            .verify_credential("", Some("codex"), 3_000)
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::MissingCredential
    );
    assert_eq!(
        store
            .verify_credential("   ", Some("codex"), 3_000)
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::MissingCredential
    );

    // Malformed token or wrong secret bytes for the real credential_id fails.
    assert_eq!(
        store
            .verify_credential("not-a-valid-token", Some("codex"), 3_000)
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::InvalidCredential
    );
    let mut tampered = codex.token.clone();
    let last = tampered.pop().unwrap();
    tampered.push(if last == 'a' { 'b' } else { 'a' });
    assert_eq!(
        store
            .verify_credential(&tampered, Some("codex"), 3_000)
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::InvalidCredential
    );

    // Another registered app's valid token cannot spoof codex's client_id.
    assert_eq!(
        store
            .verify_credential(&other.token, Some("codex"), 3_000)
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::ClientIdMismatch
    );
}

#[test]
fn credential_rotation_revocation_and_reregistration_enforce_boundaries() {
    let mut store = LocalAppAuthStore::new();
    let initial = register_and_confirm(&mut store, "codex", "Codex", 1_000);
    let grant = grant_read_only(
        &mut store,
        &initial.app.app_id,
        TrustedPeerPin {
            device_id: "win-pc".into(),
            fingerprint: "fp-win".into(),
            paired_at_ms: 10,
        },
        Some("tg-win-1"),
        &["packages/web"],
        &[LocalAppOperation::WorkspaceList],
        3_600,
        1_100,
    );

    // Rotating invalidates the old token immediately while keeping the app active.
    let rotated = store.rotate_credential(&initial.app.app_id, 1_500).unwrap();
    assert_eq!(rotated.app.app_id, initial.app.app_id);
    assert_ne!(rotated.token, initial.token);
    assert_eq!(
        store
            .verify_credential(&initial.token, Some("codex"), 1_600)
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::InvalidCredential
    );
    assert!(store
        .verify_credential(&rotated.token, Some("codex"), 1_600)
        .is_ok());

    // Revoking the app immediately invalidates its credential and all grants under it.
    assert!(store.revoke_app(&initial.app.app_id, 2_000).unwrap());
    assert!(!store.revoke_app(&initial.app.app_id, 2_001).unwrap());
    assert_eq!(
        store
            .verify_credential(&rotated.token, Some("codex"), 2_100)
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::AppRevoked
    );
    assert_eq!(
        store
            .rotate_credential(&initial.app.app_id, 2_100)
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::AppRevoked
    );
    assert_eq!(
        store
            .grant_workspace_access(
                GrantWorkspaceAccessRequest {
                    app_id: initial.app.app_id.clone(),
                    target_device_id: "win-pc".into(),
                    target_fingerprint: "fp-win".into(),
                    target_paired_at_ms: 10,
                    target_workspace_grant_id: Some("tg-win-1".into()),
                    allowed_directories: vec![".".into()],
                    operations: vec![LocalAppOperation::WorkspaceStatus],
                    ttl_seconds: Some(60),
                },
                2_100,
            )
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::AppRevoked
    );

    // Re-registering with the same client_id issues a brand-new app_id with zero inherited grants.
    let fresh = register_and_confirm(&mut store, "codex", "Codex", 3_000);
    assert_ne!(fresh.app.app_id, initial.app.app_id);
    assert!(store
        .active_grants_for_app(&fresh.app.app_id, 3_100)
        .is_empty());
    assert_eq!(
        store
            .authorize_workspace_operation(WorkspaceAccessCheck {
                token: &fresh.token,
                claimed_client_id: Some("codex"),
                operation: LocalAppOperation::WorkspaceList,
                target_device_id: "win-pc",
                current_target_fingerprint: "fp-win",
                current_target_paired_at_ms: 10,
                current_target_workspace_grant_id: Some("tg-win-1"),
                grant_id: Some(&grant.grant_id),
                relative_path: Some("packages/web"),
                now_ms: 3_100,
            })
            .unwrap_err()
            .kind(),
        LocalAppAuthErrorKind::GrantNotOwned
    );
}
