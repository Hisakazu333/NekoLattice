//! Requests are untrusted suggestions. Only local IPC receives a Decision. The
//! UI must supply the identities and generation it actually displayed.
use super::*;
use nekolattice_protocol::workspace::RequestReceipt;
use serde::{Deserialize, Serialize};

const PENDING_MS: u64 = 60_000;
const COOLDOWN_MS: u64 = 30_000;
const THROTTLED: &str = "请稍后再申请访问";

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum Decision {
    Grant {
        epoch: String,
        device_id: String,
        fingerprint: String,
        paired_at_ms: u64,
        previous: Option<String>,
        request_id: Option<String>,
        level: AccessLevel,
        lifetime: Lifetime,
        pick_subfolder: bool,
    },
    Revoke {
        grant_id: String,
    },
    Decline {
        request_id: String,
    },
    ApproveTerminal {
        request_id: String,
        grant_id: String,
    },
    Disconnect {
        session_id: String,
    },
    ClearAudit,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Pending {
    pub request_id: String,
    pub expires_at_ms: u64,
    pub level: AccessLevel,
    pub reason: String,
    /// None for folder requests. A terminal request is additionally tied to an active grant.
    pub grant_id: Option<String>,
    #[serde(skip)]
    pub(super) peer: Peer,
    pub device_id: String,
    pub name: String,
    pub fingerprint: String,
    pub paired_at_ms: u64,
}

impl Pending {
    fn operation(&self) -> Operation {
        if self.grant_id.is_some() {
            Operation::TerminalRequest
        } else {
            Operation::Request
        }
    }
    pub(super) fn receipt(&self) -> RequestReceipt {
        RequestReceipt {
            request_id: self.request_id.clone(),
            expires_at_ms: self.expires_at_ms,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LocalGrant {
    pub name: String,
    pub id: String,
    pub device_id: String,
    pub fingerprint: String,
    pub folder: String,
    pub level: AccessLevel,
    pub lifetime: Lifetime,
    pub expires_at_ms: Option<u64>,
    pub active: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Permissions {
    pub epoch: String,
    pub grants: Vec<LocalGrant>,
    pub pending: Vec<Pending>,
    pub sessions: Vec<terminals::SessionView>,
    pub audit_count: usize,
    pub last_change: Option<Audit>,
}

impl RemoteAccessRuntime {
    pub fn permissions(&self) -> Permissions {
        Permissions {
            epoch: self.epoch.clone(),
            grants: self
                .journal
                .grants
                .iter()
                .map(|g| LocalGrant {
                    name: g.peer.name.clone(),
                    id: g.id.clone(),
                    device_id: g.peer.device_id.clone(),
                    fingerprint: g.peer.fingerprint.clone(),
                    folder: g.root.path.clone(),
                    level: g.level,
                    lifetime: g.lifetime,
                    expires_at_ms: g.expires_at_ms,
                    active: self.activity.contains_key(&g.id),
                })
                .collect(),
            pending: self.pending.clone(),
            sessions: self.sessions.iter().map(|s| s.view()).collect(),
            audit_count: self.audit().len(),
            last_change: self
                .audit()
                .iter()
                .find(|v| {
                    v.outcome == Outcome::Allowed
                        && matches!(
                            v.operation,
                            Operation::Save
                                | Operation::Upload
                                | Operation::CreateDirectory
                                | Operation::Delete
                                | Operation::Rename
                        )
                })
                .cloned(),
        }
    }

    pub fn decide(
        &mut self,
        decision: Decision,
        trusted: &[Peer],
        picked: Option<&Path>,
    ) -> Result<(), String> {
        self.prune_untrusted_peers(trusted);
        match decision {
            Decision::ClearAudit => {
                let result = self.journal.clear();
                self.require_journal(result)
            }
            Decision::Disconnect { session_id } => {
                self.end_terminal(&session_id, Outcome::Disconnected)
            }
            Decision::Revoke { grant_id } => self.revoke(&grant_id, Outcome::Revoked),
            Decision::Decline { request_id } => self.reject(&request_id, Outcome::Denied),
            Decision::ApproveTerminal {
                request_id,
                grant_id,
            } => self.approve_terminal(&request_id, &grant_id),
            Decision::Grant {
                epoch,
                device_id,
                fingerprint,
                paired_at_ms,
                previous,
                request_id,
                level,
                lifetime,
                pick_subfolder,
            } => {
                if self.epoch.is_empty()
                    || epoch != self.epoch
                    || pick_subfolder != picked.is_some()
                {
                    return Err(STALE.into());
                }
                let peer = trusted
                    .iter()
                    .find(|p| {
                        p.device_id == device_id
                            && p.fingerprint == fingerprint
                            && p.paired_at_ms == paired_at_ms
                            && p.matches(p)
                    })
                    .ok_or(STALE)?;
                let current = self.journal.grants.iter().find(|g| g.peer.matches(peer));
                if current.map(|g| &g.id) != previous.as_ref() {
                    return Err(STALE.into());
                }
                let pending = self
                    .pending
                    .iter()
                    .find(|p| p.peer.matches(peer) && p.grant_id.is_none());
                if pending.map(|p| &p.request_id) != request_id.as_ref()
                    || pending.is_some_and(|p| level > p.level)
                {
                    return Err(REQUEST_GONE.into());
                }
                let root = self.root()?;
                let scope = match picked {
                    Some(path) => root.subdirectory(path)?,
                    None => root.clone(),
                };
                let at = now();
                let new_grant = Grant {
                    id: token()?,
                    peer: peer.clone(),
                    shared_root: root.id().clone(),
                    root: scope.id().clone(),
                    level,
                    lifetime,
                    issued_at_ms: at,
                    expires_at_ms: (lifetime == Lifetime::Hour)
                        .then_some(at.saturating_add(3_600_000)),
                };
                if let Some(old) = previous {
                    self.revoke(&old, Outcome::Revoked)?;
                }
                if let Some(id) = request_id {
                    self.pending.retain(|p| p.request_id != id);
                    self.record(
                        peer,
                        Operation::Request,
                        Outcome::Allowed,
                        Some(level),
                        None,
                    )?;
                }
                // The local user explicitly allowed this device. A cooldown
                // from replacing its old grant must not block a new PTY request.
                self.cooldowns.remove(&peer.device_id);
                self.journal.grants.push(new_grant);
                self.record(
                    peer,
                    Operation::Grant,
                    Outcome::Allowed,
                    Some(level),
                    Some(&scope.root_label()),
                )
            }
        }
    }

    pub(super) fn locked(&self, peer: &Peer) -> Response {
        let pending = self
            .pending
            .iter()
            .find(|r| r.peer.matches(peer) && r.grant_id.is_none())
            .map(Pending::receipt);
        let retry_after_ms = self
            .cooldowns
            .get(&peer.device_id)
            .copied()
            .unwrap_or_default()
            .saturating_sub(now());
        Response::Locked {
            pending,
            retry_after_ms,
        }
    }

    pub(super) fn request(
        &mut self,
        peer: &Peer,
        level: AccessLevel,
        reason: String,
        grant_id: Option<String>,
    ) -> Result<Response, String> {
        if reason.chars().count() > 120
            || reason.chars().any(|c| {
                c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
            })
        {
            return Err("申请说明不能超过 120 个字符".into());
        }
        if let Some(current) = self.pending.iter().find(|p| p.peer.matches(peer)) {
            if current.grant_id == grant_id
                && current.level == level
                && current.reason == reason.trim()
            {
                return Ok(Response::Pending(current.receipt()));
            }
            return Err(THROTTLED.into());
        }
        if self.cooldowns.contains_key(&peer.device_id) || self.pending.len() >= 16 {
            return Err(THROTTLED.into());
        }
        let r = Pending {
            request_id: token()?,
            expires_at_ms: now().saturating_add(PENDING_MS),
            level,
            reason: reason.trim().to_owned(),
            grant_id,
            peer: peer.clone(),
            device_id: peer.device_id.clone(),
            name: peer.name.clone(),
            fingerprint: peer.fingerprint.clone(),
            paired_at_ms: peer.paired_at_ms,
        };
        self.record(peer, r.operation(), Outcome::Pending, Some(level), None)?;
        let receipt = r.receipt();
        self.pending.push(r);
        Ok(Response::Pending(receipt))
    }

    pub(super) fn cancel(&mut self, peer: &Peer, id: &str) -> Result<Response, String> {
        if self
            .pending
            .iter()
            .any(|p| p.request_id == id && p.peer.matches(peer))
        {
            self.reject(id, Outcome::Cancelled)?;
        } else {
            self.cancel_terminal_request(peer, id)?;
        }
        Ok(Response::Ack)
    }

    fn reject(&mut self, id: &str, why: Outcome) -> Result<(), String> {
        let index = self
            .pending
            .iter()
            .position(|p| p.request_id == id)
            .ok_or(REQUEST_GONE)?;
        let request = self.pending.remove(index);
        self.cooldowns
            .insert(request.device_id.clone(), now().saturating_add(COOLDOWN_MS));
        self.record(
            &request.peer,
            request.operation(),
            why,
            Some(request.level),
            None,
        )
    }

    pub(super) fn reject_matching(&mut self, filter: impl Fn(&Pending) -> bool, why: Outcome) {
        let ids: Vec<_> = self
            .pending
            .iter()
            .filter(|r| filter(r))
            .map(|r| r.request_id.clone())
            .collect();
        for id in ids {
            let _ = self.reject(&id, why);
        }
    }

    pub(super) fn revoke(&mut self, id: &str, why: Outcome) -> Result<(), String> {
        let index = self
            .journal
            .grants
            .iter()
            .position(|g| g.id == id)
            .ok_or(STALE)?;
        let grant = self.journal.grants.remove(index);
        self.activity.remove(id);
        self.close_grant_terminals(id);
        self.drop_grant_uploads(&grant);
        self.cooldowns.insert(
            grant.peer.device_id.clone(),
            now().saturating_add(COOLDOWN_MS),
        );
        self.record(&grant.peer, Operation::Revoke, why, Some(grant.level), None)
    }

    pub(super) fn revoke_all(&mut self) {
        self.stop_all_terminals();
        self.reject_matching(|_| true, Outcome::Revoked);
        while let Some(id) = self.journal.grants.last().map(|g| g.id.clone()) {
            let _ = self.revoke(&id, Outcome::Revoked);
        }
    }
}
