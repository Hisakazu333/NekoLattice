//! End-to-end loopback HTTP, persistence, and legacy-Bundle isolation tests
//! for verifiable local app identity and scoped workspace authorizations.

use super::fixtures::*;
use super::*;
use crate::local_app_auth_store::load_local_app_auth_store_at;
use nekolattice_service::local_app::LocalAppOperation;

fn trusted_peer_record(
    device_id: &str,
    name: &str,
    fp: &str,
    paired_at_ms: u128,
) -> TrustedDeviceRecord {
    let mut record = trusted_record_with_public_key(device_id, name, "pub-key", fp);
    record.paired_at_ms = paired_at_ms;
    record
}

#[test]
fn legacy_bundle_authorization_never_grants_remote_workspace_or_app_access() {
    let dir = unique_bundle_temp_dir("local-app-legacy-isolation");
    let bundle_auth_path = dir.join("local_bridge_authorizations.json");
    let runtime = Arc::new(LocalBridgeRuntimeState::default());
    let trusted = Arc::new(Mutex::new(vec![trusted_peer_record(
        "win-pc", "Work PC", "fp-win", 10,
    )]));

    // Approve a legacy Bundle client named "codex" with every legacy scope.
    let prompt = crate::local_bridge_runtime::post_test_request(
        &runtime,
        serde_json::json!({
            "kind": "authorization.request",
            "payload": {
                "request_id": "legacy-auth",
                "client": {
                    "client_id": "codex",
                    "display_name": "Codex",
                    "app_kind": "agent"
                },
                "requested_scopes": [
                    "device.read",
                    "bundle.read",
                    "bundle.send",
                    "bundle.import.request",
                    "workspace.changes.read"
                ],
                "reason": "Legacy bundle access"
            }
        }),
    );
    let decision_id = runtime
        .pending_authorization
        .lock()
        .unwrap()
        .as_ref()
        .unwrap()
        .decision_id;
    confirm_local_bridge_runtime_authorization_at(
        &runtime,
        decision_id,
        prompt["authorization_code"].as_str().unwrap(),
        now_ms(),
        |records| save_local_bridge_authorizations_at(&bundle_auth_path, records, now_ms()),
    )
    .unwrap();

    // Legacy self-declared client_id cannot authenticate or authorize on `/bridge/apps`.
    let (status, whoami) = crate::local_bridge_runtime::post_test_app_request(
        &runtime,
        &trusted,
        None,
        serde_json::json!({
            "kind": "app.whoami",
            "payload": { "request_id": "w1", "client_id": "codex" }
        }),
    );
    assert_eq!(status, 200);
    assert_eq!(whoami["status"], "denied");
    assert_eq!(whoami["error_kind"], "missing_credential");

    let (_, check) = crate::local_bridge_runtime::post_test_app_request(
        &runtime,
        &trusted,
        Some("nlk_app_cred_0123456789abcdef_0000000000000000000000000000000000000000000000000000000000000000"),
        serde_json::json!({
            "kind": "app.authorize_check",
            "payload": {
                "request_id": "c1",
                "client_id": "codex",
                "operation": "workspace.read_text",
                "target_device_id": "win-pc",
                "grant_id": "any",
                "path": "README.md"
            }
        }),
    );
    assert_eq!(check["status"], "denied");
    assert_eq!(check["error_kind"], "invalid_credential");

    let (_, devices) = crate::local_bridge_runtime::post_test_app_request(
        &runtime,
        &trusted,
        None,
        serde_json::json!({
            "kind": "app.devices_list",
            "payload": { "request_id": "d1", "client_id": "codex" }
        }),
    );
    assert_eq!(devices["status"], "denied");
    assert_eq!(devices["error_kind"], "missing_credential");
    assert!(devices.get("devices").is_none());

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn loopback_http_registration_grants_scoping_rotation_expiry_and_revocation() {
    let dir = unique_bundle_temp_dir("local-app-http-flow");
    let store_path = dir.join("local_app_auth.json");
    let runtime = Arc::new(LocalBridgeRuntimeState::default());
    let win = trusted_peer_record("win-pc", "Windows PC", "fp-win-1", 100);
    let nas = trusted_peer_record("nas-pc", "Home NAS", "fp-nas-1", 200);
    let trusted = Arc::new(Mutex::new(vec![win.clone(), nas.clone()]));

    // 1. Register via real loopback HTTP `/bridge/apps` -> requires host confirmation.
    let (status, reg) = crate::local_bridge_runtime::post_test_app_request(
        &runtime,
        &trusted,
        None,
        serde_json::json!({
            "kind": "app.register",
            "payload": {
                "request_id": "reg-1",
                "client_id": "codex",
                "display_name": "Codex",
                "app_kind": "mcp_client",
                "reason": "Read project files on Windows PC",
                "ttl_seconds": 300
            }
        }),
    );
    assert_eq!(status, 200);
    assert_eq!(reg["status"], "pending_auth");
    let code = reg["confirmation_code"].as_str().unwrap();
    let prompt = runtime
        .local_app_auth
        .lock()
        .unwrap()
        .pending_registration_prompt(u64::try_from(now_ms()).unwrap())
        .unwrap();

    // Persistence failure rolls back confirmation cleanly without losing pending state.
    let now = u64::try_from(now_ms()).unwrap();
    assert!(
        confirm_local_app_registration_at(&runtime, prompt.decision_id, code, now, |_| Err(
            "disk full".into()
        ),)
        .is_err()
    );
    assert!(runtime
        .local_app_auth
        .lock()
        .unwrap()
        .list_apps()
        .is_empty());

    let issued = confirm_local_app_registration_at(
        &runtime,
        prompt.decision_id,
        code,
        now,
        save_local_app_store_to(&store_path),
    )
    .unwrap();
    let raw_disk = fs::read_to_string(&store_path).unwrap();
    assert!(
        !raw_disk.contains(&issued.token),
        "plaintext bearer token must never be written to disk"
    );

    // 2. Grant read-only scoped access to `win-pc` (`packages/web` only, no workspace.status).
    let grant = grant_local_app_workspace_access_at(
        &runtime,
        &trusted.lock().unwrap(),
        issued.app.app_id.clone(),
        "win-pc".into(),
        Some("tg-win-1".into()),
        vec!["packages/web".into()],
        vec![
            LocalAppOperation::DevicesList,
            LocalAppOperation::WorkspaceList,
            LocalAppOperation::WorkspaceReadText,
        ],
        Some(600),
        now,
        save_local_app_store_to(&store_path),
    )
    .unwrap();

    // 3. Verified Bearer requests over loopback HTTP succeed within scope and fail outside.
    let (_, whoami) = crate::local_bridge_runtime::post_test_app_request(
        &runtime,
        &trusted,
        Some(&issued.token),
        serde_json::json!({
            "kind": "app.whoami",
            "payload": { "request_id": "who-1", "client_id": "codex" }
        }),
    );
    assert_eq!(whoami["status"], "ok");
    assert_eq!(whoami["app"]["app_id"], issued.app.app_id);
    assert!(!whoami.to_string().contains(&issued.token));

    let (_, devices) = crate::local_bridge_runtime::post_test_app_request(
        &runtime,
        &trusted,
        Some(&issued.token),
        serde_json::json!({
            "kind": "app.devices_list",
            "payload": { "request_id": "dev-1", "client_id": "codex" }
        }),
    );
    assert_eq!(devices["status"], "ok");
    let listed = devices["devices"].as_array().unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0]["device_id"], "win-pc");

    let (_, allowed) = crate::local_bridge_runtime::post_test_app_request(
        &runtime,
        &trusted,
        Some(&issued.token),
        serde_json::json!({
            "kind": "app.authorize_check",
            "payload": {
                "request_id": "chk-ok",
                "client_id": "codex",
                "operation": "workspace.read_text",
                "target_device_id": "win-pc",
                "current_target_workspace_grant_id": "tg-win-1",
                "grant_id": grant.grant_id,
                "path": "packages/web/package.json"
            }
        }),
    );
    assert_eq!(allowed["status"], "authorized");
    assert_eq!(allowed["normalized_path"], "packages/web/package.json");

    // Target workspace grant change or revocation fails closed immediately.
    for (req_id, current_ws_grant) in [
        ("ws-switched", serde_json::json!("tg-win-2")),
        ("ws-revoked", serde_json::Value::Null),
    ] {
        let (_, denied) = crate::local_bridge_runtime::post_test_app_request(
            &runtime,
            &trusted,
            Some(&issued.token),
            serde_json::json!({
                "kind": "app.authorize_check",
                "payload": {
                    "request_id": req_id,
                    "client_id": "codex",
                    "operation": "workspace.read_text",
                    "target_device_id": "win-pc",
                    "current_target_workspace_grant_id": current_ws_grant,
                    "grant_id": grant.grant_id,
                    "path": "packages/web/package.json"
                }
            }),
        );
        assert_eq!(denied["status"], "denied", "{req_id}");
        assert_eq!(denied["error_kind"], "workspace_grant_changed", "{req_id}");
    }

    // Spoofing client_id, wrong device, untrusted device, directory escape, disallowed op.
    for (req_id, client_id, op, device_id, path, expected_kind) in [
        (
            "spoof",
            "claude-code",
            "workspace.read_text",
            "win-pc",
            "packages/web/package.json",
            "client_id_mismatch",
        ),
        (
            "other-dev",
            "codex",
            "workspace.read_text",
            "nas-pc",
            "packages/web/package.json",
            "device_not_allowed",
        ),
        (
            "untrusted",
            "codex",
            "workspace.read_text",
            "stranger",
            "packages/web/package.json",
            "device_not_trusted",
        ),
        (
            "sibling",
            "codex",
            "workspace.read_text",
            "win-pc",
            "packages/web2/package.json",
            "path_out_of_scope",
        ),
        (
            "escape",
            "codex",
            "workspace.read_text",
            "win-pc",
            "packages/web/../secret.env",
            "invalid_path",
        ),
        (
            "op-denied",
            "codex",
            "workspace.status",
            "win-pc",
            "packages/web",
            "operation_not_allowed",
        ),
    ] {
        let (_, denied) = crate::local_bridge_runtime::post_test_app_request(
            &runtime,
            &trusted,
            Some(&issued.token),
            serde_json::json!({
                "kind": "app.authorize_check",
                "payload": {
                    "request_id": req_id,
                    "client_id": client_id,
                    "operation": op,
                    "target_device_id": device_id,
                    "current_target_workspace_grant_id": "tg-win-1",
                    "grant_id": grant.grant_id,
                    "path": path
                }
            }),
        );
        assert_eq!(denied["status"], "denied", "{req_id}");
        assert_eq!(denied["error_kind"], expected_kind, "{req_id}");
    }

    // 4. Target device re-pairing invalidates the grant immediately on the next call.
    let mut repaired_win = win.clone();
    repaired_win.paired_at_ms = 101;
    let re_paired_check = handle_local_app_bridge_request_at(
        &[repaired_win, nas.clone()],
        &runtime,
        Some(&issued.token),
        &serde_json::json!({
            "kind": "app.authorize_check",
            "payload": {
                "request_id": "repaired",
                "client_id": "codex",
                "operation": "workspace.read_text",
                "target_device_id": "win-pc",
                "current_target_workspace_grant_id": "tg-win-1",
                "grant_id": grant.grant_id,
                "path": "packages/web/package.json"
            }
        })
        .to_string(),
        now + 10,
    )
    .unwrap();
    assert_eq!(re_paired_check.status, "denied");
    assert_eq!(
        re_paired_check.error_kind.as_deref(),
        Some("device_identity_changed")
    );

    // 5. Expiry at exact boundary rejects cleanly.
    let expired_check = handle_local_app_bridge_request_at(
        &[win.clone(), nas.clone()],
        &runtime,
        Some(&issued.token),
        &serde_json::json!({
            "kind": "app.authorize_check",
            "payload": {
                "request_id": "expired",
                "client_id": "codex",
                "operation": "workspace.read_text",
                "target_device_id": "win-pc",
                "current_target_workspace_grant_id": "tg-win-1",
                "grant_id": grant.grant_id,
                "path": "packages/web/package.json"
            }
        })
        .to_string(),
        grant.expires_at_ms,
    )
    .unwrap();
    assert_eq!(expired_check.status, "denied");
    assert_eq!(expired_check.error_kind.as_deref(), Some("grant_expired"));

    // 6. Credential rotation invalidates old token; revoking grant & app persists across reload.
    let rotated = rotate_local_app_credential_at(
        &runtime,
        &issued.app.app_id,
        now + 20,
        save_local_app_store_to(&store_path),
    )
    .unwrap();
    let (_, stale_token) = crate::local_bridge_runtime::post_test_app_request(
        &runtime,
        &trusted,
        Some(&issued.token),
        serde_json::json!({
            "kind": "app.whoami",
            "payload": { "request_id": "old-tok", "client_id": "codex" }
        }),
    );
    assert_eq!(stale_token["error_kind"], "invalid_credential");

    assert!(revoke_local_app_workspace_grant_at(
        &runtime,
        &grant.grant_id,
        now + 30,
        save_local_app_store_to(&store_path),
    )
    .unwrap());
    let (_, revoked_grant) = crate::local_bridge_runtime::post_test_app_request(
        &runtime,
        &trusted,
        Some(&rotated.token),
        serde_json::json!({
            "kind": "app.authorize_check",
            "payload": {
                "request_id": "rev-grant",
                "client_id": "codex",
                "operation": "workspace.read_text",
                "target_device_id": "win-pc",
                "current_target_workspace_grant_id": "tg-win-1",
                "grant_id": grant.grant_id,
                "path": "packages/web/package.json"
            }
        }),
    );
    assert_eq!(revoked_grant["error_kind"], "grant_revoked");

    assert!(revoke_local_app_at(
        &runtime,
        &issued.app.app_id,
        now + 40,
        save_local_app_store_to(&store_path),
    )
    .unwrap());
    let mut reloaded = load_local_app_auth_store_at(&store_path, now + 50).unwrap();
    assert_eq!(
        reloaded
            .verify_credential(&rotated.token, Some("codex"), now + 50)
            .unwrap_err()
            .kind(),
        nekolattice_service::local_app::LocalAppAuthErrorKind::AppRevoked
    );

    fs::remove_dir_all(dir).unwrap();
}
