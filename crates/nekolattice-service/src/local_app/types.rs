//! Types, snapshots, and structured errors for verifiable local application
//! identity and fine-grained remote workspace authorization.
//!
//! Threat model boundary: a host-issued bearer credential proves that the local
//! caller possesses an approved authorization, not OS-level isolation against
//! other malicious processes running under the same OS user account.

use std::fmt;

use serde::{Deserialize, Serialize};

pub const LOCAL_APP_AUTH_SCHEMA_VERSION: u16 = 1;
pub const DEFAULT_REGISTRATION_TTL_SECONDS: u64 = 300;
pub const MAX_REGISTRATION_TTL_SECONDS: u64 = 900;
pub const DEFAULT_GRANT_TTL_SECONDS: u64 = 3_600;
pub const MAX_GRANT_TTL_SECONDS: u64 = 604_800;
pub const MAX_ALLOWED_DIRECTORIES_PER_GRANT: usize = 32;

/// Explicitly allowlisted read-only operations for v1 local apps / MCP tools.
/// No shell, terminal, write, delete, compute, or installer operations exist here.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum LocalAppOperation {
    #[serde(rename = "devices.list")]
    DevicesList,
    #[serde(rename = "workspace.status")]
    WorkspaceStatus,
    #[serde(rename = "workspace.list")]
    WorkspaceList,
    #[serde(rename = "workspace.read_text")]
    WorkspaceReadText,
}

impl LocalAppOperation {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::DevicesList => "devices.list",
            Self::WorkspaceStatus => "workspace.status",
            Self::WorkspaceList => "workspace.list",
            Self::WorkspaceReadText => "workspace.read_text",
        }
    }

    pub fn requires_path(self) -> bool {
        matches!(self, Self::WorkspaceList | Self::WorkspaceReadText)
    }

    pub fn requires_grant_id(self) -> bool {
        matches!(self, Self::WorkspaceList | Self::WorkspaceReadText)
    }

    pub fn requires_workspace_grant(self) -> bool {
        matches!(
            self,
            Self::WorkspaceStatus | Self::WorkspaceList | Self::WorkspaceReadText
        )
    }
}

/// Persisted local app record. Stores only the SHA-256 hash of the bearer secret,
/// never the plaintext token.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RegisteredLocalApp {
    pub app_id: String,
    pub client_id: String,
    pub display_name: String,
    pub app_kind: String,
    pub credential_id: String,
    pub secret_hash: String,
    pub created_at_ms: u64,
    #[serde(default)]
    pub last_used_at_ms: Option<u64>,
    #[serde(default)]
    pub revoked_at_ms: Option<u64>,
}

/// Public summary safe to serialize to desktop UI or `app.whoami` responses.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LocalAppSummary {
    pub app_id: String,
    pub client_id: String,
    pub display_name: String,
    pub app_kind: String,
    pub credential_id: String,
    pub created_at_ms: u64,
    pub last_used_at_ms: Option<u64>,
    pub revoked_at_ms: Option<u64>,
}

impl From<&RegisteredLocalApp> for LocalAppSummary {
    fn from(app: &RegisteredLocalApp) -> Self {
        Self {
            app_id: app.app_id.clone(),
            client_id: app.client_id.clone(),
            display_name: app.display_name.clone(),
            app_kind: app.app_kind.clone(),
            credential_id: app.credential_id.clone(),
            created_at_ms: app.created_at_ms,
            last_used_at_ms: app.last_used_at_ms,
            revoked_at_ms: app.revoked_at_ms,
        }
    }
}

/// Returned exactly once when the user approves registration or rotates the
/// credential. The host never stores or returns `token` again afterward.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct IssuedLocalAppCredential {
    pub app: LocalAppSummary,
    pub token: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegisterLocalAppRequest {
    pub request_id: String,
    pub client_id: String,
    pub display_name: String,
    pub app_kind: String,
    pub reason: String,
    pub ttl_seconds: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PendingAppRegistration {
    pub decision_id: u64,
    pub request_id: String,
    pub client_id: String,
    pub display_name: String,
    pub app_kind: String,
    pub reason: String,
    pub confirmation_code: String,
    pub requested_at_ms: u64,
    pub expires_at_ms: u64,
}

/// Non-secret projection of a pending registration for desktop UI review.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AppRegistrationPrompt {
    pub decision_id: u64,
    pub request_id: String,
    pub client_id: String,
    pub display_name: String,
    pub app_kind: String,
    pub reason: String,
    pub requested_at_ms: u64,
    pub expires_at_ms: u64,
}

impl From<&PendingAppRegistration> for AppRegistrationPrompt {
    fn from(pending: &PendingAppRegistration) -> Self {
        Self {
            decision_id: pending.decision_id,
            request_id: pending.request_id.clone(),
            client_id: pending.client_id.clone(),
            display_name: pending.display_name.clone(),
            app_kind: pending.app_kind.clone(),
            reason: pending.reason.clone(),
            requested_at_ms: pending.requested_at_ms,
            expires_at_ms: pending.expires_at_ms,
        }
    }
}

/// Fine-grained local authorization binding one verified app to one trusted
/// target device (pinned by ID, fingerprint, and pairing generation), explicit
/// relative directories, explicit read-only operations, and a finite expiry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LocalAppWorkspaceGrant {
    pub grant_id: String,
    pub app_id: String,
    pub target_device_id: String,
    pub target_fingerprint: String,
    pub target_paired_at_ms: u64,
    /// Target-side `RemoteAccessRuntime` grant ID pinned at approval time.
    /// Required for any `workspace.*` operation so switching shared roots or
    /// re-granting on the target immediately invalidates old local app grants.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_workspace_grant_id: Option<String>,
    pub allowed_directories: Vec<String>,
    pub operations: Vec<LocalAppOperation>,
    pub granted_at_ms: u64,
    pub expires_at_ms: u64,
    #[serde(default)]
    pub last_used_at_ms: Option<u64>,
    #[serde(default)]
    pub revoked_at_ms: Option<u64>,
}

impl LocalAppWorkspaceGrant {
    pub fn is_active_at(&self, now_ms: u64) -> bool {
        self.revoked_at_ms.is_none() && self.granted_at_ms <= now_ms && now_ms < self.expires_at_ms
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GrantWorkspaceAccessRequest {
    pub app_id: String,
    pub target_device_id: String,
    pub target_fingerprint: String,
    pub target_paired_at_ms: u64,
    pub target_workspace_grant_id: Option<String>,
    pub allowed_directories: Vec<String>,
    pub operations: Vec<LocalAppOperation>,
    pub ttl_seconds: Option<u64>,
}

/// Live trusted device identity supplied by the host on every authorization check.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrustedPeerPin {
    pub device_id: String,
    pub fingerprint: String,
    pub paired_at_ms: u64,
}

#[derive(Debug, Clone, Copy)]
pub struct WorkspaceAccessCheck<'a> {
    pub token: &'a str,
    pub claimed_client_id: Option<&'a str>,
    pub operation: LocalAppOperation,
    pub target_device_id: &'a str,
    pub current_target_fingerprint: &'a str,
    pub current_target_paired_at_ms: u64,
    pub current_target_workspace_grant_id: Option<&'a str>,
    pub grant_id: Option<&'a str>,
    pub relative_path: Option<&'a str>,
    pub now_ms: u64,
}

/// Verified authorization context returned when a call passes all host checks.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthorizedWorkspaceAccess {
    pub app: LocalAppSummary,
    pub grant: LocalAppWorkspaceGrant,
    pub normalized_path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LocalAppAuthSnapshot {
    pub schema_version: u16,
    pub apps: Vec<RegisteredLocalApp>,
    pub grants: Vec<LocalAppWorkspaceGrant>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LocalAppAuthErrorKind {
    InvalidInput,
    PendingNotFound,
    ConfirmationCodeMismatch,
    MissingCredential,
    InvalidCredential,
    ClientIdMismatch,
    AppNotFound,
    AppRevoked,
    GrantNotFound,
    GrantNotOwned,
    GrantRevoked,
    GrantExpired,
    DeviceNotAllowed,
    DeviceIdentityChanged,
    WorkspaceGrantChanged,
    OperationNotAllowed,
    InvalidPath,
    PathOutOfScope,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalAppAuthError {
    pub kind: LocalAppAuthErrorKind,
    pub message: String,
}

impl LocalAppAuthError {
    pub fn new(kind: LocalAppAuthErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }

    pub fn kind(&self) -> LocalAppAuthErrorKind {
        self.kind
    }

    pub fn message(&self) -> &str {
        &self.message
    }

    pub fn into_message(self) -> String {
        self.message
    }
}

impl fmt::Display for LocalAppAuthError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for LocalAppAuthError {}
