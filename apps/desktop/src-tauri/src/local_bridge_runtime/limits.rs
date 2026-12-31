//! Connection concurrency cap and sliding-window rate limits for Local Bridge.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

pub(crate) const MAX_LOCAL_BRIDGE_CONNECTIONS: usize = 16;
pub(crate) const RATE_LIMIT_WINDOW_MS: u64 = 60_000;
pub(crate) const MAX_REGISTRATIONS_PER_WINDOW: usize = 5;
pub(crate) const MAX_AUTH_FAILURES_PER_WINDOW: usize = 10;

/// RAII concurrency guard; releasing drops the active connection count.
pub(crate) struct ConnectionPermit {
    counter: Arc<AtomicUsize>,
}

impl ConnectionPermit {
    pub(crate) fn try_acquire(counter: &Arc<AtomicUsize>) -> Option<Self> {
        let mut current = counter.load(Ordering::Acquire);
        loop {
            if current >= MAX_LOCAL_BRIDGE_CONNECTIONS {
                return None;
            }
            match counter.compare_exchange_weak(
                current,
                current + 1,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => {
                    return Some(Self {
                        counter: counter.clone(),
                    });
                }
                Err(observed) => current = observed,
            }
        }
    }
}

impl Drop for ConnectionPermit {
    fn drop(&mut self) {
        self.counter.fetch_sub(1, Ordering::AcqRel);
    }
}

#[derive(Debug, Default)]
pub(crate) struct LocalBridgeRateLimiter {
    registrations: VecDeque<u64>,
    auth_failures: VecDeque<u64>,
}

impl LocalBridgeRateLimiter {
    /// Checks and records an `app.register` attempt. Returns `false` if throttled.
    pub(crate) fn allow_registration(&mut self, now_ms: u64) -> bool {
        prune_window(&mut self.registrations, now_ms);
        if self.registrations.len() >= MAX_REGISTRATIONS_PER_WINDOW {
            return false;
        }
        self.registrations.push_back(now_ms);
        true
    }

    /// Returns `true` if recent authentication failures have saturated the window.
    pub(crate) fn auth_failures_throttled(&mut self, now_ms: u64) -> bool {
        prune_window(&mut self.auth_failures, now_ms);
        self.auth_failures.len() >= MAX_AUTH_FAILURES_PER_WINDOW
    }

    /// Records a failed authentication attempt on `/bridge/apps`.
    pub(crate) fn record_auth_failure(&mut self, now_ms: u64) {
        prune_window(&mut self.auth_failures, now_ms);
        self.auth_failures.push_back(now_ms);
    }
}

fn prune_window(entries: &mut VecDeque<u64>, now_ms: u64) {
    let cutoff = now_ms.saturating_sub(RATE_LIMIT_WINDOW_MS);
    while entries.front().is_some_and(|&ts| ts <= cutoff) {
        entries.pop_front();
    }
}
