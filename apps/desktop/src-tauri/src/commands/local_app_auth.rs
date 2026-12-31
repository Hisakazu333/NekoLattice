//! Host Tauri commands for verifiable local application identity and
//! fine-grained remote workspace authorizations.

#[cfg(test)]
use std::path::Path;

use nekolattice_core::now_ms;
use nekolattice_service::local_app::{
    AppRegistrationPrompt, GrantWorkspaceAccessRequest, IssuedLocalAppCredential,
    LocalAppAuthError, LocalAppAuthErrorKind, LocalAppAuthStore, LocalAppOperation,
    LocalAppSummary, LocalAppWorkspaceGrant,
};
use serde::Serialize;
use tauri::State;

use crate::app_state::{AppState, LocalBridgeRuntimeState};
use crate::local_app_auth_store::save_local_app_auth_store;
#[cfg(test)]
use crate::local_app_auth_store::save_local_app_auth_store_at;
use crate::trusted_devices::TrustedDeviceRecord;

const STALE_PENDING_MESSAGE: &str = "授权请求已变更或过期，请重新核对";
const CODE_MISMATCH_MESSAGE: &str = "授权码不匹配";

pub(super) fn now_u64() -> u64 {
    u64::try_from(now_ms()).unwrap_or(u64::MAX)
}

#[derive(Debug, Clone, Serialize)]
pub struct LocalAppAuthOverviewDto {
    pub pending_registration: Option<AppRegistrationPrompt>,
    pub apps: Vec<LocalAppSummary>,
    pub grants: Vec<LocalAppWorkspaceGrant>,
}

#[tauri::command(async)]
pub fn list_local_apps(state: State<'_, AppState>) -> Result<LocalAppAuthOverviewDto, String> {
    let now = now_u64();
    let store = state
        .local_bridge_runtime
        .local_app_auth
        .lock()
        .map_err(|error| error.to_string())?;
    Ok(LocalAppAuthOverviewDto {
        pending_registration: store.pending_registration_prompt(now),
        apps: store.list_apps(),
        grants: store.list_grants(now),
    })
}

#[tauri::command(async)]
pub fn confirm_local_app_registration(
    state: State<'_, AppState>,
    decision_id: u64,
    confirmation_code: String,
) -> Result<IssuedLocalAppCredential, String> {
    confirm_local_app_registration_at(
        &state.local_bridge_runtime,
        decision_id,
        &confirmation_code,
        now_u64(),
        save_local_app_auth_store,
    )
}

#[tauri::command(async)]
pub fn decline_local_app_registration(
    state: State<'_, AppState>,
    decision_id: u64,
) -> Result<(), String> {
    let mut store = state
        .local_bridge_runtime
        .local_app_auth
        .lock()
        .map_err(|error| error.to_string())?;
    store
        .decline_registration(decision_id)
        .map_err(|_| STALE_PENDING_MESSAGE.to_string())
}

#[tauri::command(async)]
pub fn rotate_local_app_credential(
    state: State<'_, AppState>,
    app_id: String,
) -> Result<IssuedLocalAppCredential, String> {
    rotate_local_app_credential_at(
        &state.local_bridge_runtime,
        &app_id,
        now_u64(),
        save_local_app_auth_store,
    )
}

#[tauri::command(async)]
pub fn revoke_local_app(state: State<'_, AppState>, app_id: String) -> Result<bool, String> {
    revoke_local_app_at(
        &state.local_bridge_runtime,
        &app_id,
        now_u64(),
        save_local_app_auth_store,
    )
}

#[tauri::command(async)]
pub fn grant_local_app_workspace_access(
    state: State<'_, AppState>,
    app_id: String,
    target_device_id: String,
    target_workspace_grant_id: Option<String>,
    allowed_directories: Vec<String>,
    operations: Vec<LocalAppOperation>,
    ttl_seconds: Option<u64>,
) -> Result<LocalAppWorkspaceGrant, String> {
    let trusted = state
        .trusted_devices
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    grant_local_app_workspace_access_at(
        &state.local_bridge_runtime,
        &trusted,
        app_id,
        target_device_id,
        target_workspace_grant_id,
        allowed_directories,
        operations,
        ttl_seconds,
        now_u64(),
        save_local_app_auth_store,
    )
}

#[tauri::command(async)]
pub fn revoke_local_app_workspace_grant(
    state: State<'_, AppState>,
    grant_id: String,
) -> Result<bool, String> {
    revoke_local_app_workspace_grant_at(
        &state.local_bridge_runtime,
        &grant_id,
        now_u64(),
        save_local_app_auth_store,
    )
}

pub(crate) fn confirm_local_app_registration_at(
    runtime: &LocalBridgeRuntimeState,
    decision_id: u64,
    confirmation_code: &str,
    now_ms: u64,
    persist: impl FnOnce(&LocalAppAuthStore) -> Result<(), String>,
) -> Result<IssuedLocalAppCredential, String> {
    let mut store = runtime
        .local_app_auth
        .lock()
        .map_err(|error| error.to_string())?;
    let mut next = store.clone();
    let issued = next
        .confirm_registration(decision_id, confirmation_code, now_ms)
        .map_err(map_confirm_error)?;
    persist(&next)?;
    *store = next;
    Ok(issued)
}

pub(crate) fn rotate_local_app_credential_at(
    runtime: &LocalBridgeRuntimeState,
    app_id: &str,
    now_ms: u64,
    persist: impl FnOnce(&LocalAppAuthStore) -> Result<(), String>,
) -> Result<IssuedLocalAppCredential, String> {
    let mut store = runtime
        .local_app_auth
        .lock()
        .map_err(|error| error.to_string())?;
    let mut next = store.clone();
    let issued = next
        .rotate_credential(app_id, now_ms)
        .map_err(LocalAppAuthError::into_message)?;
    persist(&next)?;
    *store = next;
    Ok(issued)
}

pub(crate) fn revoke_local_app_at(
    runtime: &LocalBridgeRuntimeState,
    app_id: &str,
    now_ms: u64,
    persist: impl FnOnce(&LocalAppAuthStore) -> Result<(), String>,
) -> Result<bool, String> {
    let mut store = runtime
        .local_app_auth
        .lock()
        .map_err(|error| error.to_string())?;
    let mut next = store.clone();
    let revoked = next
        .revoke_app(app_id, now_ms)
        .map_err(LocalAppAuthError::into_message)?;
    if revoked {
        persist(&next)?;
        *store = next;
    }
    Ok(revoked)
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn grant_local_app_workspace_access_at(
    runtime: &LocalBridgeRuntimeState,
    trusted_devices: &[TrustedDeviceRecord],
    app_id: String,
    target_device_id: String,
    target_workspace_grant_id: Option<String>,
    allowed_directories: Vec<String>,
    operations: Vec<LocalAppOperation>,
    ttl_seconds: Option<u64>,
    now_ms: u64,
    persist: impl FnOnce(&LocalAppAuthStore) -> Result<(), String>,
) -> Result<LocalAppWorkspaceGrant, String> {
    let target = trusted_devices
        .iter()
        .find(|device| device.device_id == target_device_id)
        .ok_or_else(|| "target device is not in the trusted devices list".to_string())?;
    let mut store = runtime
        .local_app_auth
        .lock()
        .map_err(|error| error.to_string())?;
    let mut next = store.clone();
    let grant = next
        .grant_workspace_access(
            GrantWorkspaceAccessRequest {
                app_id,
                target_device_id: target.device_id.clone(),
                target_fingerprint: target.public_key_fingerprint.clone(),
                target_paired_at_ms: u64::try_from(target.paired_at_ms).unwrap_or(u64::MAX),
                target_workspace_grant_id,
                allowed_directories,
                operations,
                ttl_seconds,
            },
            now_ms,
        )
        .map_err(LocalAppAuthError::into_message)?;
    persist(&next)?;
    *store = next;
    Ok(grant)
}

pub(crate) fn revoke_local_app_workspace_grant_at(
    runtime: &LocalBridgeRuntimeState,
    grant_id: &str,
    now_ms: u64,
    persist: impl FnOnce(&LocalAppAuthStore) -> Result<(), String>,
) -> Result<bool, String> {
    let mut store = runtime.local_bridge_auth_lock()?;
    let mut next = store.clone();
    let revoked = next.revoke_grant(grant_id, now_ms);
    if revoked {
        persist(&next)?;
        *store = next;
    }
    Ok(revoked)
}

trait LocalAppAuthLock {
    fn local_bridge_auth_lock(
        &self,
    ) -> Result<std::sync::MutexGuard<'_, LocalAppAuthStore>, String>;
}

impl LocalAppAuthLock for LocalBridgeRuntimeState {
    fn local_bridge_auth_lock(
        &self,
    ) -> Result<std::sync::MutexGuard<'_, LocalAppAuthStore>, String> {
        self.local_app_auth
            .lock()
            .map_err(|error| error.to_string())
    }
}

#[cfg(test)]
pub(crate) fn save_local_app_store_to(
    path: &Path,
) -> impl FnOnce(&LocalAppAuthStore) -> Result<(), String> + '_ {
    move |store| save_local_app_auth_store_at(path, store)
}

fn map_confirm_error(error: LocalAppAuthError) -> String {
    match error.kind() {
        LocalAppAuthErrorKind::PendingNotFound => STALE_PENDING_MESSAGE.to_string(),
        LocalAppAuthErrorKind::ConfirmationCodeMismatch => CODE_MISMATCH_MESSAGE.to_string(),
        _ => error.into_message(),
    }
}
