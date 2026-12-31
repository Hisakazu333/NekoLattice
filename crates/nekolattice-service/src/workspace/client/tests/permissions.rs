use super::*;
use crate::workspace::{DENIED, REMOTE_ACCESS_DISABLED_MESSAGE, REVOKED, UPGRADE};
use nekolattice_core::RemoteAccessHostConfig;
use nekolattice_storage::workspace::content_version;
use std::fs;
use std::sync::{Arc, Mutex};

#[test]
fn get_workspace_distinguishes_disabled_locked_granted_and_legacy_hosts() {
    let shared = TempDir::new("probe");
    let controller = TestIdentity::generate("controller", "Mac");
    let target = TestIdentity::generate("target", "Windows");
    let server = TestWorkspaceServer::start(
        target.clone(),
        controller.as_peer(1),
        RemoteAccessRuntime::new(),
    );
    let client = client_for(
        &controller,
        TestDirectory::with_trusted(vec![target.trusted_entry("127.0.0.1", server.port(), 1)]),
    );

    let err = client.get_workspace("target").unwrap_err();
    assert_eq!(err.kind(), WorkspaceClientErrorKind::PermissionDenied);
    assert_eq!(err.message(), REMOTE_ACCESS_DISABLED_MESSAGE);

    server.configure(&RemoteAccessHostConfig {
        enabled: true,
        shared_root: Some(shared.0.display().to_string()),
        terminal_enabled: false,
    });
    assert!(matches!(
        client.get_workspace("target").unwrap(),
        WorkspaceStatus::Locked { pending: None, .. }
    ));

    let grant_id = server.grant(&controller.as_peer(1), AccessLevel::Read);
    match client.get_workspace("target").unwrap() {
        WorkspaceStatus::Granted(granted) => {
            assert_eq!(granted.grant_id, grant_id);
            assert_eq!(granted.level, AccessLevel::Read);
            assert_eq!(
                granted.root_label,
                shared.0.file_name().unwrap().to_string_lossy()
            );
        }
        other => panic!("expected granted status, got {other:?}"),
    }

    let legacy_target = TestIdentity::generate("legacy", "Old");
    let legacy_server = TestWorkspaceServer::start_with_handler(
        legacy_target.clone(),
        controller.as_peer(1),
        Arc::new(Mutex::new(RemoteAccessRuntime::new())),
        |_, _| RemoteAccessResponse::WorkspaceOpened {
            root_label: "Legacy".into(),
            current_path: ".".into(),
            copy_resume: false,
        },
    );
    let legacy_client = client_for(
        &controller,
        TestDirectory::with_trusted(vec![legacy_target.trusted_entry(
            "127.0.0.1",
            legacy_server.port(),
            1,
        )]),
    );
    let err = legacy_client.get_workspace("legacy").unwrap_err();
    assert_eq!(err.kind(), WorkspaceClientErrorKind::Unsupported);
    assert_eq!(err.message(), UPGRADE);
}

#[test]
fn read_write_and_delete_follow_the_target_permission_model() {
    let shared = TempDir::new("perms");
    fs::write(shared.0.join("package.json"), "{\"name\":\"demo\"}\n").unwrap();
    fs::write(
        shared.0.join("big.txt"),
        vec![b'a'; MAX_REMOTE_TEXT_BYTES + 1],
    )
    .unwrap();
    fs::write(shared.0.join("bin.dat"), [0xff, 0xfe, 0x00, 0x01]).unwrap();

    let controller = TestIdentity::generate("controller", "Mac");
    let target = TestIdentity::generate("target", "Windows");
    let mut runtime = RemoteAccessRuntime::new();
    runtime.configure(&RemoteAccessHostConfig {
        enabled: true,
        shared_root: Some(shared.0.display().to_string()),
        terminal_enabled: false,
    });
    let server = TestWorkspaceServer::start(target.clone(), controller.as_peer(1), runtime);
    let client = client_for(
        &controller,
        TestDirectory::with_trusted(vec![target.trusted_entry("127.0.0.1", server.port(), 1)]),
    );

    // Read-only grant: list and read_text work; mutations, oversized, non-UTF-8 and escapes fail.
    let read_grant = server.grant(&controller.as_peer(1), AccessLevel::Read);
    let listed = client
        .list_directory("target", &read_grant, ".".into())
        .unwrap();
    assert_eq!(listed.path, ".");
    assert_eq!(listed.entries.len(), 3);

    let file = client
        .read_text("target", &read_grant, "package.json".into())
        .unwrap();
    assert_eq!(file.content, "{\"name\":\"demo\"}\n");
    assert_eq!(file.size, file.content.len() as u64);
    assert_eq!(file.version, content_version(file.content.as_bytes()));

    assert_eq!(
        client
            .read_text("target", &read_grant, "big.txt".into())
            .unwrap_err()
            .kind(),
        WorkspaceClientErrorKind::TooLarge
    );
    assert_eq!(
        client
            .read_text("target", &read_grant, "bin.dat".into())
            .unwrap_err()
            .kind(),
        WorkspaceClientErrorKind::NotText
    );
    assert!(client
        .list_directory("target", &read_grant, "..".into())
        .is_err());
    for err in [
        client
            .write_text(
                "target",
                &read_grant,
                "package.json".into(),
                "changed".into(),
                Some(file.version.clone()),
            )
            .unwrap_err(),
        client
            .create_directory("target", &read_grant, "sub".into())
            .unwrap_err(),
        client
            .rename(
                "target",
                &read_grant,
                "package.json".into(),
                "moved.json".into(),
            )
            .unwrap_err(),
        client
            .delete("target", &read_grant, "package.json".into(), false)
            .unwrap_err(),
    ] {
        assert_eq!(err.kind(), WorkspaceClientErrorKind::PermissionDenied);
        assert_eq!(err.message(), DENIED);
    }

    // ReadWrite grant: version-checked saves, mkdir, rename work; delete stays denied.
    let rw_grant = server.grant(&controller.as_peer(1), AccessLevel::ReadWrite);
    assert_eq!(
        client
            .write_text(
                "target",
                &rw_grant,
                "package.json".into(),
                "x".repeat(MAX_REMOTE_TEXT_BYTES + 1),
                None,
            )
            .unwrap_err()
            .kind(),
        WorkspaceClientErrorKind::TooLarge
    );
    let stale_err = client
        .write_text(
            "target",
            &rw_grant,
            "package.json".into(),
            "stale".into(),
            Some("0".repeat(64)),
        )
        .unwrap_err();
    assert_eq!(stale_err.kind(), WorkspaceClientErrorKind::Rejected);
    assert_eq!(
        fs::read_to_string(shared.0.join("package.json")).unwrap(),
        "{\"name\":\"demo\"}\n"
    );

    let next_version = client
        .write_text(
            "target",
            &rw_grant,
            "package.json".into(),
            "{\"name\":\"updated\"}\n".into(),
            Some(file.version),
        )
        .unwrap();
    assert_eq!(next_version, content_version(b"{\"name\":\"updated\"}\n"));
    client
        .create_directory("target", &rw_grant, "sub".into())
        .unwrap();
    client
        .rename(
            "target",
            &rw_grant,
            "package.json".into(),
            "sub/package.json".into(),
        )
        .unwrap();
    assert_eq!(
        client
            .delete("target", &rw_grant, "sub/package.json".into(), false)
            .unwrap_err()
            .kind(),
        WorkspaceClientErrorKind::PermissionDenied
    );

    // ReadWriteDelete grant permits deleting authorized files.
    let del_grant = server.grant(&controller.as_peer(1), AccessLevel::ReadWriteDelete);
    client
        .delete("target", &del_grant, "sub/package.json".into(), false)
        .unwrap();
    assert!(!shared.0.join("sub/package.json").exists());
}

#[test]
fn request_access_cancel_and_revocation_stop_subsequent_access() {
    let shared = TempDir::new("revoke");
    fs::write(shared.0.join("hello.txt"), "hi").unwrap();
    let controller = TestIdentity::generate("controller", "Mac");
    let target = TestIdentity::generate("target", "Windows");
    let mut runtime = RemoteAccessRuntime::new();
    let config = RemoteAccessHostConfig {
        enabled: true,
        shared_root: Some(shared.0.display().to_string()),
        terminal_enabled: false,
    };
    runtime.configure(&config);
    let server = TestWorkspaceServer::start(target.clone(), controller.as_peer(1), runtime);
    let client = client_for(
        &controller,
        TestDirectory::with_trusted(vec![target.trusted_entry("127.0.0.1", server.port(), 1)]),
    );

    assert_eq!(
        client
            .request_access("target", "", AccessLevel::Read, "read".into())
            .unwrap_err()
            .kind(),
        WorkspaceClientErrorKind::IdentityMismatch
    );
    assert_eq!(
        client
            .request_access("target", "wrong-pin", AccessLevel::Read, "read".into())
            .unwrap_err()
            .kind(),
        WorkspaceClientErrorKind::IdentityMismatch
    );
    let receipt = client
        .request_access(
            "target",
            &target.fingerprint(),
            AccessLevel::Read,
            "inspect".into(),
        )
        .unwrap();
    client.cancel_request("target", receipt.request_id).unwrap();

    assert_eq!(
        client
            .read_text("target", "", "hello.txt".into())
            .unwrap_err()
            .kind(),
        WorkspaceClientErrorKind::Revoked
    );

    let grant_id = server.grant(&controller.as_peer(1), AccessLevel::ReadWrite);
    assert_eq!(
        client
            .read_text("target", &grant_id, "hello.txt".into())
            .unwrap()
            .content,
        "hi"
    );

    server.revoke(&controller.as_peer(1), &grant_id);
    for err in [
        client
            .list_directory("target", &grant_id, ".".into())
            .unwrap_err(),
        client
            .read_text("target", &grant_id, "hello.txt".into())
            .unwrap_err(),
        client
            .write_text("target", &grant_id, "hello.txt".into(), "nope".into(), None)
            .unwrap_err(),
    ] {
        assert_eq!(err.kind(), WorkspaceClientErrorKind::Revoked);
        assert_eq!(err.message(), REVOKED);
    }
    assert!(matches!(
        client.get_workspace("target").unwrap(),
        WorkspaceStatus::Locked { .. }
    ));

    server.configure(&RemoteAccessHostConfig {
        enabled: false,
        ..config
    });
    assert_eq!(
        client.get_workspace("target").unwrap_err().kind(),
        WorkspaceClientErrorKind::PermissionDenied
    );
}
