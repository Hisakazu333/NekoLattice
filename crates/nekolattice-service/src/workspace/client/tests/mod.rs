mod permissions;
mod trust_and_network;

use super::transport::verify_peer_binding;
use super::*;
use crate::workspace::session::AuthenticatedSession;
use crate::workspace::{Decision, Lifetime, RemoteAccessRuntime};
use nekolattice_core::RemoteAccessHostConfig;
use nekolattice_protocol::{
    Capability, DeviceIdentity, DeviceIdentitySigningKey, DeviceKind, MessageKind, PlatformKind,
    SessionIdentityBinding, SignedSessionIdentityBinding,
};
use std::fs;
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

static NEXT_DIR: AtomicU64 = AtomicU64::new(1);

pub(super) struct TempDir(pub(super) PathBuf);

impl TempDir {
    pub(super) fn new(label: &str) -> Self {
        let seq = NEXT_DIR.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "nekolattice-ws-client-{label}-{}-{seq}",
            std::process::id()
        ));
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[derive(Clone)]
pub(super) struct TestIdentity {
    pub(super) device_id: String,
    pub(super) device_name: String,
    signing_key: Arc<DeviceIdentitySigningKey>,
}

impl TestIdentity {
    pub(super) fn generate(device_id: &str, device_name: &str) -> Self {
        Self {
            device_id: device_id.into(),
            device_name: device_name.into(),
            signing_key: Arc::new(DeviceIdentitySigningKey::generate().unwrap()),
        }
    }

    pub(super) fn public_key(&self) -> String {
        self.signing_key.public_key().public_key
    }

    pub(super) fn fingerprint(&self) -> String {
        self.signing_key.public_key().fingerprint
    }

    pub(super) fn as_peer(&self, paired_at_ms: u64) -> Peer {
        Peer {
            device_id: self.device_id.clone(),
            name: self.device_name.clone(),
            fingerprint: self.fingerprint(),
            paired_at_ms,
            public_key: self.public_key(),
        }
    }

    pub(super) fn trusted_entry(
        &self,
        host: &str,
        port: u16,
        paired_at_ms: u64,
    ) -> TrustedWorkspacePeer {
        TrustedWorkspacePeer {
            peer: self.as_peer(paired_at_ms),
            host: host.into(),
            port,
        }
    }
}

impl WorkspaceClientIdentity for TestIdentity {
    fn public_identity(&self) -> DeviceIdentity {
        DeviceIdentity::new(
            self.device_id.clone(),
            self.device_name.clone(),
            DeviceKind::Desktop,
            PlatformKind::Macos,
            self.fingerprint(),
            vec![
                Capability::EncryptedSession,
                Capability::AgentCommand,
                Capability::DesktopAgentHost,
            ],
        )
    }

    fn sign_session_identity_binding(
        &self,
        binding: SessionIdentityBinding,
    ) -> Result<SignedSessionIdentityBinding, String> {
        SignedSessionIdentityBinding::sign(binding, &self.signing_key).map_err(|e| e.message)
    }
}

#[derive(Clone, Default)]
pub(super) struct TestDirectory {
    snapshot: Arc<Mutex<WorkspacePeerSnapshot>>,
}

impl TestDirectory {
    pub(super) fn with_trusted(trusted: Vec<TrustedWorkspacePeer>) -> Self {
        Self {
            snapshot: Arc::new(Mutex::new(WorkspacePeerSnapshot {
                nearby: Vec::new(),
                trusted,
            })),
        }
    }

    pub(super) fn set(&self, snapshot: WorkspacePeerSnapshot) {
        *self.snapshot.lock().unwrap() = snapshot;
    }
}

impl WorkspacePeerDirectory for TestDirectory {
    fn snapshot(&self) -> Result<WorkspacePeerSnapshot, String> {
        Ok(self.snapshot.lock().unwrap().clone())
    }
}

pub(super) struct TestWorkspaceServer {
    addr: SocketAddr,
    runtime: Arc<Mutex<RemoteAccessRuntime>>,
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl TestWorkspaceServer {
    pub(super) fn start(
        identity: TestIdentity,
        trusted_peer: Peer,
        runtime: RemoteAccessRuntime,
    ) -> Self {
        let runtime = Arc::new(Mutex::new(runtime));
        let handler_runtime = runtime.clone();
        Self::start_with_handler(identity, trusted_peer, runtime, move |peer, call| {
            handler_runtime.lock().unwrap().handle(peer, call)
        })
    }

    pub(super) fn start_with_handler<F>(
        identity: TestIdentity,
        trusted_peer: Peer,
        runtime: Arc<Mutex<RemoteAccessRuntime>>,
        handler: F,
    ) -> Self
    where
        F: Fn(&Peer, WorkspaceCall) -> RemoteAccessResponse + Send + Sync + 'static,
    {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let addr = listener.local_addr().unwrap();
        listener.set_nonblocking(true).unwrap();
        let stop = Arc::new(AtomicBool::new(false));
        let thread_stop = stop.clone();
        let handler = Arc::new(handler);
        let handle = thread::spawn(move || {
            while !thread_stop.load(Ordering::Acquire) {
                match listener.accept() {
                    Ok((mut stream, _)) => {
                        let _ = stream.set_nonblocking(false);
                        let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
                        let _ = stream.set_write_timeout(Some(Duration::from_secs(3)));
                        let sign_id = identity.clone();
                        let expected = trusted_peer.clone();
                        let Ok((mut session, _)) = AuthenticatedSession::accept_responder(
                            &mut stream,
                            &identity.public_identity(),
                            |binding| sign_id.sign_session_identity_binding(binding),
                            |peer_id, binding| verify_peer_binding(&expected, peer_id, binding),
                        ) else {
                            continue;
                        };
                        let Ok(call): Result<WorkspaceCall, _> =
                            session.read_payload_once(&mut stream, MessageKind::AgentCommand)
                        else {
                            continue;
                        };
                        let response = handler(&trusted_peer, call);
                        let _ =
                            session.write_payload(&mut stream, MessageKind::AgentResult, &response);
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(5));
                    }
                    Err(_) => break,
                }
            }
        });
        Self {
            addr,
            runtime,
            stop,
            handle: Some(handle),
        }
    }

    pub(super) fn port(&self) -> u16 {
        self.addr.port()
    }

    pub(super) fn configure(&self, config: &RemoteAccessHostConfig) {
        self.runtime.lock().unwrap().configure(config);
    }

    pub(super) fn grant(&self, peer: &Peer, level: AccessLevel) -> String {
        let mut rt = self.runtime.lock().unwrap();
        let epoch = rt.permissions().epoch;
        let previous = rt.permissions().grants.first().map(|g| g.id.clone());
        rt.decide(
            Decision::Grant {
                epoch,
                device_id: peer.device_id.clone(),
                fingerprint: peer.fingerprint.clone(),
                paired_at_ms: peer.paired_at_ms,
                previous,
                request_id: None,
                level,
                lifetime: Lifetime::Session,
                pick_subfolder: false,
            },
            std::slice::from_ref(peer),
            None,
        )
        .unwrap();
        rt.permissions().grants[0].id.clone()
    }

    pub(super) fn revoke(&self, peer: &Peer, grant_id: &str) {
        self.runtime
            .lock()
            .unwrap()
            .decide(
                Decision::Revoke {
                    grant_id: grant_id.into(),
                },
                std::slice::from_ref(peer),
                None,
            )
            .unwrap();
    }
}

impl Drop for TestWorkspaceServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

pub(super) fn client_for(
    identity: &TestIdentity,
    directory: TestDirectory,
) -> RemoteWorkspaceClient<TestIdentity, TestDirectory> {
    RemoteWorkspaceClient::with_timeouts(
        identity.clone(),
        directory,
        Duration::from_secs(2),
        Duration::from_secs(5),
    )
}
