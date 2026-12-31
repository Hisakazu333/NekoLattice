//! Desktop adapter bridging `AppState` identity and device lists into the
//! shared `RemoteWorkspaceClient`.

use std::sync::{Arc, Mutex};

use nekolattice_core::Device;
use nekolattice_protocol::{DeviceIdentity, SessionIdentityBinding, SignedSessionIdentityBinding};
use nekolattice_service::workspace::{
    DiscoveredPeer, RemoteWorkspaceClient, TrustedWorkspacePeer, WorkspaceClientIdentity,
    WorkspacePeerDirectory, WorkspacePeerSnapshot, REMOTE_ACCESS_PORT,
};

use super::workspace_peer;
use crate::app_state::AppState;
use crate::device_identity::LocalDeviceIdentity;
use crate::trusted_devices::TrustedDeviceRecord;

pub type DesktopWorkspaceClient =
    RemoteWorkspaceClient<LocalDeviceIdentity, DesktopWorkspaceDirectory>;

impl WorkspaceClientIdentity for LocalDeviceIdentity {
    fn public_identity(&self) -> DeviceIdentity {
        LocalDeviceIdentity::public_identity(self)
    }

    fn sign_session_identity_binding(
        &self,
        binding: SessionIdentityBinding,
    ) -> Result<SignedSessionIdentityBinding, String> {
        LocalDeviceIdentity::sign_session_identity_binding(self, binding)
    }
}

#[derive(Debug, Clone)]
pub struct DesktopWorkspaceDirectory {
    nearby_devices: Arc<Mutex<Vec<Device>>>,
    trusted_devices: Arc<Mutex<Vec<TrustedDeviceRecord>>>,
    port: u16,
}

impl DesktopWorkspaceDirectory {
    pub fn from_state(state: &AppState) -> Self {
        Self::with_port(
            state.nearby_devices.clone(),
            state.trusted_devices.clone(),
            REMOTE_ACCESS_PORT,
        )
    }

    pub fn with_port(
        nearby_devices: Arc<Mutex<Vec<Device>>>,
        trusted_devices: Arc<Mutex<Vec<TrustedDeviceRecord>>>,
        port: u16,
    ) -> Self {
        Self {
            nearby_devices,
            trusted_devices,
            port,
        }
    }
}

impl WorkspacePeerDirectory for DesktopWorkspaceDirectory {
    fn snapshot(&self) -> Result<WorkspacePeerSnapshot, String> {
        let nearby = self
            .nearby_devices
            .lock()
            .map_err(|error| error.to_string())?
            .iter()
            .map(|device| DiscoveredPeer {
                device_id: device.id.as_str().to_string(),
                host: device.host.clone(),
                public_key: device.public_key.clone(),
                fingerprint: device.public_key_fingerprint.clone(),
            })
            .collect();
        let trusted = self
            .trusted_devices
            .lock()
            .map_err(|error| error.to_string())?
            .iter()
            .map(|record| TrustedWorkspacePeer {
                peer: workspace_peer(record),
                host: record.host.clone(),
                port: self.port,
            })
            .collect();
        Ok(WorkspacePeerSnapshot { nearby, trusted })
    }
}

pub fn workspace_client(state: &AppState) -> DesktopWorkspaceClient {
    RemoteWorkspaceClient::new(
        state.device_identity.clone(),
        DesktopWorkspaceDirectory::from_state(state),
    )
}
