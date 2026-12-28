use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use nekolattice_protocol::{DeviceIdentity, MessageKind, SignedSessionIdentityBinding};

use crate::device_identity::LocalDeviceIdentity;
use crate::trusted_devices::TrustedDeviceRecord;

use super::session::AuthenticatedSession;
use super::workspace_peer;
use nekolattice_protocol::workspace::WorkspaceCall;
use nekolattice_service::workspace::RemoteAccessRuntime;

const MAX_REMOTE_ACCESS_CONNECTIONS: usize = 8;
const REMOTE_ACCESS_IO_TIMEOUT: Duration = Duration::from_secs(15);

/// 正在运行的远程工作区监听。调用 [`RemoteAccessListener::stop`] 或丢弃后，
/// 接收线程退出并关闭端口；只有本机开启远程工作区时才会存在。
#[derive(Debug)]
pub struct RemoteAccessListener {
    local_addr: SocketAddr,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl RemoteAccessListener {
    pub fn local_addr(&self) -> SocketAddr {
        self.local_addr
    }

    /// 停止接收新连接，等待接收线程退出（端口随之关闭）。
    pub fn stop(mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl Drop for RemoteAccessListener {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
    }
}

pub fn start_remote_access_listener(
    bind_addr: SocketAddr,
    runtime: Arc<Mutex<RemoteAccessRuntime>>,
    local_device_identity: LocalDeviceIdentity,
    trusted_devices: Arc<Mutex<Vec<TrustedDeviceRecord>>>,
) -> Result<RemoteAccessListener, String> {
    let listener =
        TcpListener::bind(bind_addr).map_err(|error| format!("无法启动远程工作区监听：{error}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|error| format!("无法设置远程工作区监听状态：{error}"))?;
    let local_addr = listener
        .local_addr()
        .map_err(|error| format!("无法读取远程工作区监听地址：{error}"))?;
    let stop = Arc::new(AtomicBool::new(false));
    let thread_stop = stop.clone();
    let thread = thread::Builder::new()
        .name("nekolattice-remote-access".to_string())
        .spawn(move || {
            accept_remote_access_connections(
                listener,
                thread_stop,
                runtime,
                local_device_identity,
                trusted_devices,
            )
        })
        .map_err(|error| format!("无法启动远程工作区线程：{error}"))?;
    Ok(RemoteAccessListener {
        local_addr,
        stop,
        thread: Some(thread),
    })
}

fn accept_remote_access_connections(
    listener: TcpListener,
    stop: Arc<AtomicBool>,
    runtime: Arc<Mutex<RemoteAccessRuntime>>,
    local_device_identity: LocalDeviceIdentity,
    trusted_devices: Arc<Mutex<Vec<TrustedDeviceRecord>>>,
) {
    let active_connections = Arc::new(AtomicUsize::new(0));
    let mut last_trust_prune = Instant::now();
    let mut recent = None::<Instant>;
    while !stop.load(Ordering::Acquire) {
        if last_trust_prune.elapsed() >= Duration::from_secs(2) {
            if let Ok(trusted_devices) = trusted_devices.lock() {
                let peers = trusted_devices
                    .iter()
                    .map(workspace_peer)
                    .collect::<Vec<_>>();
                if let Ok(mut runtime) = runtime.lock() {
                    runtime.prune_untrusted_peers(&peers);
                }
            }
            last_trust_prune = Instant::now();
        }
        match listener.accept() {
            Ok((stream, _)) => {
                recent = Some(Instant::now());
                if active_connections.fetch_add(1, Ordering::AcqRel)
                    >= MAX_REMOTE_ACCESS_CONNECTIONS
                {
                    active_connections.fetch_sub(1, Ordering::AcqRel);
                    continue;
                }
                let runtime = runtime.clone();
                let local_device_identity = local_device_identity.clone();
                let trusted_devices = trusted_devices.clone();
                let failed_spawn_counter = active_connections.clone();
                let connection_counter = active_connections.clone();
                let stopped = stop.clone();
                let spawn_result = thread::Builder::new()
                    .name("nekolattice-remote-request".to_string())
                    .spawn(move || {
                        let _connection = ActiveConnection(connection_counter);
                        let _ = handle_remote_access_request(
                            stream,
                            &runtime,
                            &local_device_identity,
                            &trusted_devices,
                            &stopped,
                        );
                    });
                if spawn_result.is_err() {
                    failed_spawn_counter.fetch_sub(1, Ordering::AcqRel);
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                // A terminal key and its echo each use a request. Keep the
                // listener responsive during a burst, then return to idle.
                let active = recent.is_some_and(|last| last.elapsed() < Duration::from_secs(2));
                thread::sleep(Duration::from_millis(if active { 12 } else { 100 }));
            }
            Err(error) => {
                eprintln!("nekolattice: remote access listener failed: {error}");
                thread::sleep(Duration::from_millis(500));
            }
        }
    }
}

struct ActiveConnection(Arc<AtomicUsize>);

impl Drop for ActiveConnection {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

fn handle_remote_access_request(
    mut stream: TcpStream,
    runtime: &Arc<Mutex<RemoteAccessRuntime>>,
    local_device_identity: &LocalDeviceIdentity,
    trusted_devices: &Arc<Mutex<Vec<TrustedDeviceRecord>>>,
    stopped: &AtomicBool,
) -> Result<(), String> {
    // 非阻塞监听接受的连接在 macOS/BSD 上会继承非阻塞标志，这里改回阻塞 + 超时。
    stream
        .set_nonblocking(false)
        .map_err(|error| error.to_string())?;
    stream
        .set_nodelay(true)
        .map_err(|error| error.to_string())?;
    stream
        .set_read_timeout(Some(REMOTE_ACCESS_IO_TIMEOUT))
        .map_err(|error| error.to_string())?;
    stream
        .set_write_timeout(Some(REMOTE_ACCESS_IO_TIMEOUT))
        .map_err(|error| error.to_string())?;
    let local_identity = local_device_identity.public_identity();
    let mut authenticated = None;
    let sign_identity = local_device_identity.clone();
    let (mut session, peer_identity) = AuthenticatedSession::accept_responder(
        &mut stream,
        &local_identity,
        move |binding| sign_identity.sign_session_identity_binding(binding),
        |identity, binding| {
            let records = trusted_devices.lock().map_err(|error| error.to_string())?;
            verify_trusted_peer(&records, identity, binding)?;
            authenticated = records
                .iter()
                .find(|record| record.device_id == identity.device_id)
                .map(workspace_peer);
            Ok(())
        },
    )?;
    let request: WorkspaceCall =
        session.read_payload_once(&mut stream, MessageKind::AgentCommand)?;
    // Revalidate the signed key, device and pairing generation under the same lock
    // as dispatch. A handshake left in flight across unpair/stop cannot resume.
    let response = {
        let records = trusted_devices.lock().map_err(|error| error.to_string())?;
        let record = records
            .iter()
            .find(|record| record.device_id == peer_identity.device_id)
            .ok_or("远程设备已从可信设备列表移除")?;
        let peer = workspace_peer(record);
        if !authenticated.is_some_and(|p| p.matches(&peer)) {
            return Err("远程设备的身份密钥与当前可信记录不一致".into());
        }
        let mut runtime = runtime.lock().map_err(|error| error.to_string())?;
        if stopped.load(Ordering::Acquire) {
            return Err("目标电脑未开启远程工作区".into());
        }
        runtime.handle(&peer, request)
    };
    session.write_payload(&mut stream, MessageKind::AgentResult, &response)
}

fn verify_trusted_peer(
    records: &[TrustedDeviceRecord],
    identity: &DeviceIdentity,
    binding: &SignedSessionIdentityBinding,
) -> Result<(), String> {
    let record = records
        .iter()
        .find(|record| record.device_id == identity.device_id)
        .ok_or_else(|| "远程工作区只接受已配对的可信设备".to_string())?;
    if identity.public_key_fingerprint != record.public_key_fingerprint
        || binding.public_key != record.public_key
        || binding.public_key_fingerprint != record.public_key_fingerprint
    {
        return Err("远程设备的长期身份密钥与配对记录不一致".to_string());
    }
    binding
        .binding
        .verify_identity(identity)
        .map_err(|error| error.message)?;
    Ok(())
}
