//! Fine-grained workspace grant issuance, revocation, pruning, and per-call
//! authorization checks for `LocalAppAuthStore`.

use super::scope::{
    generate_prefixed_id, normalize_allowed_directories, path_within_allowed_directories,
    validate_non_empty_field,
};
use super::types::{
    AuthorizedWorkspaceAccess, GrantWorkspaceAccessRequest, LocalAppAuthError,
    LocalAppAuthErrorKind, LocalAppOperation, LocalAppSummary, LocalAppWorkspaceGrant,
    RegisteredLocalApp, TrustedPeerPin, WorkspaceAccessCheck, DEFAULT_GRANT_TTL_SECONDS,
    MAX_GRANT_TTL_SECONDS,
};
use super::LocalAppAuthStore;

const MAX_GRANTS: usize = 1_024;

impl LocalAppAuthStore {
    pub fn list_grants(&self, now_ms: u64) -> Vec<LocalAppWorkspaceGrant> {
        self.grants
            .iter()
            .filter(|grant| grant.is_active_at(now_ms))
            .cloned()
            .collect()
    }

    /// Issues a fine-grained workspace authorization bound to an active app,
    /// a pinned target device, relative directories, read-only operations, and TTL.
    pub fn grant_workspace_access(
        &mut self,
        request: GrantWorkspaceAccessRequest,
        now_ms: u64,
    ) -> Result<LocalAppWorkspaceGrant, LocalAppAuthError> {
        let app = self
            .apps
            .iter()
            .find(|item| item.app_id == request.app_id)
            .ok_or_else(|| {
                LocalAppAuthError::new(LocalAppAuthErrorKind::AppNotFound, "local app not found")
            })?;
        if app.revoked_at_ms.is_some() {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::AppRevoked,
                "cannot grant access to a revoked local app",
            ));
        }
        validate_non_empty_field("target_device_id", &request.target_device_id)?;
        validate_non_empty_field("target_fingerprint", &request.target_fingerprint)?;
        let allowed_directories = normalize_allowed_directories(&request.allowed_directories)?;
        let operations = dedupe_operations(&request.operations)?;
        let target_workspace_grant_id =
            normalize_target_workspace_grant_id(request.target_workspace_grant_id, &operations)?;
        let ttl = request.ttl_seconds.unwrap_or(DEFAULT_GRANT_TTL_SECONDS);
        if ttl == 0 || ttl > MAX_GRANT_TTL_SECONDS {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::InvalidInput,
                format!("ttl_seconds must be between 1 and {MAX_GRANT_TTL_SECONDS}"),
            ));
        }
        let grant = LocalAppWorkspaceGrant {
            grant_id: generate_prefixed_id("lag_", 16)?,
            app_id: request.app_id,
            target_device_id: request.target_device_id.trim().to_string(),
            target_fingerprint: request.target_fingerprint.trim().to_string(),
            target_paired_at_ms: request.target_paired_at_ms,
            target_workspace_grant_id,
            allowed_directories,
            operations,
            granted_at_ms: now_ms,
            expires_at_ms: now_ms.saturating_add(ttl.saturating_mul(1_000)),
            last_used_at_ms: None,
            revoked_at_ms: None,
        };
        if self.grants.len() >= MAX_GRANTS {
            self.prune_expired(now_ms);
        }
        self.grants.push(grant.clone());
        Ok(grant)
    }

    pub fn revoke_grant(&mut self, grant_id: &str, now_ms: u64) -> bool {
        let Some(grant) = self
            .grants
            .iter_mut()
            .find(|item| item.grant_id == grant_id)
        else {
            return false;
        };
        if grant.revoked_at_ms.is_some() {
            return false;
        }
        grant.revoked_at_ms = Some(now_ms);
        true
    }

    /// Removes expired non-revoked grants while preserving revoked tombstones.
    pub fn prune_expired(&mut self, now_ms: u64) -> usize {
        let before = self.grants.len();
        self.grants
            .retain(|grant| grant.revoked_at_ms.is_some() || now_ms < grant.expires_at_ms);
        before.saturating_sub(self.grants.len())
    }

    /// Returns only the active grants belonging to the verified app.
    pub fn active_grants_for_app(&self, app_id: &str, now_ms: u64) -> Vec<LocalAppWorkspaceGrant> {
        self.grants
            .iter()
            .filter(|grant| grant.app_id == app_id && grant.is_active_at(now_ms))
            .cloned()
            .collect()
    }

    /// Filters live trusted peers down to those the verified app currently has
    /// an active `devices.list` grant for, verifying both fingerprint and pairing
    /// generation on every call.
    pub fn authorized_devices(
        &mut self,
        token: &str,
        claimed_client_id: Option<&str>,
        trusted_peers: &[TrustedPeerPin],
        now_ms: u64,
    ) -> Result<(LocalAppSummary, Vec<TrustedPeerPin>), LocalAppAuthError> {
        let app = self.verify_credential(token, claimed_client_id, now_ms)?;
        let visible = trusted_peers
            .iter()
            .filter(|peer| {
                self.grants.iter().any(|grant| {
                    grant.app_id == app.app_id
                        && grant.is_active_at(now_ms)
                        && grant.operations.contains(&LocalAppOperation::DevicesList)
                        && grant.target_device_id == peer.device_id
                        && grant.target_fingerprint == peer.fingerprint
                        && grant.target_paired_at_ms == peer.paired_at_ms
                })
            })
            .cloned()
            .collect();
        Ok((app, visible))
    }

    /// Re-verifies credential, `client_id`, grant ownership, revocation, expiry,
    /// target device identity/pairing generation, operation allowlist, and
    /// relative directory scope on every call.
    pub fn authorize_workspace_operation(
        &mut self,
        check: WorkspaceAccessCheck<'_>,
    ) -> Result<AuthorizedWorkspaceAccess, LocalAppAuthError> {
        let app = self.verify_credential(check.token, check.claimed_client_id, check.now_ms)?;
        if check.operation.requires_grant_id()
            && check.grant_id.is_none_or(|id| id.trim().is_empty())
        {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::GrantNotFound,
                "grant_id is required for this workspace operation",
            ));
        }

        let grant_index = if let Some(grant_id) = check.grant_id {
            self.resolve_explicit_grant(&app.app_id, grant_id, &check)?
        } else {
            self.resolve_device_grant(&app.app_id, &check)?
        };

        let normalized_path = if check.operation.requires_path() {
            let raw_path = check.relative_path.ok_or_else(|| {
                LocalAppAuthError::new(
                    LocalAppAuthErrorKind::InvalidPath,
                    "relative path is required for this workspace operation",
                )
            })?;
            Some(path_within_allowed_directories(
                raw_path,
                &self.grants[grant_index].allowed_directories,
            )?)
        } else if let Some(raw_path) = check.relative_path {
            Some(path_within_allowed_directories(
                raw_path,
                &self.grants[grant_index].allowed_directories,
            )?)
        } else {
            None
        };

        self.grants[grant_index].last_used_at_ms = Some(check.now_ms);
        Ok(AuthorizedWorkspaceAccess {
            app,
            grant: self.grants[grant_index].clone(),
            normalized_path,
        })
    }

    fn resolve_explicit_grant(
        &self,
        app_id: &str,
        grant_id: &str,
        check: &WorkspaceAccessCheck<'_>,
    ) -> Result<usize, LocalAppAuthError> {
        let Some(index) = self
            .grants
            .iter()
            .position(|grant| grant.grant_id == grant_id)
        else {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::GrantNotFound,
                "workspace grant not found",
            ));
        };
        let grant = &self.grants[index];
        if grant.app_id != app_id {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::GrantNotOwned,
                "workspace grant belongs to a different local app",
            ));
        }
        validate_grant_for_check(grant, check)?;
        Ok(index)
    }

    fn resolve_device_grant(
        &self,
        app_id: &str,
        check: &WorkspaceAccessCheck<'_>,
    ) -> Result<usize, LocalAppAuthError> {
        let mut last_error = None;
        for (index, grant) in self.grants.iter().enumerate() {
            if grant.app_id != app_id || grant.target_device_id != check.target_device_id {
                continue;
            }
            match validate_grant_for_check(grant, check) {
                Ok(()) => return Ok(index),
                Err(error) => last_error = Some(error),
            }
        }
        Err(last_error.unwrap_or_else(|| {
            LocalAppAuthError::new(
                LocalAppAuthErrorKind::DeviceNotAllowed,
                "local app has no authorization for this target device",
            )
        }))
    }
}

pub(super) fn validate_and_normalize_persisted_grant(
    grant: &mut LocalAppWorkspaceGrant,
    apps: &[RegisteredLocalApp],
) -> Result<(), LocalAppAuthError> {
    validate_non_empty_field("grant_id", &grant.grant_id)?;
    if !apps.iter().any(|app| app.app_id == grant.app_id) {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::AppNotFound,
            "grant references unknown local app",
        ));
    }
    validate_non_empty_field("target_device_id", &grant.target_device_id)?;
    validate_non_empty_field("target_fingerprint", &grant.target_fingerprint)?;
    grant.allowed_directories = normalize_allowed_directories(&grant.allowed_directories)?;
    grant.operations = dedupe_operations(&grant.operations)?;
    grant.target_workspace_grant_id =
        normalize_target_workspace_grant_id(grant.target_workspace_grant_id.take(), &grant.operations)?;
    if grant.expires_at_ms <= grant.granted_at_ms {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidInput,
            "grant expiry must be after granted_at_ms",
        ));
    }
    Ok(())
}

fn validate_grant_for_check(
    grant: &LocalAppWorkspaceGrant,
    check: &WorkspaceAccessCheck<'_>,
) -> Result<(), LocalAppAuthError> {
    if grant.revoked_at_ms.is_some() {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::GrantRevoked,
            "workspace grant has been revoked",
        ));
    }
    if check.now_ms < grant.granted_at_ms || check.now_ms >= grant.expires_at_ms {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::GrantExpired,
            "workspace grant has expired",
        ));
    }
    if grant.target_device_id != check.target_device_id {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::DeviceNotAllowed,
            "workspace grant does not cover this target device",
        ));
    }
    if check.current_target_fingerprint.is_empty()
        || grant.target_fingerprint != check.current_target_fingerprint
        || grant.target_paired_at_ms != check.current_target_paired_at_ms
    {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::DeviceIdentityChanged,
            "target device identity or pairing generation changed since grant approval",
        ));
    }
    if !grant.operations.contains(&check.operation) {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::OperationNotAllowed,
            "workspace grant does not permit this operation",
        ));
    }
    if check.operation.requires_workspace_grant() {
        let matches_workspace = grant
            .target_workspace_grant_id
            .as_deref()
            .is_some_and(|expected| check.current_target_workspace_grant_id == Some(expected));
        if !matches_workspace {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::WorkspaceGrantChanged,
                "target workspace grant changed or is no longer active",
            ));
        }
    }
    Ok(())
}

fn normalize_target_workspace_grant_id(
    raw: Option<String>,
    operations: &[LocalAppOperation],
) -> Result<Option<String>, LocalAppAuthError> {
    let requires_workspace = operations
        .iter()
        .any(|op| op.requires_workspace_grant());
    match raw {
        Some(value) => {
            validate_non_empty_field("target_workspace_grant_id", &value)?;
            Ok(Some(value.trim().to_string()))
        }
        None if requires_workspace => Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidInput,
            "target_workspace_grant_id is required for workspace operations",
        )),
        None => Ok(None),
    }
}

fn dedupe_operations(
    operations: &[LocalAppOperation],
) -> Result<Vec<LocalAppOperation>, LocalAppAuthError> {
    if operations.is_empty() {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidInput,
            "operations cannot be empty",
        ));
    }
    let mut output = Vec::with_capacity(operations.len());
    for &op in operations {
        if !output.contains(&op) {
            output.push(op);
        }
    }
    Ok(output)
}
