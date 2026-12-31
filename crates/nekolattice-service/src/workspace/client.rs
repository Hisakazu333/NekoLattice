//! Shared controller-side client for remote workspaces.
//!
//! Resolves target addresses, verifies trusted peer identity and pairing
//! generation, establishes authenticated encrypted sessions, and exposes typed
//! operations shared by the desktop UI and future Local Bridge / MCP callers.

use std::fmt;
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;

use nekolattice_protocol::workspace::{
    AccessLevel, DirectoryEntry, GrantedWorkspace, RemoteAccessRequest, RemoteAccessResponse,
    RequestReceipt, TerminalOutputChunk, WorkspaceCall, MAX_FILE_READ_BYTES,
};
use nekolattice_protocol::{
    DeviceIdentity, MessageKind, SessionIdentityBinding, SignedSessionIdentityBinding,
};
use nekolattice_storage::workspace::content_version;

use super::connection::Connection;
use super::copy::ExchangeError;
use super::session::AuthenticatedSession;
use super::{
    Peer, DENIED, REMOTE_ACCESS_DISABLED_MESSAGE, REVOKED, SHARED_ROOT_MISSING_MESSAGE,
    TERMINAL_DISABLED_MESSAGE, UPGRADE,
};

pub const REMOTE_ACCESS_PORT: u16 = 45822;
pub const REMOTE_ACCESS_CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
pub const REMOTE_ACCESS_READ_TIMEOUT: Duration = Duration::from_secs(20);
pub const MAX_REMOTE_TEXT_BYTES: usize = MAX_FILE_READ_BYTES as usize;

/// Local signing identity required to authenticate as a remote workspace initiator.
pub trait WorkspaceClientIdentity: Send + Sync {
    fn public_identity(&self) -> DeviceIdentity;
    fn sign_session_identity_binding(
        &self,
        binding: SessionIdentityBinding,
    ) -> Result<SignedSessionIdentityBinding, String>;
}

/// Discovered LAN peer entry used to pick a fresher host address when trusted.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiscoveredPeer {
    pub device_id: String,
    pub host: String,
    pub public_key: Option<String>,
    pub fingerprint: Option<String>,
}

/// Trusted device record with its workspace target host and TCP port.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrustedWorkspacePeer {
    pub peer: Peer,
    pub host: String,
    pub port: u16,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct WorkspacePeerSnapshot {
    pub nearby: Vec<DiscoveredPeer>,
    pub trusted: Vec<TrustedWorkspacePeer>,
}

/// Supplies the latest discovered and trusted peer records for every request.
pub trait WorkspacePeerDirectory: Send + Sync {
    fn snapshot(&self) -> Result<WorkspacePeerSnapshot, String>;
}

/// Structured result of probing a target device's workspace authorization state.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WorkspaceStatus {
    Granted(GrantedWorkspace),
    Locked {
        pending: Option<RequestReceipt>,
        retry_after_ms: u64,
    },
}

impl WorkspaceStatus {
    pub fn into_response(self) -> RemoteAccessResponse {
        match self {
            Self::Granted(workspace) => RemoteAccessResponse::Granted(workspace),
            Self::Locked {
                pending,
                retry_after_ms,
            } => RemoteAccessResponse::Locked {
                pending,
                retry_after_ms,
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteDirectory {
    pub path: String,
    pub entries: Vec<DirectoryEntry>,
    pub truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteTextFile {
    pub path: String,
    pub content: String,
    pub version: String,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteTerminalOutput {
    pub chunks: Vec<TerminalOutputChunk>,
    pub exited: bool,
    pub exit_code: Option<i32>,
    pub dropped_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TerminalClaim {
    Pending(RequestReceipt),
    Started {
        session_id: String,
        cwd: String,
        shell_label: String,
    },
}

impl TerminalClaim {
    pub fn into_response(self) -> RemoteAccessResponse {
        match self {
            Self::Pending(receipt) => RemoteAccessResponse::Pending(receipt),
            Self::Started {
                session_id,
                cwd,
                shell_label,
            } => RemoteAccessResponse::TerminalStarted {
                session_id,
                cwd,
                shell_label,
            },
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WorkspaceClientErrorKind {
    Offline,
    Disconnected,
    Untrusted,
    IdentityMismatch,
    PermissionDenied,
    Revoked,
    Unsupported,
    TooLarge,
    NotText,
    InvalidResponse,
    Rejected,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspaceClientError {
    pub kind: WorkspaceClientErrorKind,
    pub message: String,
}

impl WorkspaceClientError {
    pub fn new(kind: WorkspaceClientErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }

    pub fn kind(&self) -> WorkspaceClientErrorKind {
        self.kind
    }

    pub fn message(&self) -> &str {
        &self.message
    }

    pub fn into_message(self) -> String {
        self.message
    }

    fn from_exchange(error: ExchangeError) -> Self {
        match error {
            ExchangeError::Disconnected(message) => {
                Self::new(WorkspaceClientErrorKind::Disconnected, message)
            }
            ExchangeError::Rejected(message) => Self::classify_rejection(message),
        }
    }

    fn classify_rejection(message: String) -> Self {
        let kind = if message == REVOKED {
            WorkspaceClientErrorKind::Revoked
        } else if message == DENIED
            || message == REMOTE_ACCESS_DISABLED_MESSAGE
            || message == SHARED_ROOT_MISSING_MESSAGE
            || message == TERMINAL_DISABLED_MESSAGE
        {
            WorkspaceClientErrorKind::PermissionDenied
        } else if message == UPGRADE {
            WorkspaceClientErrorKind::Unsupported
        } else if message.starts_with("可信设备身份校验失败") {
            WorkspaceClientErrorKind::IdentityMismatch
        } else if message == "这台设备还没有可信配对，请先完成配对再发送文件。" {
            WorkspaceClientErrorKind::Untrusted
        } else if message == "设备不在线或尚未被自动扫描到，请确认对方收件开启后重试。"
            || message == "远程设备没有可连接的地址"
        {
            WorkspaceClientErrorKind::Offline
        } else {
            WorkspaceClientErrorKind::Rejected
        };
        Self::new(kind, message)
    }
}

impl fmt::Display for WorkspaceClientError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for WorkspaceClientError {}

#[derive(Debug, Clone)]
pub struct RemoteWorkspaceClient<I, D> {
    identity: I,
    directory: D,
    connect_timeout: Duration,
    io_timeout: Duration,
}

impl<I, D> RemoteWorkspaceClient<I, D>
where
    I: WorkspaceClientIdentity,
    D: WorkspacePeerDirectory,
{
    pub fn new(identity: I, directory: D) -> Self {
        Self::with_timeouts(
            identity,
            directory,
            REMOTE_ACCESS_CONNECT_TIMEOUT,
            REMOTE_ACCESS_READ_TIMEOUT,
        )
    }

    pub fn with_timeouts(
        identity: I,
        directory: D,
        connect_timeout: Duration,
        io_timeout: Duration,
    ) -> Self {
        Self {
            identity,
            directory,
            connect_timeout,
            io_timeout,
        }
    }

    /// Probes the target's workspace grant status. Legacy v1 hosts that reply
    /// with `WorkspaceOpened` are rejected as unsupported.
    pub fn get_workspace(&self, device_id: &str) -> Result<WorkspaceStatus, WorkspaceClientError> {
        // Probe only. All actual operations require the v2 envelope, which a
        // legacy target cannot misinterpret as an unrestricted v1 command.
        let response = self.call_device(
            device_id,
            None,
            None,
            WorkspaceCall::Legacy(RemoteAccessRequest::GetWorkspace),
        )?;
        match response {
            RemoteAccessResponse::Granted(workspace) if !workspace.grant_id.is_empty() => {
                Ok(WorkspaceStatus::Granted(workspace))
            }
            RemoteAccessResponse::Locked {
                pending,
                retry_after_ms,
            } => Ok(WorkspaceStatus::Locked {
                pending,
                retry_after_ms,
            }),
            RemoteAccessResponse::WorkspaceOpened { .. } => {
                Err(WorkspaceClientError::new(WorkspaceClientErrorKind::Unsupported, UPGRADE))
            }
            _ => Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::InvalidResponse,
                "远程设备返回了无效的工作区响应",
            )),
        }
    }

    pub fn request_access(
        &self,
        device_id: &str,
        expected_fingerprint: &str,
        level: AccessLevel,
        reason: String,
    ) -> Result<RequestReceipt, WorkspaceClientError> {
        let request = RemoteAccessRequest::RequestAccess { level, reason };
        match self.call_device(
            device_id,
            Some(expected_fingerprint),
            None,
            WorkspaceCall::WorkspaceV2 {
                grant_id: None,
                request,
            },
        )? {
            RemoteAccessResponse::Pending(receipt) => Ok(receipt),
            _ => Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::InvalidResponse,
                "远程设备返回了无效的工作区响应",
            )),
        }
    }

    pub fn cancel_request(
        &self,
        device_id: &str,
        request_id: String,
    ) -> Result<(), WorkspaceClientError> {
        let request = RemoteAccessRequest::CancelRequest { request_id };
        expect_ack(self.call_device(
            device_id,
            None,
            None,
            WorkspaceCall::WorkspaceV2 {
                grant_id: None,
                request,
            },
        )?)
    }

    pub fn list_directory(
        &self,
        device_id: &str,
        grant_id: &str,
        path: String,
    ) -> Result<RemoteDirectory, WorkspaceClientError> {
        match self.call_granted(device_id, grant_id, RemoteAccessRequest::ListDirectory { path })? {
            RemoteAccessResponse::Directory {
                path,
                entries,
                truncated,
            } => Ok(RemoteDirectory {
                path,
                entries,
                truncated,
            }),
            _ => Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::InvalidResponse,
                "远程设备返回了无效的目录响应",
            )),
        }
    }

    pub fn read_text(
        &self,
        device_id: &str,
        grant_id: &str,
        path: String,
    ) -> Result<RemoteTextFile, WorkspaceClientError> {
        match self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::ReadFile {
                path,
                offset: 0,
                max_bytes: MAX_REMOTE_TEXT_BYTES as u32,
            },
        )? {
            RemoteAccessResponse::FileChunk {
                path,
                offset,
                bytes,
                eof,
                total_bytes,
            } => {
                if offset != 0 {
                    return Err(WorkspaceClientError::new(
                        WorkspaceClientErrorKind::InvalidResponse,
                        "远程设备返回了无效的文件响应",
                    ));
                }
                if !eof
                    || bytes.len() > MAX_REMOTE_TEXT_BYTES
                    || total_bytes > MAX_REMOTE_TEXT_BYTES as u64
                {
                    return Err(WorkspaceClientError::new(
                        WorkspaceClientErrorKind::TooLarge,
                        "文件超过 256 KiB，暂不支持在编辑器中预览",
                    ));
                }
                if bytes.len() as u64 != total_bytes {
                    return Err(WorkspaceClientError::new(
                        WorkspaceClientErrorKind::InvalidResponse,
                        "远程设备返回了无效的文件响应",
                    ));
                }
                let content = String::from_utf8(bytes).map_err(|_| {
                    WorkspaceClientError::new(
                        WorkspaceClientErrorKind::NotText,
                        "该文件不是 UTF-8 文本，不能在编辑器中预览",
                    )
                })?;
                Ok(RemoteTextFile {
                    version: content_version(content.as_bytes()),
                    path,
                    content,
                    size: total_bytes,
                })
            }
            _ => Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::InvalidResponse,
                "远程设备返回了无效的文件响应",
            )),
        }
    }

    pub fn write_text(
        &self,
        device_id: &str,
        grant_id: &str,
        path: String,
        content: String,
        expected_sha256: Option<String>,
    ) -> Result<String, WorkspaceClientError> {
        if content.len() > MAX_REMOTE_TEXT_BYTES {
            return Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::TooLarge,
                "单个文本文件编辑上限为 256 KiB",
            ));
        }
        let version = content_version(content.as_bytes());
        expect_ack(self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::SaveFile {
                path,
                expected_sha256,
                bytes: content.into_bytes(),
            },
        )?)?;
        Ok(version)
    }

    pub fn create_directory(
        &self,
        device_id: &str,
        grant_id: &str,
        path: String,
    ) -> Result<(), WorkspaceClientError> {
        expect_ack(self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::CreateDirectory { path },
        )?)
    }

    pub fn rename(
        &self,
        device_id: &str,
        grant_id: &str,
        path: String,
        new_path: String,
    ) -> Result<(), WorkspaceClientError> {
        expect_ack(self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::Rename { path, new_path },
        )?)
    }

    pub fn delete(
        &self,
        device_id: &str,
        grant_id: &str,
        path: String,
        recursive: bool,
    ) -> Result<(), WorkspaceClientError> {
        expect_ack(self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::Delete { path, recursive },
        )?)
    }

    pub fn start_terminal(
        &self,
        device_id: &str,
        grant_id: &str,
    ) -> Result<RequestReceipt, WorkspaceClientError> {
        let request = RemoteAccessRequest::StartTerminal {
            session_id: String::new(),
            cwd: ".".into(),
        };
        match self.call_granted(device_id, grant_id, request)? {
            RemoteAccessResponse::Pending(receipt) => Ok(receipt),
            _ => Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::InvalidResponse,
                "远程设备返回了无效的终端响应",
            )),
        }
    }

    pub fn claim_terminal(
        &self,
        device_id: &str,
        grant_id: &str,
        request_id: String,
    ) -> Result<TerminalClaim, WorkspaceClientError> {
        match self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::ClaimTerminal { request_id },
        )? {
            RemoteAccessResponse::Pending(receipt) => Ok(TerminalClaim::Pending(receipt)),
            RemoteAccessResponse::TerminalStarted {
                session_id,
                cwd,
                shell_label,
            } => Ok(TerminalClaim::Started {
                session_id,
                cwd,
                shell_label,
            }),
            _ => Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::InvalidResponse,
                "远程设备返回了无效的终端响应",
            )),
        }
    }

    pub fn resize_terminal(
        &self,
        device_id: &str,
        grant_id: &str,
        session_id: String,
        cols: u16,
        rows: u16,
    ) -> Result<(), WorkspaceClientError> {
        expect_ack(self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::ResizeTerminal {
                session_id,
                cols,
                rows,
            },
        )?)
    }

    pub fn terminal_input(
        &self,
        device_id: &str,
        grant_id: &str,
        session_id: String,
        bytes: Vec<u8>,
    ) -> Result<(), WorkspaceClientError> {
        expect_ack(self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::TerminalInput { session_id, bytes },
        )?)
    }

    pub fn poll_terminal(
        &self,
        device_id: &str,
        grant_id: &str,
        session_id: String,
        max_chunks: u16,
    ) -> Result<RemoteTerminalOutput, WorkspaceClientError> {
        match self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::PollTerminal {
                session_id,
                max_chunks,
            },
        )? {
            RemoteAccessResponse::TerminalOutput {
                chunks,
                exited,
                exit_code,
                dropped_bytes,
                ..
            } => Ok(RemoteTerminalOutput {
                chunks,
                exited,
                exit_code,
                dropped_bytes,
            }),
            _ => Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::InvalidResponse,
                "远程设备返回了无效的终端输出",
            )),
        }
    }

    pub fn close_terminal(
        &self,
        device_id: &str,
        grant_id: &str,
        session_id: String,
    ) -> Result<(), WorkspaceClientError> {
        expect_ack(self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::CloseTerminal { session_id },
        )?)
    }

    /// Sends a single v2 workspace request pinned to a specific trusted peer
    /// identity and pairing generation, preserving `ExchangeError` transport
    /// classification for resumable copy retries.
    pub fn exchange_pinned(
        &self,
        peer: &Peer,
        grant_id: &str,
        request: RemoteAccessRequest,
    ) -> Result<RemoteAccessResponse, ExchangeError> {
        if grant_id.trim().is_empty() {
            return Err(ExchangeError::Rejected(REVOKED.into()));
        }
        self.exchange_device(
            &peer.device_id,
            Some(&peer.fingerprint),
            Some(peer),
            WorkspaceCall::WorkspaceV2 {
                grant_id: Some(grant_id.to_owned()),
                request,
            },
        )
    }

    /// Sends one authenticated workspace call to an explicit socket address
    /// while still enforcing the pinned peer identity check during handshake.
    pub fn exchange_at(
        &self,
        address: SocketAddr,
        peer: &Peer,
        call: WorkspaceCall,
    ) -> Result<RemoteAccessResponse, ExchangeError> {
        let stream = TcpStream::connect_timeout(&address, self.connect_timeout).map_err(|error| {
            ExchangeError::Disconnected(format!(
                "无法连接远程工作区（目标电脑可能未在设置中开启远程工作区）：{error}"
            ))
        })?;
        stream
            .set_nodelay(true)
            .map_err(|error| ExchangeError::Disconnected(error.to_string()))?;
        stream
            .set_read_timeout(Some(self.io_timeout))
            .map_err(|error| ExchangeError::Disconnected(error.to_string()))?;
        stream
            .set_write_timeout(Some(self.io_timeout))
            .map_err(|error| ExchangeError::Disconnected(error.to_string()))?;
        let mut stream = Connection::new(stream);
        let local_identity = self.identity.public_identity();
        let expected_peer = peer.clone();
        let mut session = AuthenticatedSession::connect_initiator(
            &mut stream,
            &local_identity,
            |binding| self.identity.sign_session_identity_binding(binding),
            |identity, binding| verify_peer_binding(&expected_peer, identity, binding),
        )
        .map_err(|e| stream.classify(e))?;
        session
            .write_payload(&mut stream, MessageKind::AgentCommand, &call)
            .map_err(|e| stream.classify(e))?;
        let response: RemoteAccessResponse = session
            .read_payload_once(&mut stream, MessageKind::AgentResult)
            .map_err(|e| stream.classify(e))?;
        match response {
            RemoteAccessResponse::Error { message } => Err(ExchangeError::Rejected(message)),
            response => Ok(response),
        }
    }

    fn call_granted(
        &self,
        device_id: &str,
        grant_id: &str,
        request: RemoteAccessRequest,
    ) -> Result<RemoteAccessResponse, WorkspaceClientError> {
        if grant_id.trim().is_empty() {
            return Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::Revoked,
                REVOKED,
            ));
        }
        self.call_device(
            device_id,
            None,
            None,
            WorkspaceCall::WorkspaceV2 {
                grant_id: Some(grant_id.to_owned()),
                request,
            },
        )
    }

    fn call_device(
        &self,
        device_id: &str,
        expected_fingerprint: Option<&str>,
        pinned: Option<&Peer>,
        call: WorkspaceCall,
    ) -> Result<RemoteAccessResponse, WorkspaceClientError> {
        self.exchange_device(device_id, expected_fingerprint, pinned, call)
            .map_err(WorkspaceClientError::from_exchange)
    }

    fn exchange_device(
        &self,
        device_id: &str,
        expected_fingerprint: Option<&str>,
        pinned: Option<&Peer>,
        call: WorkspaceCall,
    ) -> Result<RemoteAccessResponse, ExchangeError> {
        let target = self.resolve_target(device_id, expected_fingerprint, pinned)?;
        let address = resolve_socket_addr(&target.host, target.port)?;
        self.exchange_at(address, &target.peer, call)
    }

    fn resolve_target(
        &self,
        device_id: &str,
        expected_fingerprint: Option<&str>,
        pinned: Option<&Peer>,
    ) -> Result<TrustedWorkspacePeer, ExchangeError> {
        let snapshot = self.directory.snapshot().map_err(ExchangeError::Rejected)?;
        let resolved = resolve_peer_from_snapshot(&snapshot, device_id)?;
        if let Some(pin) = pinned {
            if !pin.matches(&resolved.peer) || resolved.peer.public_key != pin.public_key {
                return Err(ExchangeError::Rejected(REVOKED.into()));
            }
        }
        if let Some(expected) = expected_fingerprint {
            if expected.is_empty() || resolved.peer.fingerprint != expected {
                return Err(ExchangeError::Rejected(
                    "可信设备身份校验失败：签名指纹不匹配".into(),
                ));
            }
        }
        Ok(resolved)
    }
}

fn resolve_peer_from_snapshot(
    snapshot: &WorkspacePeerSnapshot,
    device_id: &str,
) -> Result<TrustedWorkspacePeer, ExchangeError> {
    if let Some(nearby) = snapshot
        .nearby
        .iter()
        .find(|item| item.device_id == device_id)
    {
        let trusted = snapshot
            .trusted
            .iter()
            .find(|record| nearby_matches_trusted(nearby, record))
            .ok_or_else(|| {
                ExchangeError::Rejected(
                    "这台设备还没有可信配对，请先完成配对再发送文件。".into(),
                )
            })?;
        return Ok(TrustedWorkspacePeer {
            peer: trusted.peer.clone(),
            host: nearby.host.clone(),
            port: trusted.port,
        });
    }
    if let Some(trusted) = snapshot
        .trusted
        .iter()
        .find(|record| record.peer.device_id == device_id)
    {
        return Ok(trusted.clone());
    }
    Err(ExchangeError::Rejected(
        "设备不在线或尚未被自动扫描到，请确认对方收件开启后重试。".into(),
    ))
}

fn nearby_matches_trusted(nearby: &DiscoveredPeer, trusted: &TrustedWorkspacePeer) -> bool {
    nearby
        .public_key
        .as_deref()
        .zip(nearby.fingerprint.as_deref())
        .is_some_and(|(public_key, fingerprint)| {
            trusted.peer.device_id == nearby.device_id
                && trusted.peer.public_key == public_key
                && trusted.peer.fingerprint == fingerprint
        })
}

fn resolve_socket_addr(host: &str, port: u16) -> Result<SocketAddr, ExchangeError> {
    let host = host.trim();
    if host.is_empty() || port == 0 {
        return Err(ExchangeError::Rejected("远程设备没有可连接的地址".into()));
    }
    (host, port)
        .to_socket_addrs()
        .map_err(|error| ExchangeError::Disconnected(format!("无法解析远程设备地址：{error}")))?
        .next()
        .ok_or_else(|| ExchangeError::Rejected("远程设备没有可连接的地址".into()))
}

fn verify_peer_binding(
    expected: &Peer,
    identity: &DeviceIdentity,
    signed_binding: &SignedSessionIdentityBinding,
) -> Result<(), String> {
    signed_binding
        .binding
        .verify_identity(identity)
        .map_err(|error| format!("可信设备身份校验失败：binding 不匹配: {}", error.message))?;
    if identity.device_id != expected.device_id {
        return Err("可信设备身份校验失败：device_id 不匹配".to_string());
    }
    if expected.fingerprint.is_empty() {
        return Err("可信设备身份校验失败：缺少可信指纹".to_string());
    }
    if identity.public_key_fingerprint != expected.fingerprint {
        return Err("可信设备身份校验失败：session 指纹不匹配".to_string());
    }
    if signed_binding.public_key_fingerprint != expected.fingerprint {
        return Err("可信设备身份校验失败：签名指纹不匹配".to_string());
    }
    if signed_binding.public_key != expected.public_key {
        return Err("可信设备身份校验失败：长期公钥不匹配".to_string());
    }
    Ok(())
}

fn expect_ack(response: RemoteAccessResponse) -> Result<(), WorkspaceClientError> {
    match response {
        RemoteAccessResponse::Ack => Ok(()),
        _ => Err(WorkspaceClientError::new(
            WorkspaceClientErrorKind::InvalidResponse,
            "远程设备返回了无效的操作确认",
        )),
    }
}

#[cfg(test)]
#[path = "client/tests.rs"]
mod tests;
