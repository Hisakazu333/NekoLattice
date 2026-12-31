mod client;
mod host;
mod host_control;
#[cfg(test)]
#[path = "runtime/tests.rs"]
mod runtime_tests;

pub use client::workspace_client;
#[cfg(test)]
pub use client::DesktopWorkspaceDirectory;
pub use host_control::{RemoteAccessHost, RemoteAccessHostStatus};
#[cfg(test)]
pub use nekolattice_protocol::workspace::RemoteAccessRequest;
pub use nekolattice_protocol::workspace::{
    DirectoryEntryKind, RemoteAccessResponse, TerminalOutputChunk,
};
#[cfg(test)]
pub use nekolattice_service::workspace::AuthenticatedSession;
pub use nekolattice_service::workspace::REMOTE_ACCESS_PORT;
pub use nekolattice_storage::workspace::RemoteFileSystem;

pub(super) fn workspace_peer(
    record: &crate::trusted_devices::TrustedDeviceRecord,
) -> nekolattice_service::workspace::Peer {
    nekolattice_service::workspace::Peer {
        device_id: record.device_id.clone(),
        name: record
            .alias
            .clone()
            .filter(|name| !name.trim().is_empty())
            .unwrap_or_else(|| record.device_name.clone()),
        fingerprint: record.public_key_fingerprint.clone(),
        paired_at_ms: u64::try_from(record.paired_at_ms).unwrap_or(u64::MAX),
        public_key: record.public_key.clone(),
    }
}
