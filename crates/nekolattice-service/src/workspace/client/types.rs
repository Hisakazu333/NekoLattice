//! Shared types, directory/identity traits, and structured errors for
//! `RemoteWorkspaceClient`.

use std::fmt;

use nekolattice_protocol::workspace::{
    DirectoryEntry, GrantedWorkspace, RemoteAccessResponse, RequestReceipt, TerminalOutputChunk,
};
use nekolattice_protocol::{DeviceIdentity, SessionIdentityBinding, SignedSessionIdentityBinding};

use super::super::copy::ExchangeError;
use super::super::{
    Peer, DENIED, REMOTE_ACCESS_DISABLED_MESSAGE, REVOKED, SHARED_ROOT_MISSING_MESSAGE,
    TERMINAL_DISABLED_MESSAGE, UPGRADE,
};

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

    pub(super) fn into_exchange_error(self) -> ExchangeError {
        match self.kind {
            WorkspaceClientErrorKind::Disconnected => ExchangeError::Disconnected(self.message),
            _ => ExchangeError::Rejected(self.message),
        }
    }

    pub(super) fn from_target_error(message: String) -> Self {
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
