use super::*;
use crate::workspace::{REMOTE_ACCESS_DISABLED_MESSAGE, REVOKED};
use nekolattice_core::RemoteAccessHostConfig;
use std::fs;
use std::net::TcpListener;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

#[test]
fn addressing_trust_pinning_same_display_name_and_impersonation_checks() {
    let dir_a = TempDir::new("same-name-a");
    let dir_b = TempDir::new("same-name-b");
    fs::write(dir_a.0.join("who.txt"), "from-a").unwrap();
    fs::write(dir_b.0.join("who.txt"), "from-b").unwrap();

    let controller = TestIdentity::generate("controller", "Mac");
    let dev_a = TestIdentity::generate("dev-a", "Work PC");
    let dev_b = TestIdentity::generate("dev-b", "Work PC");
    let mut rt_a = RemoteAccessRuntime::new();
    rt_a.configure(&RemoteAccessHostConfig {
        enabled: true,
        shared_root: Some(dir_a.0.display().to_string()),
        terminal_enabled: false,
    });
    let mut rt_b = RemoteAccessRuntime::new();
    rt_b.configure(&RemoteAccessHostConfig {
        enabled: true,
        shared_root: Some(dir_b.0.display().to_string()),
        terminal_enabled: false,
    });
    let srv_a = TestWorkspaceServer::start(dev_a.clone(), controller.as_peer(1), rt_a);
    let srv_b = TestWorkspaceServer::start(dev_b.clone(), controller.as_peer(1), rt_b);
    let grant_a = srv_a.grant(&controller.as_peer(1), AccessLevel::Read);
    let grant_b = srv_b.grant(&controller.as_peer(1), AccessLevel::Read);

    // Nearby address overrides stale trusted host; identical display names never cross.
    let directory = TestDirectory::default();
    directory.set(WorkspacePeerSnapshot {
        nearby: vec![DiscoveredPeer {
            device_id: "dev-a".into(),
            host: "127.0.0.1".into(),
            public_key: Some(dev_a.public_key()),
            fingerprint: Some(dev_a.fingerprint()),
        }],
        trusted: vec![
            dev_a.trusted_entry("192.0.2.99", srv_a.port(), 1),
            dev_b.trusted_entry("127.0.0.1", srv_b.port(), 1),
        ],
    });
    let client = client_for(&controller, directory.clone());
    assert_eq!(
        client
            .read_text("dev-a", &grant_a, "who.txt".into())
            .unwrap()
            .content,
        "from-a"
    );
    assert_eq!(
        client
            .read_text("dev-b", &grant_b, "who.txt".into())
            .unwrap()
            .content,
        "from-b"
    );

    // Nearby device with mismatched public key is refused as untrusted.
    directory.set(WorkspacePeerSnapshot {
        nearby: vec![DiscoveredPeer {
            device_id: "dev-a".into(),
            host: "127.0.0.1".into(),
            public_key: Some(dev_b.public_key()),
            fingerprint: Some(dev_b.fingerprint()),
        }],
        trusted: vec![dev_a.trusted_entry("127.0.0.1", srv_a.port(), 1)],
    });
    assert_eq!(
        client.get_workspace("dev-a").unwrap_err().kind(),
        WorkspaceClientErrorKind::Untrusted
    );

    // Impersonator claiming dev-a's port with dev-b's keypair fails before any command runs.
    let command_reached = Arc::new(AtomicBool::new(false));
    let reached_flag = command_reached.clone();
    let imposter = TestWorkspaceServer::start_with_handler(
        dev_b.clone(),
        controller.as_peer(1),
        Arc::new(Mutex::new(RemoteAccessRuntime::new())),
        move |_, _| {
            reached_flag.store(true, Ordering::Release);
            RemoteAccessResponse::Ack
        },
    );
    directory.set(WorkspacePeerSnapshot {
        nearby: Vec::new(),
        trusted: vec![dev_a.trusted_entry("127.0.0.1", imposter.port(), 1)],
    });
    assert_eq!(
        client.get_workspace("dev-a").unwrap_err().kind(),
        WorkspaceClientErrorKind::IdentityMismatch
    );
    assert!(!command_reached.load(Ordering::Acquire));

    // Re-pairing bumps paired_at_ms; an older pinned Peer must be rejected with Revoked.
    let old_pin = dev_a.as_peer(1);
    directory.set(WorkspacePeerSnapshot {
        nearby: Vec::new(),
        trusted: vec![dev_a.trusted_entry("127.0.0.1", srv_a.port(), 2)],
    });
    let err = client
        .exchange_pinned(
            &old_pin,
            &grant_a,
            RemoteAccessRequest::ListDirectory { path: ".".into() },
        )
        .unwrap_err();
    assert!(matches!(err, ExchangeError::Rejected(msg) if msg == REVOKED));

    // Removing the device from trusted list reports Offline without dialing.
    directory.set(WorkspacePeerSnapshot::default());
    assert_eq!(
        client.get_workspace("dev-a").unwrap_err().kind(),
        WorkspaceClientErrorKind::Offline
    );
}

#[test]
fn disconnect_offline_and_refusal_error_classification_is_preserved() {
    let controller = TestIdentity::generate("controller", "Mac");
    let target = TestIdentity::generate("target", "Windows");

    // Closed port: Disconnected with desktop's expected shareProbe wording.
    let closed_port = {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.local_addr().unwrap().port()
    };
    let directory =
        TestDirectory::with_trusted(vec![target.trusted_entry("127.0.0.1", closed_port, 1)]);
    let client = client_for(&controller, directory.clone());
    let err = client.get_workspace("target").unwrap_err();
    assert_eq!(err.kind(), WorkspaceClientErrorKind::Disconnected);
    assert!(err.message().contains("无法连接远程工作区"));
    assert!(matches!(
        client.exchange_pinned(
            &target.as_peer(1),
            "grant",
            RemoteAccessRequest::ListDirectory { path: ".".into() },
        ),
        Err(ExchangeError::Disconnected(_))
    ));

    // Accepted TCP socket dropped mid-handshake: retryable Disconnected.
    let dropper = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let drop_port = dropper.local_addr().unwrap().port();
    let drop_thread = thread::spawn(move || {
        for _ in 0..2 {
            if let Ok((stream, _)) = dropper.accept() {
                drop(stream);
            }
        }
    });
    directory.set(WorkspacePeerSnapshot {
        nearby: Vec::new(),
        trusted: vec![target.trusted_entry("127.0.0.1", drop_port, 1)],
    });
    assert_eq!(
        client.get_workspace("target").unwrap_err().kind(),
        WorkspaceClientErrorKind::Disconnected
    );
    assert!(matches!(
        client.exchange_pinned(
            &target.as_peer(1),
            "grant",
            RemoteAccessRequest::ListDirectory { path: ".".into() },
        ),
        Err(ExchangeError::Disconnected(_))
    ));
    drop_thread.join().unwrap();

    // Blank host rejected upfront without invoking OS resolver.
    directory.set(WorkspacePeerSnapshot {
        nearby: Vec::new(),
        trusted: vec![target.trusted_entry("   ", REMOTE_ACCESS_PORT, 1)],
    });
    assert_eq!(
        client.get_workspace("target").unwrap_err().kind(),
        WorkspaceClientErrorKind::Offline
    );
    assert!(matches!(
        client.exchange_pinned(
            &target.as_peer(1),
            "grant",
            RemoteAccessRequest::ListDirectory { path: ".".into() },
        ),
        Err(ExchangeError::Rejected(_))
    ));

    // Permission refusal from a live host is never misclassified as Disconnected.
    let server = TestWorkspaceServer::start(
        target.clone(),
        controller.as_peer(1),
        RemoteAccessRuntime::new(),
    );
    directory.set(WorkspacePeerSnapshot {
        nearby: Vec::new(),
        trusted: vec![target.trusted_entry("127.0.0.1", server.port(), 1)],
    });
    assert!(matches!(
        client.exchange_pinned(
            &target.as_peer(1),
            "grant",
            RemoteAccessRequest::ListDirectory { path: ".".into() },
        ),
        Err(ExchangeError::Rejected(msg)) if msg == REMOTE_ACCESS_DISABLED_MESSAGE
    ));
}
