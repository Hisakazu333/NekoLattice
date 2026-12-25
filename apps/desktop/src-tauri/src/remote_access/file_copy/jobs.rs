//! One foreground copy per window. A stale cancel must never stop its successor.
use serde::Serialize;
use std::sync::Mutex;

#[derive(Default)]
pub struct CopyJobs(Mutex<Option<Active>>);

struct Active {
    id: String,
    cancelled: bool,
    status: CopyStatus,
}

#[derive(Clone, Serialize)]
pub struct CopyStatus {
    pub phase: &'static str,
    pub name: String,
    pub bytes: u64,
    pub total: u64,
}

pub struct CopyJob<'a> {
    jobs: &'a CopyJobs,
}

impl CopyJobs {
    pub fn start(&self, id: String) -> Result<CopyJob<'_>, String> {
        let mut active = self.0.lock().map_err(|e| e.to_string())?;
        if active.is_some() || id.is_empty() || id.len() > 128 {
            return Err("工作区已有文件正在传输".into());
        }
        *active = Some(Active {
            id,
            cancelled: false,
            status: CopyStatus {
                phase: "pick",
                name: String::new(),
                bytes: 0,
                total: 0,
            },
        });
        Ok(CopyJob { jobs: self })
    }

    pub fn status(&self, id: &str) -> Option<CopyStatus> {
        let active = self.0.lock().ok()?;
        active
            .as_ref()
            .filter(|a| a.id == id)
            .map(|a| a.status.clone())
    }

    pub fn cancel(&self, id: &str) -> bool {
        let Ok(mut lock) = self.0.lock() else {
            return false;
        };
        let Some(active) = lock.as_mut().filter(|a| a.id == id) else {
            return false;
        };
        // Publication is a single local rename or an in-flight authenticated remote
        // rename. After that point only the real outcome can be reported.
        if active.status.phase == "publish" {
            return false;
        }
        active.cancelled = true;
        true
    }
}

impl CopyJob<'_> {
    pub(super) fn update(
        &self,
        phase: &'static str,
        name: &str,
        bytes: u64,
        total: u64,
    ) -> Result<(), String> {
        let mut lock = self.jobs.0.lock().map_err(|e| e.to_string())?;
        let Some(active) = lock.as_mut().filter(|a| !a.cancelled) else {
            return Err("传输已取消".into());
        };
        active.status = CopyStatus {
            phase,
            name: name.into(),
            bytes,
            total,
        };
        Ok(())
    }
}

impl Drop for CopyJob<'_> {
    fn drop(&mut self) {
        if let Ok(mut active) = self.jobs.0.lock() {
            *active = None;
        }
    }
}
