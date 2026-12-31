//! Verifiable local application identity and fine-grained remote workspace
//! authorization store.
//!
//! Legacy Local Bridge Bundle authorizations (`local_bridge_authorizations.json`)
//! are intentionally excluded from this module and never grant access to remote
//! workspaces or future MCP tools.

mod grants;
mod scope;
mod types;

pub use scope::{normalize_workspace_path, path_within_allowed_directories};
pub use types::{
    AppRegistrationPrompt, AuthorizedWorkspaceAccess, GrantWorkspaceAccessRequest,
    IssuedLocalAppCredential, LocalAppAuthError, LocalAppAuthErrorKind, LocalAppAuthSnapshot,
    LocalAppOperation, LocalAppSummary, LocalAppWorkspaceGrant, PendingAppRegistration,
    RegisterLocalAppRequest, RegisteredLocalApp, TrustedPeerPin, WorkspaceAccessCheck,
    DEFAULT_GRANT_TTL_SECONDS, DEFAULT_REGISTRATION_TTL_SECONDS, LOCAL_APP_AUTH_SCHEMA_VERSION,
    MAX_ALLOWED_DIRECTORIES_PER_GRANT, MAX_GRANT_TTL_SECONDS, MAX_REGISTRATION_TTL_SECONDS,
};

use std::sync::atomic::{AtomicU64, Ordering};

use grants::validate_and_normalize_persisted_grant;
use scope::{
    constant_time_eq, generate_confirmation_code, generate_credential, generate_prefixed_id,
    hash_secret, parse_bearer_token, validate_client_id, validate_non_empty_field,
    validate_secret_hash,
};

static NEXT_REGISTRATION_DECISION_ID: AtomicU64 = AtomicU64::new(1);
const MAX_APPS: usize = 256;

#[derive(Debug, Default, Clone)]
pub struct LocalAppAuthStore {
    pending_registration: Option<PendingAppRegistration>,
    apps: Vec<RegisteredLocalApp>,
    grants: Vec<LocalAppWorkspaceGrant>,
}

impl LocalAppAuthStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn from_snapshot(
        snapshot: LocalAppAuthSnapshot,
        _now_ms: u64,
    ) -> Result<Self, LocalAppAuthError> {
        if snapshot.schema_version != LOCAL_APP_AUTH_SCHEMA_VERSION {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::InvalidInput,
                format!(
                    "unsupported local app auth schema version: {}",
                    snapshot.schema_version
                ),
            ));
        }
        let mut apps = Vec::new();
        for app in snapshot.apps {
            if validate_persisted_app(&app).is_ok()
                && !apps.iter().any(|existing: &RegisteredLocalApp| {
                    existing.app_id == app.app_id || existing.credential_id == app.credential_id
                })
            {
                apps.push(app);
            }
        }
        let mut grants = Vec::new();
        for mut grant in snapshot.grants {
            if validate_and_normalize_persisted_grant(&mut grant, &apps).is_ok()
                && !grants
                    .iter()
                    .any(|existing: &LocalAppWorkspaceGrant| existing.grant_id == grant.grant_id)
            {
                grants.push(grant);
            }
        }
        Ok(Self {
            pending_registration: None,
            apps,
            grants,
        })
    }

    pub fn to_snapshot(&self) -> LocalAppAuthSnapshot {
        LocalAppAuthSnapshot {
            schema_version: LOCAL_APP_AUTH_SCHEMA_VERSION,
            apps: self.apps.clone(),
            grants: self.grants.clone(),
        }
    }

    pub fn list_apps(&self) -> Vec<LocalAppSummary> {
        self.apps.iter().map(LocalAppSummary::from).collect()
    }

    pub fn pending_registration_prompt(&self, now_ms: u64) -> Option<AppRegistrationPrompt> {
        self.pending_registration
            .as_ref()
            .filter(|pending| now_ms < pending.expires_at_ms)
            .map(AppRegistrationPrompt::from)
    }

    /// Creates a pending local app registration that must be explicitly
    /// confirmed on the host with the generated confirmation code.
    pub fn request_registration(
        &mut self,
        request: RegisterLocalAppRequest,
        now_ms: u64,
    ) -> Result<PendingAppRegistration, LocalAppAuthError> {
        validate_non_empty_field("request_id", &request.request_id)?;
        validate_client_id(&request.client_id)?;
        validate_non_empty_field("display_name", &request.display_name)?;
        validate_non_empty_field("app_kind", &request.app_kind)?;
        validate_non_empty_field("reason", &request.reason)?;
        let ttl = request
            .ttl_seconds
            .unwrap_or(DEFAULT_REGISTRATION_TTL_SECONDS);
        if ttl == 0 || ttl > MAX_REGISTRATION_TTL_SECONDS {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::InvalidInput,
                format!("ttl_seconds must be between 1 and {MAX_REGISTRATION_TTL_SECONDS}"),
            ));
        }
        let pending = PendingAppRegistration {
            decision_id: NEXT_REGISTRATION_DECISION_ID.fetch_add(1, Ordering::Relaxed),
            request_id: request.request_id,
            client_id: request.client_id,
            display_name: request.display_name.trim().to_string(),
            app_kind: request.app_kind.trim().to_string(),
            reason: request.reason.trim().to_string(),
            confirmation_code: generate_confirmation_code()?,
            requested_at_ms: now_ms,
            expires_at_ms: now_ms.saturating_add(ttl.saturating_mul(1_000)),
        };
        self.pending_registration = Some(pending.clone());
        Ok(pending)
    }

    pub fn decline_registration(&mut self, decision_id: u64) -> Result<(), LocalAppAuthError> {
        if self
            .pending_registration
            .as_ref()
            .is_none_or(|pending| pending.decision_id != decision_id)
        {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::PendingNotFound,
                "pending app registration not found or changed",
            ));
        }
        self.pending_registration = None;
        Ok(())
    }

    /// Confirms the pending registration and issues a one-time bearer token.
    /// Every confirmation creates a distinct host-assigned `app_id`.
    pub fn confirm_registration(
        &mut self,
        decision_id: u64,
        confirmation_code: &str,
        now_ms: u64,
    ) -> Result<IssuedLocalAppCredential, LocalAppAuthError> {
        let pending = self
            .pending_registration
            .as_ref()
            .filter(|item| item.decision_id == decision_id && now_ms < item.expires_at_ms)
            .ok_or_else(|| {
                LocalAppAuthError::new(
                    LocalAppAuthErrorKind::PendingNotFound,
                    "pending app registration not found or expired",
                )
            })?
            .clone();
        if !constant_time_eq(
            confirmation_code.trim().as_bytes(),
            pending.confirmation_code.as_bytes(),
        ) {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::ConfirmationCodeMismatch,
                "confirmation code mismatch",
            ));
        }
        let issued = self.issue_registered_app(
            pending.client_id,
            pending.display_name,
            pending.app_kind,
            now_ms,
        )?;
        self.pending_registration = None;
        Ok(issued)
    }

    /// Replaces the credential for an active app, immediately invalidating the
    /// previous bearer token while preserving the app's identity.
    pub fn rotate_credential(
        &mut self,
        app_id: &str,
        now_ms: u64,
    ) -> Result<IssuedLocalAppCredential, LocalAppAuthError> {
        let app = self
            .apps
            .iter_mut()
            .find(|item| item.app_id == app_id)
            .ok_or_else(|| {
                LocalAppAuthError::new(LocalAppAuthErrorKind::AppNotFound, "local app not found")
            })?;
        if app.revoked_at_ms.is_some() {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::AppRevoked,
                "local app has been revoked",
            ));
        }
        let (credential_id, secret_hash, token) = generate_credential()?;
        app.credential_id = credential_id;
        app.secret_hash = secret_hash;
        app.last_used_at_ms = Some(now_ms);
        Ok(IssuedLocalAppCredential {
            app: LocalAppSummary::from(&*app),
            token,
        })
    }

    /// Permanently revokes an app's credential and every grant bound to `app_id`.
    pub fn revoke_app(&mut self, app_id: &str, now_ms: u64) -> Result<bool, LocalAppAuthError> {
        let Some(app) = self.apps.iter_mut().find(|item| item.app_id == app_id) else {
            return Ok(false);
        };
        if app.revoked_at_ms.is_some() {
            return Ok(false);
        }
        app.revoked_at_ms = Some(now_ms);
        for grant in self
            .grants
            .iter_mut()
            .filter(|grant| grant.app_id == app_id && grant.revoked_at_ms.is_none())
        {
            grant.revoked_at_ms = Some(now_ms);
        }
        Ok(true)
    }

    /// Verifies a bearer credential against the host-stored SHA-256 secret hash
    /// and optionally enforces that a claimed `client_id` matches the verified app.
    pub fn verify_credential(
        &mut self,
        token: &str,
        claimed_client_id: Option<&str>,
        now_ms: u64,
    ) -> Result<LocalAppSummary, LocalAppAuthError> {
        let (credential_id, secret_hex) = parse_bearer_token(token)?;
        let presented_hash = hash_secret(secret_hex);
        let app = self
            .apps
            .iter_mut()
            .find(|item| item.credential_id == credential_id)
            .ok_or_else(|| {
                LocalAppAuthError::new(
                    LocalAppAuthErrorKind::InvalidCredential,
                    "invalid local app credential",
                )
            })?;
        if !constant_time_eq(presented_hash.as_bytes(), app.secret_hash.as_bytes()) {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::InvalidCredential,
                "invalid local app credential",
            ));
        }
        if app.revoked_at_ms.is_some() {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::AppRevoked,
                "local app credential has been revoked",
            ));
        }
        if let Some(claimed) = claimed_client_id {
            if claimed != app.client_id {
                return Err(LocalAppAuthError::new(
                    LocalAppAuthErrorKind::ClientIdMismatch,
                    "claimed client_id does not match the verified credential",
                ));
            }
        }
        app.last_used_at_ms = Some(now_ms);
        Ok(LocalAppSummary::from(&*app))
    }

    fn issue_registered_app(
        &mut self,
        client_id: String,
        display_name: String,
        app_kind: String,
        now_ms: u64,
    ) -> Result<IssuedLocalAppCredential, LocalAppAuthError> {
        if self.apps.len() >= MAX_APPS {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::InvalidInput,
                "maximum number of registered local apps reached",
            ));
        }
        let app_id = generate_prefixed_id("app_", 16)?;
        let (credential_id, secret_hash, token) = generate_credential()?;
        let app = RegisteredLocalApp {
            app_id,
            client_id,
            display_name,
            app_kind,
            credential_id,
            secret_hash,
            created_at_ms: now_ms,
            last_used_at_ms: None,
            revoked_at_ms: None,
        };
        let summary = LocalAppSummary::from(&app);
        self.apps.push(app);
        Ok(IssuedLocalAppCredential {
            app: summary,
            token,
        })
    }
}

fn validate_persisted_app(app: &RegisteredLocalApp) -> Result<(), LocalAppAuthError> {
    validate_non_empty_field("app_id", &app.app_id)?;
    validate_client_id(&app.client_id)?;
    validate_non_empty_field("display_name", &app.display_name)?;
    validate_non_empty_field("app_kind", &app.app_kind)?;
    validate_non_empty_field("credential_id", &app.credential_id)?;
    validate_secret_hash(&app.secret_hash)?;
    Ok(())
}

#[cfg(test)]
#[path = "local_app/tests/mod.rs"]
mod tests;
