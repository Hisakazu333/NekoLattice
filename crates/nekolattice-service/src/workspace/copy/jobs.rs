//! Per-process workspace tasks. The worker keeps the selected file, the grant
//! and both hash states. Webviews only see the display data and an opaque ID.
use super::super::now;
use serde::{Deserialize, Serialize};
use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

const MAX_LIVE: usize = 8;
const MAX_RECENT: usize = 16;
// Leave time for cleanup before the target discards inactive staging areas.
const WAIT_LIMIT: Duration = Duration::from_secs(10 * 60);
pub(super) const CANCELLED: &str = "传输已取消";
pub(super) const EXPIRED: &str = "传输等待超时，请重新选择文件";

#[derive(Default)]
pub struct CopyJobs {
    items: Mutex<Vec<Item>>,
    changed: Condvar,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CopyControl {
    Pause,
    Resume,
    Cancel,
    Dismiss,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CopyState {
    Running,
    Reconnecting,
    Paused,
    Cancelling,
    Completed,
    Failed,
    Cancelled,
}

impl CopyState {
    fn terminal(self) -> bool {
        matches!(self, Self::Completed | Self::Cancelled | Self::Failed)
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct CopyStatus {
    pub id: String,
    pub device_id: String,
    pub device_name: String,
    pub grant_id: String,
    pub root_label: String,
    pub upload: bool,
    pub state: CopyState,
    pub phase: &'static str,
    pub name: String,
    pub bytes: u64,
    pub total: u64,
    pub wait_until_ms: Option<u64>,
    pub error: Option<String>,
}

struct Item {
    status: CopyStatus,
    retry_after: Option<Instant>,
    deadline: Option<Instant>,
    remove_after: Option<Instant>,
    attempt: u32,
    generation: u64,
}

impl Item {
    fn begin_wait(&mut self) {
        self.generation = self.generation.wrapping_add(1);
        if self.deadline.is_none() {
            self.deadline = Some(Instant::now() + WAIT_LIMIT);
            self.status.wait_until_ms = Some(now() + WAIT_LIMIT.as_millis() as u64);
        }
    }

    fn reset_wait(&mut self) {
        self.retry_after = None;
        self.deadline = None;
        self.status.wait_until_ms = None;
        self.attempt = 0;
    }
}

pub struct CopyJob<'a> {
    jobs: &'a CopyJobs,
    id: String,
    finished: bool,
}

impl CopyJobs {
    fn lock(&self) -> Result<MutexGuard<'_, Vec<Item>>, String> {
        self.items.lock().map_err(|e| e.to_string())
    }

    fn prune(items: &mut Vec<Item>) {
        let at = Instant::now();
        items.retain(|item| item.remove_after.is_none_or(|end| end > at));
        while items.len() >= MAX_LIVE + MAX_RECENT {
            let Some(i) = items.iter().position(|item| item.status.state.terminal()) else {
                break;
            };
            items.remove(i);
        }
    }

    pub fn start(&self, id: String) -> Result<CopyJob<'_>, String> {
        let mut items = self.lock()?;
        Self::prune(&mut items);
        // Never allow stacked native pickers. Previously chosen tasks may keep running.
        if id.is_empty()
            || id.len() > 128
            || items.iter().any(|i| {
                i.status.id == id || i.status.phase == "pick" && !i.status.state.terminal()
            })
        {
            return Err("工作区已有文件正在传输".into());
        }
        if items.iter().filter(|i| !i.status.state.terminal()).count() >= MAX_LIVE {
            return Err("工作区传输已满，请先完成或取消一项任务".into());
        }
        items.push(Item {
            status: CopyStatus {
                id: id.clone(),
                device_id: String::new(),
                device_name: String::new(),
                grant_id: String::new(),
                root_label: String::new(),
                upload: false,
                state: CopyState::Running,
                phase: "pick",
                name: String::new(),
                bytes: 0,
                total: 0,
                wait_until_ms: None,
                error: None,
            },
            attempt: 0,
            generation: 0,
            deadline: None,
            retry_after: None,
            remove_after: None,
        });
        Ok(CopyJob {
            jobs: self,
            id,
            finished: false,
        })
    }

    pub fn list(&self) -> Result<Vec<CopyStatus>, String> {
        let mut items = self.lock()?;
        Self::prune(&mut items);
        Ok(items.iter().map(|i| i.status.clone()).collect())
    }

    pub fn control(&self, id: &str, action: CopyControl) -> bool {
        let Ok(mut items) = self.lock() else {
            return false;
        };
        let Some(index) = items.iter().position(|i| i.status.id == id) else {
            return false;
        };
        let item = &mut items[index];
        let state = item.status.state;
        if state.terminal() {
            if action != CopyControl::Dismiss {
                return false;
            }
            items.remove(index);
            return true;
        }
        // Once publication begins, an acknowledgement may be in flight.
        // A retry can wake the query, but cancellation cannot undo a rename.
        if item.status.phase == "pick"
            || state == CopyState::Cancelling
            || (item.status.phase == "publish" && action != CopyControl::Resume)
        {
            return false;
        }
        match action {
            CopyControl::Cancel => item.status.state = CopyState::Cancelling,
            CopyControl::Pause if state != CopyState::Paused => {
                item.begin_wait();
                item.status.state = CopyState::Paused;
                item.retry_after = None;
            }
            CopyControl::Resume if matches!(state, CopyState::Paused | CopyState::Reconnecting) => {
                item.status.state = CopyState::Running;
                item.retry_after = None;
            }
            _ => return false,
        }
        self.changed.notify_all();
        true
    }

    #[cfg(test)]
    pub(super) fn cancel(&self, id: &str) -> bool {
        self.control(id, CopyControl::Cancel)
    }

    #[cfg(test)]
    pub(super) fn status(&self, id: &str) -> Option<CopyStatus> {
        self.list().unwrap().into_iter().find(|s| s.id == id)
    }
}

impl CopyJob<'_> {
    fn item<'a>(&self, items: &'a mut [Item]) -> Result<&'a mut Item, String> {
        items
            .iter_mut()
            .find(|i| i.status.id == self.id)
            .ok_or_else(|| CANCELLED.into())
    }

    pub fn describe(
        &self,
        peer: &super::super::Peer,
        grant_id: String,
        root_label: String,
        upload: bool,
    ) -> Result<(), String> {
        let mut items = self.jobs.lock()?;
        let status = &mut self.item(&mut items)?.status;
        status.device_id.clone_from(&peer.device_id);
        status.device_name.clone_from(&peer.name);
        status.grant_id = grant_id;
        status.root_label = root_label;
        status.upload = upload;
        Ok(())
    }

    pub fn status(&self) -> Result<CopyStatus, String> {
        let mut items = self.jobs.lock()?;
        Ok(self.item(&mut items)?.status.clone())
    }

    /// Sleep without holding either the workspace or task lock. A click wakes
    /// this specific job and every other waiter re-checks its own condition.
    fn gate(&self) -> Result<MutexGuard<'_, Vec<Item>>, String> {
        let mut guard = self.jobs.lock()?;
        loop {
            let item = self.item(&mut guard)?;
            if item.status.state == CopyState::Cancelling {
                return Err(CANCELLED.into());
            }
            let Some(end) = item.deadline else {
                return Ok(guard);
            };
            let at = Instant::now();
            if at >= end {
                return Err(EXPIRED.into());
            }
            let wake = match item.status.state {
                CopyState::Paused => end,
                CopyState::Reconnecting if item.retry_after.is_some_and(|retry| retry > at) => {
                    item.retry_after.unwrap_or(end).min(end)
                }
                _ => {
                    item.status.state = CopyState::Running;
                    return Ok(guard);
                }
            };
            guard = self
                .jobs
                .changed
                .wait_timeout(guard, wake.saturating_duration_since(at))
                .map_err(|e| e.to_string())?
                .0;
        }
    }

    pub(super) fn check(&self) -> Result<(), String> {
        drop(self.gate()?);
        Ok(())
    }

    pub(super) fn reconnect(&self) -> Result<(), String> {
        let mut items = self.jobs.lock()?;
        let item = self.item(&mut items)?;
        if item.status.state == CopyState::Running {
            item.begin_wait();
            let delay = Duration::from_secs(1 << item.attempt.min(4));
            item.retry_after = Some(Instant::now() + delay);
            item.attempt = item.attempt.saturating_add(1);
            item.status.state = CopyState::Reconnecting;
        }
        drop(items);
        self.check()
    }

    /// Only forward progress ends a retry window. A working status probe alone
    /// cannot keep a broken write alive forever.
    pub(super) fn update(
        &self,
        phase: &'static str,
        name: &str,
        bytes: u64,
        total: u64,
    ) -> Result<(), String> {
        let mut items = self.gate()?;
        let item = self.item(&mut items)?;
        item.reset_wait();
        let status = &mut item.status;
        status.phase = phase;
        status.name = name.into();
        status.bytes = bytes;
        status.total = total;
        Ok(())
    }

    pub(super) fn generation(&self) -> Result<u64, String> {
        let mut items = self.gate()?;
        Ok(self.item(&mut items)?.generation)
    }

    /// Keep pause and cancellation available during the final network probe.
    /// A pause or disconnect invalidates its answer, even if already resumed.
    pub(super) fn begin_publish(&self, generation: u64, size: u64) -> Result<bool, String> {
        let mut items = self.gate()?;
        let item = self.item(&mut items)?;
        if item.generation != generation {
            return Ok(false);
        }
        item.reset_wait();
        item.status.phase = "publish";
        item.status.bytes = size;
        Ok(true)
    }

    pub fn finish(mut self, result: &Result<String, String>) {
        let Ok(mut items) = self.jobs.lock() else {
            return;
        };
        let Ok(item) = self.item(&mut items) else {
            return;
        };
        item.reset_wait();
        let (state, seconds) = match result {
            Ok(_) => (CopyState::Completed, 8),
            Err(e) if e == CANCELLED => (CopyState::Cancelled, 4),
            Err(e) => {
                item.status.error = Some(e.clone());
                (CopyState::Failed, 1800)
            }
        };
        item.status.state = state;
        item.remove_after = Some(Instant::now() + Duration::from_secs(seconds));
        self.finished = true;
    }
}

impl Drop for CopyJob<'_> {
    fn drop(&mut self) {
        // A dismissed terminal row may already have been replaced under
        // the same client ID by the time the completed handle is dropped.
        if self.finished {
            return;
        }
        if let Ok(mut items) = self.jobs.lock() {
            items.retain(|i| i.status.id != self.id || i.status.state.terminal());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expired_backoff_cannot_be_extended_by_a_button_or_a_late_probe() {
        let jobs = CopyJobs::default();
        let job = jobs.start("expiry".into()).unwrap();
        job.update("transfer", "test", 4, 16).unwrap();
        assert!(jobs.control("expiry", CopyControl::Pause));
        {
            let mut items = jobs.lock().unwrap();
            let item = job.item(&mut items).unwrap();
            assert!(item.status.wait_until_ms.is_some());
            item.deadline = Some(Instant::now() - Duration::from_millis(1));
        }
        assert!(jobs.control("expiry", CopyControl::Resume));
        assert_eq!(job.check().unwrap_err(), EXPIRED);
        assert_eq!(job.begin_publish(1, 16).unwrap_err(), EXPIRED);
        job.finish(&Err(EXPIRED.to_string()));
        assert_eq!(jobs.list().unwrap()[0].state, CopyState::Failed);
        assert!(jobs.control("expiry", CopyControl::Dismiss));
        let replacement = jobs.start("expiry".into()).unwrap();
        assert!(jobs.list().unwrap()[0].wait_until_ms.is_none());
        drop(replacement);
        assert!(jobs.list().unwrap().is_empty());
    }
}
