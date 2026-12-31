//! Authorization point for the target. All filesystem and PTY actions pass here,
//! including upload chunks. Only local settings can call decide().
mod changes;
pub mod client;
mod connection;
mod consent;
pub mod copy;
mod files;
#[cfg(test)]
mod policy_tests;
pub mod sandbox;
mod session;
mod terminals;
pub use client::{
    DiscoveredPeer, RemoteDirectory, RemoteTerminalOutput, RemoteTextFile, RemoteWorkspaceClient,
    TerminalClaim, TrustedWorkspacePeer, WorkspaceClientError, WorkspaceClientErrorKind,
    WorkspaceClientIdentity, WorkspacePeerDirectory, WorkspacePeerSnapshot, WorkspaceStatus,
    MAX_REMOTE_TEXT_BYTES, REMOTE_ACCESS_PORT,
};
pub use connection::Connection;
pub use consent::{Decision, Permissions};
pub use nekolattice_storage::workspace::journal::{Lifetime, Peer};
pub use session::AuthenticatedSession;

use nekolattice_core::{now_ms, RemoteAccessHostConfig};
use nekolattice_protocol::workspace::{
    AccessLevel, GrantedWorkspace, RemoteAccessRequest as Request,
    RemoteAccessResponse as Response, WorkspaceCall,
};
use nekolattice_storage::workspace::{
    journal::{Audit, Grant, Journal, Operation, Outcome},
    relative_path_to_path, RemoteFileSystem,
};
use std::collections::{HashMap, VecDeque};
use std::path::Path;

pub const REMOTE_ACCESS_DISABLED_MESSAGE: &str = "目标电脑未开启远程工作区";
pub const SHARED_ROOT_MISSING_MESSAGE: &str =
    "目标电脑尚未选择共享文件夹，请在目标电脑的设置中选择";
pub const TERMINAL_DISABLED_MESSAGE: &str = "目标电脑未允许远程终端";
pub const DENIED: &str = "这台设备没有此操作的权限";
pub const REVOKED: &str = "文件夹授权已失效，请重新申请";
pub const STALE: &str = "共享状态已改变，请重新确认";
pub const UPGRADE: &str = "请将两台电脑都升级到支持分设备授权的版本";
pub const REQUEST_GONE: &str = "申请已被拒绝、取消或已过期";

fn now() -> u64 {
    now_ms().try_into().unwrap_or(u64::MAX)
}

fn token() -> Result<String, String> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(hex::encode(bytes))
}

#[derive(Default)]
pub struct RemoteAccessRuntime {
    enabled: bool,
    initialized: bool,
    epoch: String,
    shared_root: Option<RemoteFileSystem>,
    root_error: Option<String>,
    terminal_enabled: bool,
    journal: Journal,
    pending: Vec<consent::Pending>,
    cooldowns: HashMap<String, u64>,
    sessions: Vec<terminals::Session>,
    last_exit: Option<terminals::ExitReceipt>,
    activity: HashMap<String, u64>,
    uploads: Vec<files::Upload>,
    on_change: Option<Box<dyn Fn(nekolattice_protocol::WorkspaceChange) + Send + Sync>>,
}

impl std::fmt::Debug for RemoteAccessRuntime {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RemoteAccessRuntime")
            .field("enabled", &self.enabled)
            .field("terminal_count", &self.terminal_count())
            .finish_non_exhaustive()
    }
}

impl RemoteAccessRuntime {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_journal(journal: Journal) -> Self {
        Self {
            journal,
            ..Self::default()
        }
    }

    pub fn configure(&mut self, config: &RemoteAccessHostConfig) {
        let old = self.shared_root.as_ref().map(|fs| fs.id().clone());
        self.root_error = None;
        let next = config.shared_root.as_deref().map(RemoteFileSystem::open);
        let root = match next {
            Some(Ok(fs)) => {
                let error = self
                    .journal
                    .dir()
                    .and_then(|dir| fs.check_private_dir(dir).err());
                self.root_error = error;
                self.root_error.is_none().then_some(fs)
            }
            Some(Err(e)) => {
                self.root_error = Some(format!("共享文件夹不可用：{e}"));
                None
            }
            None => None,
        };
        let changed = old.as_ref() != root.as_ref().map(|fs| fs.id());
        let reset = !config.enabled || root.is_none() || (self.initialized && changed);
        if reset || !self.initialized || self.enabled != config.enabled {
            self.epoch = token().unwrap_or_default();
        }
        if reset {
            self.revoke_all();
        } else if !config.terminal_enabled {
            self.stop_all_terminals();
        }
        self.shared_root = root;
        self.initialized = true;
        self.enabled = config.enabled;
        self.terminal_enabled =
            self.enabled && config.terminal_enabled && self.shared_root.is_some();
        self.expire(now());
    }

    pub fn shared_root_label(&self) -> Option<String> {
        self.shared_root.as_ref().map(RemoteFileSystem::root_label)
    }

    pub fn shared_root_error(&self) -> Option<String> {
        self.journal
            .check()
            .err()
            .or_else(|| self.root_error.clone())
    }

    pub fn terminal_count(&self) -> usize {
        self.sessions.len()
    }

    fn root(&self) -> Result<&RemoteFileSystem, String> {
        if !self.enabled {
            return Err(REMOTE_ACCESS_DISABLED_MESSAGE.into());
        }
        self.journal.check()?;
        let root = self
            .shared_root
            .as_ref()
            .ok_or(SHARED_ROOT_MISSING_MESSAGE)?;
        root.validate()?;
        Ok(root)
    }

    fn scope(&self, grant: &Grant) -> Result<RemoteFileSystem, String> {
        let root = self.root()?;
        if root.id() != &grant.shared_root {
            return Err(REVOKED.into());
        }
        if root.id() == &grant.root {
            return Ok(root.clone());
        }
        let sub = root
            .subdirectory(Path::new(&grant.root.path))
            .map_err(|_| REVOKED)?;
        if sub.id() != &grant.root {
            return Err(REVOKED.into());
        }
        Ok(sub)
    }

    pub fn audit(&self) -> &VecDeque<Audit> {
        self.journal.entries()
    }

    fn record(
        &mut self,
        peer: &Peer,
        operation: Operation,
        outcome: Outcome,
        level: Option<AccessLevel>,
        path: Option<&str>,
    ) -> Result<(), String> {
        self.record_paths(peer, operation, outcome, level, path, None)
    }

    fn record_paths(
        &mut self,
        peer: &Peer,
        operation: Operation,
        outcome: Outcome,
        level: Option<AccessLevel>,
        path: Option<&str>,
        previous_path: Option<&str>,
    ) -> Result<(), String> {
        let safe_path = |value: &str| {
            relative_path_to_path(value)
                .is_ok()
                .then(|| value.chars().take(512).collect())
        };
        let result = self.journal.record(Audit {
            at_ms: now(),
            device_id: peer.device_id.clone(),
            name: peer.name.chars().take(100).collect(),
            fingerprint: peer.fingerprint.clone(),
            operation,
            outcome,
            level,
            path: path.and_then(safe_path),
            previous_path: previous_path.and_then(safe_path),
        });
        self.require_journal(result)
    }

    /// Both recording an action and clearing the ledger must fail closed. A
    /// failed snapshot invalidates all outstanding tickets, including PTYs.
    fn require_journal(&mut self, result: Result<(), String>) -> Result<(), String> {
        if result.is_err() {
            self.sessions.clear();
            self.last_exit = None;
            self.pending.clear();
            self.activity.clear();
            self.uploads.clear();
            self.terminal_enabled = false;
        }
        result
    }

    pub fn prune_untrusted_peers(&mut self, trusted: &[Peer]) {
        let stale: Vec<_> = self
            .journal
            .grants
            .iter()
            .filter(|g| !trusted.iter().any(|p| p.matches(&g.peer)))
            .map(|g| g.id.clone())
            .collect();
        for id in stale {
            let _ = self.revoke(&id, Outcome::Revoked);
        }
        self.reject_matching(
            |r| !trusted.iter().any(|p| p.matches(&r.peer)),
            Outcome::Revoked,
        );
        self.expire(now());
    }

    fn expire(&mut self, at: u64) {
        if self
            .shared_root
            .as_ref()
            .is_some_and(|fs| fs.validate().is_err())
        {
            self.revoke_all();
            self.shared_root = None;
            self.terminal_enabled = false;
            self.root_error = Some(STALE.into());
        }
        let expired: Vec<_> = self
            .journal
            .grants
            .iter()
            .filter(|g| !g.valid_at(at) || self.scope(g).is_err())
            .map(|g| g.id.clone())
            .collect();
        for id in expired {
            let _ = self.revoke(&id, Outcome::Expired);
        }
        self.reject_matching(|r| r.expires_at_ms <= at, Outcome::Expired);
        self.cooldowns.retain(|_, deadline| *deadline > at);
        self.activity
            .retain(|_, last| at.saturating_sub(*last) < 15_000);
        self.prune_terminals();
        self.prune_uploads(at);
    }

    pub fn handle(&mut self, peer: &Peer, call: WorkspaceCall) -> Response {
        self.expire(now());
        match self.dispatch(peer, call) {
            Ok(value) => value,
            Err(message) => Response::Error { message },
        }
    }

    fn dispatch(&mut self, peer: &Peer, call: WorkspaceCall) -> Result<Response, String> {
        if !self.enabled {
            return Err(REMOTE_ACCESS_DISABLED_MESSAGE.into());
        }
        self.journal.check()?;
        let (grant_id, request) = match call {
            WorkspaceCall::WorkspaceV2 { grant_id, request } => (grant_id, request),
            WorkspaceCall::Legacy(Request::GetWorkspace) => (None, Request::GetWorkspace),
            WorkspaceCall::Legacy(_) => {
                self.record(peer, Operation::Access, Outcome::Denied, None, None)?;
                return Err(UPGRADE.into());
            }
        };
        if let Request::CancelRequest { request_id } = &request {
            return self.cancel(peer, request_id);
        }
        if let Err(error) = self.root() {
            // Unattended discovery probes are frequent. Only record explicit
            // access attempts so polling cannot evict history on its own.
            if !matches!(request, Request::GetWorkspace) {
                self.record(
                    peer,
                    files::operation(&request),
                    Outcome::Denied,
                    None,
                    files::audit_path(&request),
                )?;
            }
            return Err(error);
        }
        let grant = self
            .journal
            .grants
            .iter()
            .find(|g| g.peer.matches(peer))
            .cloned();
        if grant_id.is_none() {
            match request {
                Request::GetWorkspace => {
                    let Some(grant) = grant else {
                        return Ok(self.locked(peer));
                    };
                    return Ok(Response::Granted(GrantedWorkspace {
                        root_label: self.scope(&grant)?.root_label(),
                        current_path: ".".into(),
                        grant_id: grant.id,
                        level: grant.level,
                        expires_at_ms: grant.expires_at_ms,
                        lifetime: Some(grant.lifetime),
                        server_time_ms: Some(now()),
                        terminal_enabled: self.terminal_enabled,
                    }));
                }
                Request::RequestAccess { level, reason } if grant.is_none() => {
                    return self.request(peer, level, reason, None);
                }
                _ => {}
            }
        }
        let Some(grant) = grant.filter(|g| Some(&g.id) == grant_id.as_ref()) else {
            self.record(
                peer,
                files::operation(&request),
                Outcome::Denied,
                None,
                files::audit_path(&request),
            )?;
            return Err(REVOKED.into());
        };
        let fs = self.scope(&grant)?;
        let result = match request {
            Request::GetWorkspace => Ok(Response::WorkspaceOpened {
                root_label: fs.root_label(),
                current_path: ".".into(),
                copy_resume: true,
            }),
            Request::StartTerminal { .. }
            | Request::ClaimTerminal { .. }
            | Request::TerminalInput { .. }
            | Request::PollTerminal { .. }
            | Request::ResizeTerminal { .. }
            | Request::CloseTerminal { .. } => {
                let op = files::operation(&request);
                let result = self.terminal(peer, &grant, request);
                if result.is_err() {
                    self.record(peer, op, Outcome::Denied, None, None)?;
                }
                result
            }
            other => self.file_action(peer, &grant, &fs, other),
        };
        if result.is_ok() {
            self.activity.insert(grant.id, now());
        }
        result
    }
}
