//! Only the target can turn a pending request into a PTY. Polling is a
//! heartbeat, not activity: it cannot keep an abandoned shell alive forever.
use super::*;
use sandbox::{Pty, CLOSED, UNAVAILABLE};
use serde::Serialize;
use std::time::{Duration, Instant};

const IDLE: Duration = Duration::from_secs(300);
const MAX_AGE: Duration = Duration::from_secs(1800);
const HEARTBEAT: Duration = Duration::from_secs(20);
const BUSY: &str = "隔离终端正在使用中";

pub(super) struct Session {
    id: String,
    grant_id: String,
    request_id: String,
    peer: Peer,
    pty: Option<Pty>,
    started: Instant,
    started_at_ms: u64,
    last_input: Instant,
    last_poll: Instant,
    claimed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SessionView {
    pub session_id: String,
    pub device_id: String,
    pub name: String,
    pub fingerprint: String,
    pub started_at_ms: u64,
    pub ready: bool,
}

impl Session {
    pub(super) fn view(&self) -> SessionView {
        SessionView {
            session_id: self.id.clone(),
            device_id: self.peer.device_id.clone(),
            name: self.peer.name.clone(),
            fingerprint: self.peer.fingerprint.clone(),
            started_at_ms: self.started_at_ms,
            ready: self.claimed && self.pty.as_ref().is_some_and(|pty| pty.state().ready),
        }
    }

    fn expired(&self) -> Option<Outcome> {
        if self.started.elapsed() >= MAX_AGE || self.last_input.elapsed() >= IDLE {
            return Some(Outcome::Expired);
        }
        if self.last_poll.elapsed() >= HEARTBEAT {
            return Some(Outcome::Disconnected);
        }
        None
    }
}

impl RemoteAccessRuntime {
    pub(super) fn approve_terminal(&mut self, request: &str, grant: &str) -> Result<(), String> {
        if !self.terminal_enabled {
            return Err(TERMINAL_DISABLED_MESSAGE.into());
        }
        if !self.sessions.is_empty() {
            return Err(BUSY.into());
        }
        let index = self
            .pending
            .iter()
            .position(|p| p.request_id == request && p.grant_id.as_deref() == Some(grant))
            .ok_or(REQUEST_GONE)?;
        let approval = self.pending.remove(index);
        let g = self
            .journal
            .grants
            .iter()
            .find(|g| g.id == grant && g.peer.matches(&approval.peer))
            .ok_or(REVOKED)?;
        self.scope(g)?;
        let id = token()?;
        self.record(
            &approval.peer,
            Operation::TerminalRequest,
            Outcome::Allowed,
            None,
            None,
        )?;
        // A controller that already navigated away must not launch a container.
        // Reserve the one-time ticket now and create the PTY only on first claim.
        let now_mono = Instant::now();
        self.sessions.push(Session {
            id,
            peer: approval.peer,
            grant_id: grant.into(),
            request_id: request.into(),
            pty: None,
            started_at_ms: now(),
            started: now_mono,
            last_input: now_mono,
            last_poll: now_mono,
            claimed: false,
        });
        Ok(())
    }

    pub(super) fn terminal(
        &mut self,
        peer: &Peer,
        grant: &Grant,
        request: Request,
    ) -> Result<Response, String> {
        if !self.terminal_enabled {
            self.record(
                peer,
                Operation::TerminalRequest,
                Outcome::Denied,
                None,
                None,
            )?;
            return Err(TERMINAL_DISABLED_MESSAGE.into());
        }
        let session = self
            .sessions
            .iter_mut()
            .find(|s| s.peer.matches(peer) && s.grant_id == grant.id);
        match request {
            Request::StartTerminal { session_id, cwd } => {
                // The container always starts in an empty private /workspace.
                if !session_id.is_empty() || cwd != "." {
                    return Err(DENIED.into());
                }
                if !self.sessions.is_empty() {
                    return Err(BUSY.into());
                }
                self.request(peer, grant.level, String::new(), Some(grant.id.clone()))
            }
            Request::ClaimTerminal { request_id } => {
                if let Some(r) = self.pending.iter().find(|r| {
                    r.request_id == request_id
                        && r.peer.matches(peer)
                        && r.grant_id.as_ref() == Some(&grant.id)
                }) {
                    return Ok(Response::Pending(r.receipt()));
                }
                let s = session
                    .filter(|s| s.request_id == request_id)
                    .ok_or(REQUEST_GONE)?;
                let id = s.id.clone();
                if s.pty.is_none() {
                    match Pty::launch() {
                        Ok(pty) => s.pty = Some(pty),
                        Err(e) => {
                            self.end_terminal(&id, Outcome::Failed)?;
                            return Err(e.into());
                        }
                    }
                }
                let (ready, failed) = {
                    let v = s.pty.as_ref().ok_or(CLOSED)?.state();
                    (v.ready, v.failed || v.exited)
                };
                if failed {
                    self.end_terminal(&id, Outcome::Failed)?;
                    return Err(UNAVAILABLE.into());
                }
                if !ready {
                    return Ok(Response::Pending(
                        nekolattice_protocol::workspace::RequestReceipt {
                            request_id,
                            expires_at_ms: s.started_at_ms + HEARTBEAT.as_millis() as u64,
                        },
                    ));
                }
                let first = !s.claimed;
                s.claimed = true;
                s.last_poll = Instant::now();
                if first {
                    self.record(peer, Operation::TerminalStart, Outcome::Allowed, None, None)?;
                }
                Ok(Response::TerminalStarted {
                    session_id: id,
                    cwd: "/workspace".into(),
                    shell_label: "Alpine · sh".into(),
                })
            }
            Request::TerminalInput { session_id, bytes } => {
                let s = session
                    .filter(|s| s.claimed && s.id == session_id)
                    .ok_or(CLOSED)?;
                s.pty.as_ref().ok_or(CLOSED)?.input(bytes)?;
                s.last_input = Instant::now();
                Ok(Response::Ack)
            }
            Request::ResizeTerminal {
                session_id,
                cols,
                rows,
            } => {
                let s = session
                    .filter(|s| s.claimed && s.id == session_id)
                    .ok_or(CLOSED)?;
                s.pty.as_ref().ok_or(CLOSED)?.resize(cols, rows)?;
                Ok(Response::Ack)
            }
            Request::PollTerminal {
                session_id,
                max_chunks,
            } => {
                let s = session
                    .filter(|s| s.claimed && s.id == session_id)
                    .ok_or(CLOSED)?;
                s.last_poll = Instant::now();
                let (chunks, dropped_bytes, exited) =
                    s.pty.as_ref().ok_or(CLOSED)?.state().drain(max_chunks);
                if exited {
                    self.end_terminal(&session_id, Outcome::Disconnected)?;
                }
                Ok(Response::TerminalOutput {
                    session_id,
                    chunks,
                    dropped_bytes,
                    exited,
                    exit_code: None,
                })
            }
            Request::CloseTerminal { session_id } => {
                session
                    .filter(|s| s.claimed && s.id == session_id)
                    .ok_or(CLOSED)?;
                self.end_terminal(&session_id, Outcome::Disconnected)?;
                Ok(Response::Ack)
            }
            _ => Err(DENIED.into()),
        }
    }

    pub(super) fn cancel_terminal_request(&mut self, peer: &Peer, id: &str) -> Result<(), String> {
        let session = self
            .sessions
            .iter()
            .find(|s| s.request_id == id && s.peer.matches(peer))
            .ok_or(REQUEST_GONE)?;
        self.end_terminal(&session.id.clone(), Outcome::Cancelled)
    }

    pub(super) fn end_terminal(&mut self, id: &str, why: Outcome) -> Result<(), String> {
        let index = self
            .sessions
            .iter()
            .position(|s| s.id == id)
            .ok_or(CLOSED)?;
        let session = self.sessions.remove(index);
        drop(session.pty);
        if why != Outcome::Revoked {
            self.cooldowns
                .insert(session.peer.device_id.clone(), now().saturating_add(5_000));
        }
        self.record(
            &session.peer,
            if session.claimed {
                Operation::TerminalEnd
            } else {
                Operation::TerminalStart
            },
            why,
            None,
            None,
        )
    }

    pub(super) fn close_grant_terminals(&mut self, id: &str) {
        self.reject_matching(|p| p.grant_id.as_deref() == Some(id), Outcome::Revoked);
        if let Some(s) = self.sessions.iter().find(|s| s.grant_id == id) {
            let _ = self.end_terminal(&s.id.clone(), Outcome::Revoked);
        }
    }

    pub(super) fn stop_all_terminals(&mut self) {
        self.reject_matching(|p| p.grant_id.is_some(), Outcome::Revoked);
        while let Some(s) = self.sessions.last() {
            let _ = self.end_terminal(&s.id.clone(), Outcome::Revoked);
        }
    }

    pub(super) fn prune_terminals(&mut self) {
        if let Some(s) = self.sessions.first() {
            if let Some(outcome) = s.expired() {
                let _ = self.end_terminal(&s.id.clone(), outcome);
            }
        }
    }
}
