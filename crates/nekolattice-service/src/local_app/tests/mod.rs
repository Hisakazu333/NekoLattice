mod binding;
mod credentials;
mod grants;

use super::*;

pub(super) fn register_and_confirm(
    store: &mut LocalAppAuthStore,
    client_id: &str,
    display_name: &str,
    now_ms: u64,
) -> IssuedLocalAppCredential {
    let pending = store
        .request_registration(
            RegisterLocalAppRequest {
                request_id: format!("req-{client_id}-{now_ms}"),
                client_id: client_id.into(),
                display_name: display_name.into(),
                app_kind: "mcp_client".into(),
                reason: "Read authorized project files".into(),
                ttl_seconds: Some(300),
            },
            now_ms,
        )
        .unwrap();
    store
        .confirm_registration(pending.decision_id, &pending.confirmation_code, now_ms + 10)
        .unwrap()
}

#[allow(clippy::too_many_arguments)]
pub(super) fn grant_read_only(
    store: &mut LocalAppAuthStore,
    app_id: &str,
    target: TrustedPeerPin,
    target_workspace_grant_id: Option<&str>,
    allowed_directories: &[&str],
    operations: &[LocalAppOperation],
    ttl_seconds: u64,
    now_ms: u64,
) -> LocalAppWorkspaceGrant {
    store
        .grant_workspace_access(
            GrantWorkspaceAccessRequest {
                app_id: app_id.into(),
                target_device_id: target.device_id,
                target_fingerprint: target.fingerprint,
                target_paired_at_ms: target.paired_at_ms,
                target_workspace_grant_id: target_workspace_grant_id.map(str::to_string),
                allowed_directories: allowed_directories
                    .iter()
                    .map(|dir| (*dir).to_string())
                    .collect(),
                operations: operations.to_vec(),
                ttl_seconds: Some(ttl_seconds),
            },
            now_ms,
        )
        .unwrap()
}
