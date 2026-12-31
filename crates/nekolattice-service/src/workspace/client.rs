//! Shared controller-side client for remote workspaces.
//!
//! Resolves target addresses, verifies trusted peer identity and pairing
//! generation, establishes authenticated encrypted sessions, and exposes typed
//! operations shared by the desktop UI and future Local Bridge / MCP callers.

mod terminal;
mod transport;
mod types;

pub use types::{
    DiscoveredPeer, RemoteDirectory, RemoteTerminalOutput, RemoteTextFile, TerminalClaim,
    TrustedWorkspacePeer, WorkspaceClientError, WorkspaceClientErrorKind, WorkspaceClientIdentity,
    WorkspacePeerDirectory, WorkspacePeerSnapshot, WorkspaceStatus,
};

use std::net::SocketAddr;
use std::time::Duration;

use nekolattice_protocol::workspace::{
    AccessLevel, RemoteAccessRequest, RemoteAccessResponse, RequestReceipt, WorkspaceCall,
    MAX_FILE_READ_BYTES,
};
use nekolattice_storage::workspace::content_version;

use super::copy::ExchangeError;
use super::{Peer, REVOKED, UPGRADE};

pub const REMOTE_ACCESS_PORT: u16 = 45822;
pub const REMOTE_ACCESS_CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
pub const REMOTE_ACCESS_READ_TIMEOUT: Duration = Duration::from_secs(20);
pub const MAX_REMOTE_TEXT_BYTES: usize = MAX_FILE_READ_BYTES as usize;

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
            RemoteAccessResponse::WorkspaceOpened { .. } => Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::Unsupported,
                UPGRADE,
            )),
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
        match self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::ListDirectory { path },
        )? {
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
        self.call_device(
            &peer.device_id,
            Some(&peer.fingerprint),
            Some(peer),
            WorkspaceCall::WorkspaceV2 {
                grant_id: Some(grant_id.to_owned()),
                request,
            },
        )
        .map_err(WorkspaceClientError::into_exchange_error)
    }

    /// Sends one authenticated workspace call to an explicit socket address
    /// while still enforcing the pinned peer identity check during handshake.
    pub fn exchange_at(
        &self,
        address: SocketAddr,
        peer: &Peer,
        call: WorkspaceCall,
    ) -> Result<RemoteAccessResponse, ExchangeError> {
        transport::exchange_over_tcp(
            &self.identity,
            address,
            peer,
            call,
            self.connect_timeout,
            self.io_timeout,
        )
        .map_err(WorkspaceClientError::into_exchange_error)
    }

    pub(super) fn call_granted(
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
        let target =
            transport::resolve_target(&self.directory, device_id, expected_fingerprint, pinned)?;
        let address = transport::resolve_socket_addr(&target.host, target.port)?;
        transport::exchange_over_tcp(
            &self.identity,
            address,
            &target.peer,
            call,
            self.connect_timeout,
            self.io_timeout,
        )
    }
}

pub(super) fn expect_ack(response: RemoteAccessResponse) -> Result<(), WorkspaceClientError> {
    match response {
        RemoteAccessResponse::Ack => Ok(()),
        _ => Err(WorkspaceClientError::new(
            WorkspaceClientErrorKind::InvalidResponse,
            "远程设备返回了无效的操作确认",
        )),
    }
}

#[cfg(test)]
#[path = "client/tests/mod.rs"]
mod tests;
