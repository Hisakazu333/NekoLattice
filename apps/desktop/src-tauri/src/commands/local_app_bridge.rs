//! Loopback `/bridge/apps` HTTP handler for verifiable local application
//! registration, identity inspection, authorized device listing, and per-call
//! workspace authorization checks.

use std::sync::{Arc, Mutex};

use nekolattice_service::local_app::{
    LocalAppAuthError, LocalAppOperation, LocalAppSummary, LocalAppWorkspaceGrant,
    RegisterLocalAppRequest, TrustedPeerPin, WorkspaceAccessCheck,
};
use serde::{Deserialize, Serialize};

use super::local_app_auth::now_u64;
use crate::app_state::LocalBridgeRuntimeState;
use crate::trusted_devices::TrustedDeviceRecord;

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", content = "payload")]
enum LocalAppBridgeRequest {
    #[serde(rename = "app.register")]
    Register {
        request_id: String,
        client_id: String,
        display_name: String,
        app_kind: String,
        reason: String,
        #[serde(default)]
        ttl_seconds: Option<u64>,
    },
    #[serde(rename = "app.whoami")]
    WhoAmI {
        request_id: String,
        #[serde(default)]
        client_id: Option<String>,
    },
    #[serde(rename = "app.devices_list")]
    DevicesList {
        request_id: String,
        #[serde(default)]
        client_id: Option<String>,
    },
    #[serde(rename = "app.authorize_check")]
    AuthorizeCheck {
        request_id: String,
        #[serde(default)]
        client_id: Option<String>,
        operation: LocalAppOperation,
        target_device_id: String,
        #[serde(default)]
        current_target_workspace_grant_id: Option<String>,
        #[serde(default)]
        grant_id: Option<String>,
        #[serde(default)]
        path: Option<String>,
    },
}

#[derive(Debug, Clone, Serialize)]
pub struct AuthorizedDeviceSummaryDto {
    pub device_id: String,
    pub device_name: String,
    pub platform: String,
    pub fingerprint: String,
    pub last_seen_at_ms: u128,
}

#[derive(Debug, Clone, Serialize)]
pub struct LocalAppBridgeResponseDto {
    pub request_id: String,
    pub status: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confirmation_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app: Option<LocalAppSummary>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grant: Option<LocalAppWorkspaceGrant>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub normalized_path: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub grants: Vec<LocalAppWorkspaceGrant>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub devices: Vec<AuthorizedDeviceSummaryDto>,
}

pub(crate) fn handle_local_app_bridge_request_for_runtime(
    trusted_devices: &Arc<Mutex<Vec<TrustedDeviceRecord>>>,
    runtime: &LocalBridgeRuntimeState,
    bearer_token: Option<&str>,
    request_json: &str,
) -> Result<LocalAppBridgeResponseDto, String> {
    let trusted = trusted_devices
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    handle_local_app_bridge_request_at(&trusted, runtime, bearer_token, request_json, now_u64())
}

pub(crate) fn handle_local_app_bridge_request_at(
    trusted_devices: &[TrustedDeviceRecord],
    runtime: &LocalBridgeRuntimeState,
    bearer_token: Option<&str>,
    request_json: &str,
    now_ms: u64,
) -> Result<LocalAppBridgeResponseDto, String> {
    let request: LocalAppBridgeRequest = serde_json::from_str(request_json)
        .map_err(|error| format!("invalid local app bridge request JSON: {error}"))?;
    let mut store = runtime
        .local_app_auth
        .lock()
        .map_err(|error| error.to_string())?;

    match request {
        LocalAppBridgeRequest::Register {
            request_id,
            client_id,
            display_name,
            app_kind,
            reason,
            ttl_seconds,
        } => {
            let pending = store
                .request_registration(
                    RegisterLocalAppRequest {
                        request_id: request_id.clone(),
                        client_id,
                        display_name,
                        app_kind,
                        reason,
                        ttl_seconds,
                    },
                    now_ms,
                )
                .map_err(LocalAppAuthError::into_message)?;
            Ok(LocalAppBridgeResponseDto {
                request_id,
                status: "pending_auth".to_string(),
                message: "local app registration requires user confirmation".to_string(),
                error_kind: None,
                confirmation_code: Some(pending.confirmation_code),
                expires_at_ms: Some(pending.expires_at_ms),
                app: None,
                grant: None,
                normalized_path: None,
                grants: Vec::new(),
                devices: Vec::new(),
            })
        }
        LocalAppBridgeRequest::WhoAmI {
            request_id,
            client_id,
        } => {
            let Some(token) = bearer_token else {
                return Ok(denied_response(
                    request_id,
                    "missing_credential",
                    "missing Authorization Bearer credential",
                ));
            };
            match store.verify_credential(token, client_id.as_deref(), now_ms) {
                Ok(app) => {
                    let grants = store.active_grants_for_app(&app.app_id, now_ms);
                    Ok(LocalAppBridgeResponseDto {
                        request_id,
                        status: "ok".to_string(),
                        message: "verified local app identity".to_string(),
                        error_kind: None,
                        confirmation_code: None,
                        expires_at_ms: None,
                        app: Some(app),
                        grant: None,
                        normalized_path: None,
                        grants,
                        devices: Vec::new(),
                    })
                }
                Err(error) => Ok(denied_from_error(request_id, error)),
            }
        }
        LocalAppBridgeRequest::DevicesList {
            request_id,
            client_id,
        } => {
            let Some(token) = bearer_token else {
                return Ok(denied_response(
                    request_id,
                    "missing_credential",
                    "missing Authorization Bearer credential",
                ));
            };
            let pins = trusted_devices
                .iter()
                .map(|record| TrustedPeerPin {
                    device_id: record.device_id.clone(),
                    fingerprint: record.public_key_fingerprint.clone(),
                    paired_at_ms: u64::try_from(record.paired_at_ms).unwrap_or(u64::MAX),
                })
                .collect::<Vec<_>>();
            match store.authorized_devices(token, client_id.as_deref(), &pins, now_ms) {
                Ok((app, visible)) => {
                    let devices = trusted_devices
                        .iter()
                        .filter(|record| {
                            visible
                                .iter()
                                .any(|peer| peer.device_id == record.device_id)
                        })
                        .map(|record| AuthorizedDeviceSummaryDto {
                            device_id: record.device_id.clone(),
                            device_name: record
                                .alias
                                .clone()
                                .filter(|value| !value.trim().is_empty())
                                .unwrap_or_else(|| record.device_name.clone()),
                            platform: record.platform.clone(),
                            fingerprint: record.public_key_fingerprint.clone(),
                            last_seen_at_ms: record.last_seen_at_ms,
                        })
                        .collect();
                    Ok(LocalAppBridgeResponseDto {
                        request_id,
                        status: "ok".to_string(),
                        message: "authorized trusted devices".to_string(),
                        error_kind: None,
                        confirmation_code: None,
                        expires_at_ms: None,
                        app: Some(app),
                        grant: None,
                        normalized_path: None,
                        grants: Vec::new(),
                        devices,
                    })
                }
                Err(error) => Ok(denied_from_error(request_id, error)),
            }
        }
        LocalAppBridgeRequest::AuthorizeCheck {
            request_id,
            client_id,
            operation,
            target_device_id,
            current_target_workspace_grant_id,
            grant_id,
            path,
        } => {
            let Some(token) = bearer_token else {
                return Ok(denied_response(
                    request_id,
                    "missing_credential",
                    "missing Authorization Bearer credential",
                ));
            };
            // Verify caller credential first so unauthenticated callers cannot probe device trust.
            if let Err(error) = store.verify_credential(token, client_id.as_deref(), now_ms) {
                return Ok(denied_from_error(request_id, error));
            }
            let Some(target) = trusted_devices
                .iter()
                .find(|record| record.device_id == target_device_id)
            else {
                return Ok(denied_response(
                    request_id,
                    "device_not_trusted",
                    "target device is not trusted on this host",
                ));
            };
            let check = WorkspaceAccessCheck {
                token,
                claimed_client_id: client_id.as_deref(),
                operation,
                target_device_id: &target.device_id,
                current_target_fingerprint: &target.public_key_fingerprint,
                current_target_paired_at_ms: u64::try_from(target.paired_at_ms).unwrap_or(u64::MAX),
                current_target_workspace_grant_id: current_target_workspace_grant_id.as_deref(),
                grant_id: grant_id.as_deref(),
                relative_path: path.as_deref(),
                now_ms,
            };
            match store.authorize_workspace_operation(check) {
                Ok(authorized) => Ok(LocalAppBridgeResponseDto {
                    request_id,
                    status: "authorized".to_string(),
                    message: "workspace operation authorized".to_string(),
                    error_kind: None,
                    confirmation_code: None,
                    expires_at_ms: None,
                    app: Some(authorized.app),
                    grant: Some(authorized.grant),
                    normalized_path: authorized.normalized_path,
                    grants: Vec::new(),
                    devices: Vec::new(),
                }),
                Err(error) => Ok(denied_from_error(request_id, error)),
            }
        }
    }
}

fn denied_from_error(request_id: String, error: LocalAppAuthError) -> LocalAppBridgeResponseDto {
    let kind = serde_json::to_value(error.kind())
        .ok()
        .and_then(|value| value.as_str().map(str::to_string))
        .unwrap_or_else(|| "denied".to_string());
    denied_response(request_id, &kind, error.message())
}

fn denied_response(
    request_id: String,
    error_kind: &str,
    message: &str,
) -> LocalAppBridgeResponseDto {
    LocalAppBridgeResponseDto {
        request_id,
        status: "denied".to_string(),
        message: message.to_string(),
        error_kind: Some(error_kind.to_string()),
        confirmation_code: None,
        expires_at_ms: None,
        app: None,
        grant: None,
        normalized_path: None,
        grants: Vec::new(),
        devices: Vec::new(),
    }
}
