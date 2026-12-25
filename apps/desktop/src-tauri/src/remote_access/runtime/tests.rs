use super::*;
use nekolattice_core::RemoteAccessHostConfig;
use nekolattice_protocol::workspace::{AccessLevel, WorkspaceCall};
use nekolattice_service::workspace::*;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

static NEXT_TEST_DIRECTORY: AtomicU64 = AtomicU64::new(1);
fn peer() -> Peer {
    Peer {
        device_id: "peer-device".into(),
        name: "peer".into(),
        public_key: "key".into(),
        fingerprint: "pin".into(),
        paired_at_ms: 1,
    }
}

fn allow(runtime: &mut RemoteAccessRuntime) {
    runtime
        .decide(
            Decision::Grant {
                epoch: runtime.permissions().epoch,
                device_id: peer().device_id,
                fingerprint: peer().fingerprint,
                paired_at_ms: 1,
                previous: None,
                request_id: None,
                level: AccessLevel::Read,
                lifetime: Lifetime::Session,
                pick_subfolder: false,
            },
            &[peer()],
            None,
        )
        .unwrap();
}

fn send(runtime: &mut RemoteAccessRuntime, request: RemoteAccessRequest) -> RemoteAccessResponse {
    let grant_id = runtime.permissions().grants.first().map(|g| g.id.clone());
    runtime.handle(&peer(), WorkspaceCall::WorkspaceV2 { grant_id, request })
}

fn approve(runtime: &mut RemoteAccessRuntime) -> String {
    let RemoteAccessResponse::Pending(receipt) = send(runtime, start_terminal()) else {
        panic!("one-time prompt required")
    };
    assert_eq!(runtime.terminal_count(), 0);
    let grant_id = runtime.permissions().grants[0].id.clone();
    runtime
        .decide(
            Decision::ApproveTerminal {
                request_id: receipt.request_id,
                grant_id,
            },
            &[peer()],
            None,
        )
        .unwrap();
    runtime.permissions().sessions[0].session_id.clone()
}

struct TestDirectory(PathBuf);

impl TestDirectory {
    fn new(label: &str) -> Self {
        let sequence = NEXT_TEST_DIRECTORY.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "nekodrop-remote-runtime-{label}-{}-{sequence}",
            std::process::id()
        ));
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }

    fn path(&self) -> String {
        self.0.display().to_string()
    }
}

impl Drop for TestDirectory {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn config(enabled: bool, shared_root: Option<String>, terminal: bool) -> RemoteAccessHostConfig {
    RemoteAccessHostConfig {
        enabled,
        shared_root,
        terminal_enabled: terminal,
    }
}

fn error_message(response: RemoteAccessResponse) -> String {
    match response {
        RemoteAccessResponse::Error { message } => message,
        other => panic!("expected error response, got {other:?}"),
    }
}

fn list(path: &str) -> RemoteAccessRequest {
    RemoteAccessRequest::ListDirectory {
        path: path.to_string(),
    }
}

fn start_terminal() -> RemoteAccessRequest {
    RemoteAccessRequest::StartTerminal {
        session_id: String::new(),
        cwd: ".".to_string(),
    }
}

#[test]
fn new_runtime_refuses_every_request_until_enabled() {
    let shared = TestDirectory::new("disabled");
    let mut runtime = RemoteAccessRuntime::new();
    assert_eq!(
        error_message(send(&mut runtime, RemoteAccessRequest::GetWorkspace)),
        REMOTE_ACCESS_DISABLED_MESSAGE
    );

    // 共享文件夹和终端都已选好，但总开关关闭时仍然全部拒绝。
    runtime.configure(&config(false, Some(shared.path()), true));
    for request in [
        RemoteAccessRequest::GetWorkspace,
        list("."),
        start_terminal(),
    ] {
        assert_eq!(
            error_message(send(&mut runtime, request)),
            REMOTE_ACCESS_DISABLED_MESSAGE
        );
    }
}

#[test]
fn enabled_runtime_without_shared_root_has_no_home_fallback() {
    let mut runtime = RemoteAccessRuntime::new();
    runtime.configure(&config(true, None, false));

    for request in [
        RemoteAccessRequest::GetWorkspace,
        list("."),
        RemoteAccessRequest::ReadFile {
            path: ".zshrc".to_string(),
            offset: 0,
            max_bytes: 16,
        },
        RemoteAccessRequest::CreateDirectory {
            path: "new".to_string(),
        },
    ] {
        assert_eq!(
            error_message(send(&mut runtime, request)),
            SHARED_ROOT_MISSING_MESSAGE
        );
    }
}

#[test]
fn requests_stay_inside_the_target_chosen_shared_root() {
    let shared = TestDirectory::new("shared");
    fs::write(shared.0.join("notes.txt"), "hello").unwrap();
    let mut runtime = RemoteAccessRuntime::new();
    runtime.configure(&config(true, Some(shared.path()), false));
    allow(&mut runtime);

    match send(&mut runtime, RemoteAccessRequest::GetWorkspace) {
        RemoteAccessResponse::WorkspaceOpened {
            root_label,
            current_path,
            copy_resume,
        } => {
            assert!(copy_resume);
            assert_eq!(
                Some(root_label),
                shared
                    .0
                    .file_name()
                    .map(|name| name.to_string_lossy().to_string())
            );
            assert_eq!(current_path, ".");
        }
        other => panic!("expected workspace, got {other:?}"),
    }
    match send(&mut runtime, list(".")) {
        RemoteAccessResponse::Directory { entries, .. } => {
            assert_eq!(entries.len(), 1);
            assert_eq!(entries[0].name, "notes.txt");
        }
        other => panic!("expected directory, got {other:?}"),
    }
    assert!(matches!(
        send(&mut runtime, list("..")),
        RemoteAccessResponse::Error { .. }
    ));
}

#[test]
fn missing_shared_root_is_reported_instead_of_falling_back() {
    let shared = TestDirectory::new("removed");
    let removed_path = shared.path();
    drop(shared);
    let mut runtime = RemoteAccessRuntime::new();
    runtime.configure(&config(true, Some(removed_path), false));

    assert!(runtime.shared_root_label().is_none());
    let reason = runtime.shared_root_error().expect("open error is recorded");
    assert!(reason.starts_with("共享文件夹不可用"));
    assert_eq!(
        error_message(send(&mut runtime, RemoteAccessRequest::GetWorkspace)),
        SHARED_ROOT_MISSING_MESSAGE
    );
    assert!(!reason.is_empty());
}

#[test]
fn terminal_requires_separate_target_consent() {
    let shared = TestDirectory::new("terminal-off");
    let mut runtime = RemoteAccessRuntime::new();
    runtime.configure(&config(true, Some(shared.path()), false));
    allow(&mut runtime);

    assert_eq!(
        error_message(send(&mut runtime, start_terminal())),
        TERMINAL_DISABLED_MESSAGE
    );
    assert_eq!(runtime.terminal_count(), 0);
}

#[test]
fn turning_terminal_or_access_off_closes_open_sessions() {
    let shared = TestDirectory::new("terminal-on");
    let mut runtime = RemoteAccessRuntime::new();
    runtime.configure(&config(true, Some(shared.path()), true));

    allow(&mut runtime);
    let session_id = approve(&mut runtime);
    assert_eq!(runtime.terminal_count(), 1);

    runtime.configure(&config(true, Some(shared.path()), false));
    assert_eq!(runtime.terminal_count(), 0);
    let poll = RemoteAccessRequest::PollTerminal {
        session_id,
        max_chunks: 1,
    };
    assert!(matches!(
        send(&mut runtime, poll),
        RemoteAccessResponse::Error { .. }
    ));

    runtime.configure(&config(true, Some(shared.path()), true));
    assert!(!approve(&mut runtime).is_empty());
    assert_eq!(runtime.terminal_count(), 1);
    runtime.configure(&config(false, Some(shared.path()), true));
    assert_eq!(runtime.terminal_count(), 0);
}

#[test]
fn controller_cannot_send_a_workspace_root() {
    let request = r#"{"op":"select_workspace_root","root_path":"/"}"#;
    assert!(serde_json::from_str::<RemoteAccessRequest>(request).is_err());
}

#[test]
fn workspace_response_does_not_reveal_absolute_paths() {
    let response = RemoteAccessResponse::WorkspaceOpened {
        root_label: "Shared".to_string(),
        current_path: ".".to_string(),
        copy_resume: true,
    };
    let json = serde_json::to_value(&response).unwrap();
    assert!(json.get("root_path").is_none());
    assert_eq!(json["root_label"], "Shared");
}
