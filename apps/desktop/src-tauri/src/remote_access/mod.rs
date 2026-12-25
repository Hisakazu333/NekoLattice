mod connection;
pub(crate) use connection::Connection;
mod host;
mod host_control;
#[cfg(test)]
#[path = "runtime/tests.rs"]
mod runtime_tests;
mod session;

pub use host_control::{RemoteAccessHost, RemoteAccessHostStatus};
pub use nekolattice_protocol::workspace::{
    DirectoryEntryKind, RemoteAccessRequest, RemoteAccessResponse, TerminalOutputChunk,
};
pub use nekolattice_storage::workspace::RemoteFileSystem;
pub(crate) use session::AuthenticatedSession;

pub const REMOTE_ACCESS_PORT: u16 = 45822;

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
