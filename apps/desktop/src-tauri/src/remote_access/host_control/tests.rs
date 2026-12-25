//! 回环端到端：真实 TCP + 认证会话，验证被控端开关与授权边界（#296）。

use super::*;
use std::fs;
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use nekolattice_protocol::MessageKind;

use crate::remote_access::{AuthenticatedSession, RemoteAccessRequest, RemoteAccessResponse};
use nekolattice_protocol::workspace::{AccessLevel, WorkspaceCall};
use nekolattice_service::workspace::{
    Lifetime, SHARED_ROOT_MISSING_MESSAGE, TERMINAL_DISABLED_MESSAGE, UPGRADE,
};

static NEXT_TEST_DIRECTORY: AtomicU64 = AtomicU64::new(1);

struct TestDirectory(PathBuf);

impl TestDirectory {
    fn new(label: &str) -> Self {
        let sequence = NEXT_TEST_DIRECTORY.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "nekodrop-remote-host-{label}-{}-{sequence}",
            std::process::id()
        ));
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }
}

impl Drop for TestDirectory {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn loopback_host() -> RemoteAccessHost {
    RemoteAccessHost::new(SocketAddr::from(([127, 0, 0, 1], 0)))
}

fn trusted_record(identity: &LocalDeviceIdentity) -> TrustedDeviceRecord {
    let public = identity.public_identity();
    TrustedDeviceRecord {
        schema_version: 1,
        device_id: public.device_id,
        device_name: public.device_name,
        alias: None,
        platform: "macos".to_string(),
        host: "127.0.0.1".to_string(),
        port: 45821,
        public_key: identity.public_key().unwrap(),
        public_key_fingerprint: public.public_key_fingerprint,
        pairing_code: "000000".to_string(),
        paired_at_ms: 0,
        last_seen_at_ms: 0,
    }
}

fn shared_config(root: &TestDirectory, terminal: bool) -> RemoteAccessHostConfig {
    RemoteAccessHostConfig {
        enabled: true,
        shared_root: Some(root.0.display().to_string()),
        terminal_enabled: terminal,
    }
}

fn send(
    addr: SocketAddr,
    controller: &LocalDeviceIdentity,
    request: RemoteAccessRequest,
) -> Result<RemoteAccessResponse, String> {
    send_wire(addr, controller, WorkspaceCall::Legacy(request))
}

fn send_wire(
    addr: SocketAddr,
    controller: &LocalDeviceIdentity,
    request: WorkspaceCall,
) -> Result<RemoteAccessResponse, String> {
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(2))
        .map_err(|error| error.to_string())?;
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .map_err(|error| error.to_string())?;
    let signer = controller.clone();
    let mut session = AuthenticatedSession::connect_initiator(
        &mut stream,
        &controller.public_identity(),
        move |binding| signer.sign_session_identity_binding(binding),
        |_, _| Ok(()),
    )?;
    session.write_payload(&mut stream, MessageKind::AgentCommand, &request)?;
    session.read_payload_once(&mut stream, MessageKind::AgentResult)
}

fn error_message(response: RemoteAccessResponse) -> String {
    match response {
        RemoteAccessResponse::Error { message } => message,
        other => panic!("expected error response, got {other:?}"),
    }
}

#[test]
fn disabled_host_does_not_listen() {
    let host = loopback_host();
    let identity = LocalDeviceIdentity::generate_for_tests();
    let trusted = Arc::new(Mutex::new(Vec::new()));

    let status = host.apply(&RemoteAccessHostConfig::default(), &identity, &trusted);

    assert!(!status.enabled);
    assert!(!status.listening);
    assert!(host.listening_addr().is_none());
}

#[test]
fn paired_controller_only_reaches_the_shared_folder_and_no_terminal() {
    let shared = TestDirectory::new("shared");
    fs::write(shared.0.join("notes.txt"), "hello").unwrap();
    let host_identity = LocalDeviceIdentity::generate_for_tests();
    let controller = LocalDeviceIdentity::generate_for_tests();
    let trusted = Arc::new(Mutex::new(vec![trusted_record(&controller)]));
    let host = loopback_host();

    let status = host.apply(
        &RemoteAccessHostConfig {
            enabled: true,
            ..RemoteAccessHostConfig::default()
        },
        &host_identity,
        &trusted,
    );
    assert!(status.listening);
    let addr = host.listening_addr().unwrap();
    let response = send(addr, &controller, RemoteAccessRequest::GetWorkspace).unwrap();
    assert_eq!(error_message(response), SHARED_ROOT_MISSING_MESSAGE);

    let config = shared_config(&shared, false);
    let status = host.apply(&config, &host_identity, &trusted);
    assert_eq!(host.listening_addr(), Some(addr));
    assert!(matches!(
        send(addr, &controller, RemoteAccessRequest::GetWorkspace).unwrap(),
        RemoteAccessResponse::Locked { .. }
    ));
    let p = workspace_peer(&trusted_record(&controller));
    host.decide(
        Decision::Grant {
            epoch: status.permissions.epoch,
            device_id: p.device_id,
            fingerprint: p.fingerprint,
            paired_at_ms: p.paired_at_ms,
            previous: None,
            request_id: None,
            level: AccessLevel::Read,
            lifetime: Lifetime::Session,
            pick_subfolder: false,
        },
        &trusted.lock().unwrap(),
        None,
    )
    .unwrap();
    assert_eq!(
        error_message(
            send(
                addr,
                &controller,
                RemoteAccessRequest::ListDirectory { path: ".".into() }
            )
            .unwrap()
        ),
        UPGRADE
    );
    let id = host.status(&config).permissions.grants[0].id.clone();
    let scoped = |request| {
        send_wire(
            addr,
            &controller,
            WorkspaceCall::WorkspaceV2 {
                grant_id: Some(id.clone()),
                request,
            },
        )
    };
    match send(addr, &controller, RemoteAccessRequest::GetWorkspace).unwrap() {
        RemoteAccessResponse::Granted(info) => {
            assert_eq!(info.grant_id, id);
            assert_eq!(info.current_path, ".")
        }
        other => panic!("expected workspace, got {other:?}"),
    }
    let listing = scoped(RemoteAccessRequest::ListDirectory {
        path: ".".to_string(),
    })
    .unwrap();
    assert!(matches!(
        listing,
        RemoteAccessResponse::Directory { ref entries, .. } if entries.len() == 1
    ));
    let outside = scoped(RemoteAccessRequest::ListDirectory {
        path: "..".to_string(),
    })
    .unwrap();
    assert!(matches!(outside, RemoteAccessResponse::Error { .. }));
    let terminal = scoped(RemoteAccessRequest::StartTerminal {
        session_id: String::new(),
        cwd: ".".to_string(),
    })
    .unwrap();
    assert_eq!(error_message(terminal), TERMINAL_DISABLED_MESSAGE);

    host.apply(&RemoteAccessHostConfig::default(), &host_identity, &trusted);
}

#[test]
fn unpaired_device_is_rejected_during_handshake() {
    let shared = TestDirectory::new("unpaired");
    let host_identity = LocalDeviceIdentity::generate_for_tests();
    let paired = LocalDeviceIdentity::generate_for_tests();
    let stranger = LocalDeviceIdentity::generate_for_tests();
    let trusted = Arc::new(Mutex::new(vec![trusted_record(&paired)]));
    let host = loopback_host();
    host.apply(&shared_config(&shared, true), &host_identity, &trusted);
    let addr = host.listening_addr().unwrap();

    assert!(send(addr, &stranger, RemoteAccessRequest::GetWorkspace).is_err());

    host.apply(&RemoteAccessHostConfig::default(), &host_identity, &trusted);
}

#[test]
fn turning_remote_access_off_closes_the_port() {
    let shared = TestDirectory::new("off");
    let host_identity = LocalDeviceIdentity::generate_for_tests();
    let controller = LocalDeviceIdentity::generate_for_tests();
    let trusted = Arc::new(Mutex::new(vec![trusted_record(&controller)]));
    let host = loopback_host();
    host.apply(&shared_config(&shared, false), &host_identity, &trusted);
    let addr = host.listening_addr().unwrap();
    assert!(send(addr, &controller, RemoteAccessRequest::GetWorkspace).is_ok());

    let status = host.apply(
        &RemoteAccessHostConfig {
            enabled: false,
            ..shared_config(&shared, false)
        },
        &host_identity,
        &trusted,
    );

    assert!(!status.listening);
    assert!(host.listening_addr().is_none());
    assert!(TcpStream::connect_timeout(&addr, Duration::from_millis(500)).is_err());
}

#[test]
fn signed_claim_conflict_and_inflight_revoke_follow_one_grant() {
    use nekolattice_storage::workspace::{
        content_version,
        journal::{Operation, Outcome},
        CONFLICT,
    };
    use RemoteAccessRequest as Request;
    use RemoteAccessResponse as Response;

    let shared = TestDirectory::new("approved");
    let project = shared.0.join("project");
    let file = project.join("note.md");
    fs::create_dir(&project).unwrap();
    fs::write(&file, "base").unwrap();
    fs::write(shared.0.join("private.txt"), "not shared").unwrap();
    let local = LocalDeviceIdentity::generate_for_tests();
    let remote = LocalDeviceIdentity::generate_for_tests();
    let other = LocalDeviceIdentity::generate_for_tests();
    let trusted = Arc::new(Mutex::new(vec![
        trusted_record(&remote),
        trusted_record(&other),
    ]));
    let config = shared_config(&shared, false);
    let host = loopback_host();
    let status = host.apply(&config, &local, &trusted);
    let addr = host.listening_addr().unwrap();
    let call = |identity: &LocalDeviceIdentity, grant_id, request| {
        send_wire(
            addr,
            identity,
            WorkspaceCall::WorkspaceV2 { grant_id, request },
        )
        .unwrap()
    };
    let Response::Pending(r) = call(
        &remote,
        None,
        Request::RequestAccess {
            level: AccessLevel::ReadWrite,
            reason: "edit".into(),
        },
    ) else {
        panic!("no receipt")
    };
    let pending = &host.status(&config).permissions.pending[0];
    assert_eq!(pending.request_id, r.request_id);
    let peer = workspace_peer(&trusted_record(&remote));
    assert_eq!(pending.fingerprint, peer.fingerprint);
    host.decide(
        Decision::Grant {
            epoch: status.permissions.epoch,
            device_id: peer.device_id,
            fingerprint: peer.fingerprint,
            paired_at_ms: peer.paired_at_ms,
            previous: None,
            request_id: Some(r.request_id),
            level: AccessLevel::ReadWrite,
            lifetime: Lifetime::Session,
            pick_subfolder: true,
        },
        &trusted.lock().unwrap(),
        Some(&project),
    )
    .unwrap();
    let Response::Granted(workspace) = call(&remote, None, Request::GetWorkspace) else {
        panic!("no grant")
    };
    assert_eq!(workspace.root_label, "project");
    let id = workspace.grant_id;
    let run = |request| call(&remote, Some(id.clone()), request);
    let read = || Request::ReadFile {
        path: "note.md".into(),
        offset: 0,
        max_bytes: 128,
    };
    assert!(matches!(
        call(&other, None, Request::GetWorkspace),
        Response::Locked { .. }
    ));
    assert!(matches!(
        call(&other, Some(id.clone()), read()),
        Response::Error { .. }
    ));
    let Response::FileChunk { bytes, .. } = run(read()) else {
        panic!("no file")
    };
    assert_eq!(bytes, b"base");
    fs::write(&file, "local").unwrap();
    let save = |version| Request::SaveFile {
        path: "note.md".into(),
        expected_sha256: Some(version),
        bytes: b"remote".to_vec(),
    };
    assert_eq!(error_message(run(save(content_version(&bytes)))), CONFLICT);
    assert_eq!(fs::read(&file).unwrap(), b"local");
    assert_eq!(run(save(content_version(b"local"))), Response::Ack);
    assert_eq!(
        content_version(&fs::read(&file).unwrap()),
        content_version(b"remote")
    );

    let folder = format!(".nekolattice-upload-{}", "a".repeat(32));
    assert_eq!(
        run(Request::CreateDirectory {
            path: folder.clone()
        }),
        Response::Ack
    );
    let chunk = |offset| Request::WriteFile {
        path: format!("{folder}/payload"),
        offset,
        truncate: offset == 0,
        bytes: vec![10, 20],
    };
    assert_eq!(run(chunk(0)), Response::Ack);
    host.decide(
        Decision::Revoke {
            grant_id: id.clone(),
        },
        &trusted.lock().unwrap(),
        None,
    )
    .unwrap();
    assert!(!project.join(&folder).exists());
    assert!(matches!(run(chunk(2)), Response::Error { .. }));
    assert!(matches!(run(read()), Response::Error { .. }));
    assert!(matches!(
        call(&remote, None, Request::GetWorkspace),
        Response::Locked { .. }
    ));
    let events = host.audit().unwrap();
    for pair in [
        (Operation::Request, Outcome::Pending),
        (Operation::Grant, Outcome::Allowed),
        (Operation::Save, Outcome::Conflict),
        (Operation::Save, Outcome::Allowed),
        (Operation::Revoke, Outcome::Revoked),
        (Operation::Upload, Outcome::Denied),
    ] {
        assert!(
            events.iter().any(|e| (e.operation, e.outcome) == pair),
            "missing {pair:?}"
        );
    }
    host.apply(&RemoteAccessHostConfig::default(), &local, &trusted);
}
