//! Exercise the desktop's client and listener over authenticated TCP. Both identities
//! and all paths are disposable, and the peer grants a folder but no terminal.
use super::fixtures::{trusted_record_with_public_key, unique_bundle_temp_dir};
use super::*;
use crate::device_identity::LocalDeviceIdentity;
use crate::remote_access::{
    DesktopWorkspaceDirectory, RemoteAccessHost, RemoteAccessRequest as Req,
    RemoteAccessResponse as Res,
};
use nekolattice_core::RemoteAccessHostConfig;
use nekolattice_protocol::workspace::{AccessLevel, WorkspaceCall};
use nekolattice_service::workspace::{
    copy::{CopyJobs, WorkspaceCopy},
    Decision, Lifetime, Peer, RemoteWorkspaceClient,
};
use nekolattice_storage::sha256_file;

#[test]
fn workspace_copy_uploads_and_downloads_binary_through_pinned_tcp() {
    round_trip(false);
}

#[test]
fn workspace_copy_recovers_a_lost_write_ack_and_a_real_tcp_eof_without_restarting() {
    round_trip(true);
}

fn round_trip(interrupt: bool) {
    use nekolattice_service::workspace::copy::ExchangeError;
    use std::cell::Cell;
    let local = LocalDeviceIdentity::generate_for_tests();
    let remote = LocalDeviceIdentity::generate_for_tests();
    let client = local.public_identity();
    let server = remote.public_identity();
    let trusted = Arc::new(Mutex::new(vec![trusted_record_with_public_key(
        &client.device_id,
        &client.device_name,
        &local.public_key().unwrap(),
        &client.public_key_fingerprint,
    )]));
    let mut target_record = trusted_record_with_public_key(
        &server.device_id,
        &server.device_name,
        &remote.public_key().unwrap(),
        &server.public_key_fingerprint,
    );
    target_record.host = "127.0.0.1".into();
    let peer = Peer {
        device_id: server.device_id,
        name: server.device_name,
        fingerprint: server.public_key_fingerprint,
        paired_at_ms: u64::try_from(target_record.paired_at_ms).unwrap_or(u64::MAX),
        public_key: remote.public_key().unwrap(),
    };
    let controller_trusted = Arc::new(Mutex::new(vec![target_record]));
    let controller_nearby = Arc::new(Mutex::new(Vec::new()));
    let root = unique_bundle_temp_dir("workspace-tcp");
    let shared = root.join("shared");
    let downloads = root.join("local");
    fs::create_dir_all(shared.join("dir")).unwrap();
    fs::create_dir(&downloads).unwrap();
    let bridge = Arc::new(LocalBridgeRuntimeState::default());
    let watcher = serde_json::json!({
        "client_id": "test.editor", "display_name": "Editor", "app_kind": "editor"
    });
    let prompt = crate::local_bridge_runtime::post_test_request(
        &bridge,
        serde_json::json!({
            "kind":"authorization.request",
            "payload":{
                "request_id":"ask", "client":watcher, "requested_scopes":["workspace.changes.read"],
                "reason":"Reload changed files"
            }
        }),
    );
    let decision = bridge
        .pending_authorization
        .lock()
        .unwrap()
        .as_ref()
        .unwrap()
        .decision_id;
    confirm_local_bridge_runtime_authorization_at(
        &bridge,
        decision,
        prompt["authorization_code"].as_str().unwrap(),
        now_ms(),
        |records| save_local_bridge_authorizations_at(&root.join("grants.json"), records, now_ms()),
    )
    .unwrap();
    let host = RemoteAccessHost::new(([127, 0, 0, 1], 0).into()).with_bridge(bridge.clone());
    let config = RemoteAccessHostConfig {
        enabled: true,
        shared_root: Some(shared.display().to_string()),
        terminal_enabled: false,
    };
    assert!(host.apply(&config, &remote, &trusted).listening);
    let address = host.listening_addr().unwrap();
    let status = host.status(&config);
    host.decide(
        Decision::Grant {
            epoch: status.permissions.epoch,
            device_id: client.device_id.clone(),
            fingerprint: client.public_key_fingerprint.clone(),
            paired_at_ms: 1,
            previous: None,
            request_id: None,
            level: AccessLevel::ReadWrite,
            lifetime: Lifetime::Session,
            pick_subfolder: false,
        },
        &trusted.lock().unwrap(),
        None,
    )
    .unwrap();
    let grant_id = host.status(&config).permissions.grants[0].id.clone();
    let workspace_client = RemoteWorkspaceClient::new(
        local.clone(),
        DesktopWorkspaceDirectory::with_port(controller_nearby, controller_trusted, address.port()),
    );
    let lost_publish = Cell::new(false);
    let lost_write = Cell::new(false);
    let lost_read = Cell::new(false);
    let writes = Cell::new(0);
    let reads_at_zero = Cell::new(0);
    let request = |op| {
        let fail_ack = if let Req::WriteFile { offset, .. } = &op {
            writes.set(writes.get() + 1);
            interrupt && *offset > 0 && !lost_write.replace(true)
        } else if matches!(&op, Req::Rename { .. }) {
            interrupt && !lost_publish.replace(true)
        } else {
            false
        };
        if let Req::ReadFile { offset, path, .. } = &op {
            if path == "dir/片段.bin" {
                if *offset == 0 {
                    reads_at_zero.set(reads_at_zero.get() + 1);
                } else if interrupt && !lost_read.replace(true) {
                    // This one client connection is cut before the handshake
                    // finishes. The subsequent attempt uses the real host again.
                    let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
                    let addr = listener.local_addr().unwrap();
                    let cut = std::thread::spawn(move || drop(listener.accept().unwrap()));
                    let err = workspace_client
                        .exchange_at(
                            addr,
                            &peer,
                            WorkspaceCall::WorkspaceV2 {
                                grant_id: Some(grant_id.clone()),
                                request: op,
                            },
                        )
                        .unwrap_err();
                    cut.join().unwrap();
                    assert!(matches!(err, ExchangeError::Disconnected(_)));
                    return Err(err);
                }
            }
        }
        let response = workspace_client.exchange_pinned(&peer, &grant_id, op)?;
        if fail_ack {
            assert_eq!(response, Res::Ack);
            return Err(ExchangeError::Disconnected("lost ack".into()));
        }
        Ok(response)
    };
    let jobs = CopyJobs::default();
    let name = "片段.bin";
    let source = root.join(name);
    let bytes: Vec<u8> = (0..=255u8).cycle().take(256 * 1024 + 231).collect();
    fs::write(&source, bytes).unwrap();
    let expected = sha256_file(&source).unwrap();
    let up = jobs.start("upload".into()).unwrap();
    let published = WorkspaceCopy {
        job: &up,
        root_label: "shared",
        request,
    }
    .upload("dir", &source)
    .unwrap();
    assert_eq!(published, name);
    assert_eq!(
        sha256_file(&shared.join("dir").join(name)).unwrap(),
        expected
    );
    drop(up);
    let Res::Directory { entries, .. } =
        request(Req::ListDirectory { path: "dir".into() }).unwrap()
    else {
        panic!("directory unavailable")
    };
    assert_eq!(entries.len(), 1);
    let f = &entries[0];
    let down = jobs.start("download".into()).unwrap();
    let mut copy = WorkspaceCopy {
        job: &down,
        root_label: "shared",
        request,
    };
    copy.download(&f.path, f.size, f.modified_unix_ms, &downloads)
        .unwrap();
    assert_eq!(sha256_file(&downloads.join(name)).unwrap(), expected);
    assert_eq!(writes.get(), 2, "no duplicate payloads");
    assert_eq!(reads_at_zero.get(), 2, "one read and one verification");
    assert_eq!((lost_write.get(), lost_read.get()), (interrupt, interrupt));
    assert_eq!(lost_publish.get(), interrupt);
    let poll = crate::local_bridge_runtime::post_test_request(
        &bridge,
        serde_json::json!({
            "kind":"events.poll",
            "payload":{"request_id":"poll","client":watcher, "include_workspace_changes":true}
        }),
    );
    assert_eq!(poll["status"], "ok");
    let events = poll["events"].as_array().unwrap();
    assert_eq!(events.len(), 1, "only final publication changes a file");
    assert_eq!(events[0]["kind"], "workspace.changed");
    let payload = &events[0]["payload"];
    assert_eq!(payload["path"], "dir/片段.bin");
    assert_eq!(payload["operation"], "upload");
    assert_eq!(payload.as_object().unwrap().len(), 4);
    assert_eq!(payload["event_id"], poll["events_next_after_id"]);
    assert!(payload["changed_at_ms"].as_u64().unwrap() > 0);
    assert!(!poll.to_string().contains(&grant_id));
    assert!(!poll.to_string().contains(".nekolattice-upload-"));
    assert_eq!(
        host.status(&config)
            .permissions
            .last_change
            .unwrap()
            .path
            .as_deref(),
        Some("dir/片段.bin")
    );
    // Loss of trust must also stop the very next chunk.
    trusted.lock().unwrap().clear();
    assert!(request(Req::ReadFile {
        path: f.path.clone(),
        offset: 0,
        max_bytes: 16
    })
    .is_err());
    drop(host);
    fs::remove_dir_all(root).unwrap();
}
