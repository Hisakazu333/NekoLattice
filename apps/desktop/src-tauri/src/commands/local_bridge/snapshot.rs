//! Read-only responses for a validated request. The runtime handles queued
//! actions, authorization prompts and waiting for new events before this step.
use super::super::*;
use super::*;

#[cfg(test)]
pub(crate) fn handle_local_bridge_request_with_auth_at(
    request_json: &str,
    trusted_devices: &[TrustedDeviceRecord],
    transfer_status: Option<&TransferStatusState>,
    staging_root: &std::path::Path,
    import_root: &std::path::Path,
    authorizations: &[LocalBridgeAuthorizationRecord],
    now_ms: u128,
) -> Result<LocalBridgeResponseDto, String> {
    let request: LocalBridgeRequest = serde_json::from_str(request_json)
        .map_err(|error| format!("invalid bridge request JSON: {error}"))?;
    request.validate().map_err(|error| error.message)?;
    handle_validated_local_bridge_request_with_auth_at(
        request,
        trusted_devices,
        transfer_status,
        staging_root,
        import_root,
        authorizations,
        &[],
        &[],
        now_ms,
    )
}

#[allow(clippy::too_many_arguments)] // _at 参数化测试辅助的既有签名风格
pub(super) fn handle_validated_local_bridge_request_with_auth_at(
    request: LocalBridgeRequest,
    trusted_devices: &[TrustedDeviceRecord],
    transfer_status: Option<&TransferStatusState>,
    staging_root: &std::path::Path,
    import_root: &std::path::Path,
    authorizations: &[LocalBridgeAuthorizationRecord],
    pending_actions: &[LocalBridgePendingAction],
    action_results: &[LocalBridgePendingActionResult],
    now_ms: u128,
) -> Result<LocalBridgeResponseDto, String> {
    match request {
        LocalBridgeRequest::ListDevices(request) => {
            if !local_bridge_client_has_scope(
                request.client.as_ref(),
                authorizations,
                LocalBridgePermissionScope::DeviceRead,
                now_ms,
            ) {
                return Ok(local_bridge_pending_confirmation_response(
                    request.request_id,
                    request.client,
                ));
            }
            let can_read_bundles = local_bridge_client_has_scope(
                request.client.as_ref(),
                authorizations,
                LocalBridgePermissionScope::BundleRead,
                now_ms,
            );
            let client = request.client.clone();
            Ok(local_bridge_read_only_response(
                request.request_id,
                client,
                "local bridge read-only snapshot",
                trusted_devices.iter().map(trusted_device_to_dto).collect(),
                if can_read_bundles {
                    crate::commands::staged_bundles::list_bridge_staged_bundle_dtos_at(
                        staging_root,
                        import_root,
                    )?
                } else {
                    Vec::new()
                },
                None,
            ))
        }
        LocalBridgeRequest::TransferStatus(request) => {
            if !local_bridge_client_has_scope(
                request.client.as_ref(),
                authorizations,
                LocalBridgePermissionScope::TransferStatusRead,
                now_ms,
            ) {
                return Ok(local_bridge_pending_confirmation_response(
                    request.request_id,
                    request.client,
                ));
            }
            let client = request.client.clone();
            Ok(local_bridge_read_only_response(
                request.request_id,
                client,
                "local bridge transfer status snapshot",
                Vec::new(),
                Vec::new(),
                transfer_status.map(transfer_status_to_dto),
            ))
        }
        LocalBridgeRequest::BundleDetail(request) => {
            if !local_bridge_client_has_scope(
                request.client.as_ref(),
                authorizations,
                LocalBridgePermissionScope::BundleRead,
                now_ms,
            ) {
                return Ok(local_bridge_pending_confirmation_response(
                    request.request_id,
                    request.client,
                ));
            }
            let client = request.client.clone();
            let bundle =
                find_staged_bundle_dto_at(staging_root, import_root, &request.staged_bundle_id)?;
            let bundle = match bundle {
                Some(bundle) => Some(bundle),
                None => {
                    latest_bundle_import_receipt_dto_at(import_root, &request.staged_bundle_id)?
                }
            };
            match bundle {
                Some(bundle) => Ok(local_bridge_read_only_response(
                    request.request_id,
                    client,
                    "local bridge staged bundle detail",
                    Vec::new(),
                    vec![bundle],
                    None,
                )),
                None => Ok(local_bridge_read_only_unsupported_response(
                    request.request_id,
                    client,
                    "staged bundle not found",
                )),
            }
        }
        LocalBridgeRequest::PollEvents(request) => {
            local_bridge_event_snapshot(&request, authorizations, &[], now_ms)
        }
        LocalBridgeRequest::ActionResults(request) => {
            let action_results = local_bridge_action_results_for_client(
                request.client.as_ref(),
                authorizations,
                pending_actions,
                action_results,
                request.action_request_id.as_deref(),
                request.after_claimed_at_ms,
                request.limit.unwrap_or(50),
                now_ms,
            )?;
            if action_results.is_none() {
                return Ok(local_bridge_pending_confirmation_response(
                    request.request_id,
                    request.client,
                ));
            }
            Ok(local_bridge_action_results_response(
                request.request_id,
                request.client,
                action_results.unwrap_or_default(),
            ))
        }
        LocalBridgeRequest::SendBundle(request) => {
            if local_bridge_client_has_scope(
                request.client.as_ref(),
                authorizations,
                LocalBridgePermissionScope::BundleSend,
                now_ms,
            ) {
                Ok(local_bridge_authorized_runtime_pending_response(
                    request.request_id,
                    request.client,
                    "local bridge bundle send is authorized, but the send runtime is not connected yet",
                ))
            } else {
                Ok(local_bridge_pending_confirmation_response(
                    request.request_id,
                    request.client,
                ))
            }
        }
        LocalBridgeRequest::ImportBundle(request) => {
            if local_bridge_client_has_scope(
                request.client.as_ref(),
                authorizations,
                LocalBridgePermissionScope::BundleImportRequest,
                now_ms,
            ) {
                Ok(local_bridge_authorized_runtime_pending_response(
                    request.request_id,
                    request.client,
                    "local bridge bundle import is authorized, but the import runtime is not connected yet",
                ))
            } else {
                Ok(local_bridge_pending_confirmation_response(
                    request.request_id,
                    request.client,
                ))
            }
        }
        LocalBridgeRequest::RollbackBundleImport(request) => {
            if local_bridge_client_has_scope(
                request.client.as_ref(),
                authorizations,
                LocalBridgePermissionScope::BundleImportRequest,
                now_ms,
            ) {
                Ok(local_bridge_authorized_runtime_pending_response(
                    request.request_id,
                    request.client,
                    "local bridge bundle rollback is authorized, but the rollback runtime is not connected yet",
                ))
            } else {
                Ok(local_bridge_pending_confirmation_response(
                    request.request_id,
                    request.client,
                ))
            }
        }
        LocalBridgeRequest::AuthorizationRequest(request) => {
            Ok(local_bridge_pending_authorization_response(
                request.request_id,
                request.client,
                request.requested_scopes,
                request.reason,
                request.ttl_seconds,
                now_ms,
            ))
        }
    }
}
