//! Local-only grants and bounded audit trail. Neither type is a network response.
//! Session grants, pending requests, reasons and terminal data are never persisted.
use super::{atomic_write, exclusive, root, RootId};
use nekolattice_protocol::workspace::AccessLevel;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

const SCHEMA: u16 = 1;
const CAP: usize = 500;
const MAX_BYTES: u64 = 8 * 1024 * 1024;
const STORE_ERROR: &str = "无法保存远程访问记录，已暂停访问";
const LOAD_ERROR: &str = "无法读取远程访问记录，已暂停访问";
const STORE: &str = "workspace-access.json";
const RECOVERY: &str = "workspace-access.revoked.json";
static NEXT: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Peer {
    pub device_id: String,
    pub name: String,
    pub public_key: String,
    pub fingerprint: String,
    pub paired_at_ms: u64,
}

impl Peer {
    /// A rename is not a new identity. A fresh pairing, even with the same key, is.
    pub fn matches(&self, current: &Self) -> bool {
        !self.public_key.is_empty()
            && !self.fingerprint.is_empty()
            && self.device_id == current.device_id
            && self.public_key == current.public_key
            && self.fingerprint == current.fingerprint
            && self.paired_at_ms == current.paired_at_ms
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Lifetime {
    Session,
    Hour,
    Standing,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Grant {
    pub peer: Peer,
    pub id: String,
    pub shared_root: RootId,
    pub root: RootId,
    pub level: AccessLevel,
    pub lifetime: Lifetime,
    pub issued_at_ms: u64,
    pub expires_at_ms: Option<u64>,
}

impl Grant {
    pub fn valid_at(&self, now: u64) -> bool {
        self.issued_at_ms <= now
            && match (self.lifetime, self.expires_at_ms) {
                (Lifetime::Hour, Some(end)) => {
                    now < end && end <= self.issued_at_ms.saturating_add(3_600_000)
                }
                (Lifetime::Standing | Lifetime::Session, None) => true,
                _ => false,
            }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Operation {
    Grant,
    Revoke,
    Request,
    List,
    Read,
    Save,
    Upload,
    CreateDirectory,
    Rename,
    Delete,
    TerminalRequest,
    TerminalStart,
    TerminalEnd,
    Access,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    Allowed,
    Denied,
    Pending,
    Expired,
    Cancelled,
    Conflict,
    Failed,
    Revoked,
    Disconnected,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Audit {
    pub at_ms: u64,
    pub device_id: String,
    pub name: String,
    pub fingerprint: String,
    pub operation: Operation,
    pub outcome: Outcome,
    pub level: Option<AccessLevel>,
    pub path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous_path: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Snapshot {
    schema: u16,
    owner: String,
    grants: Vec<Grant>,
    audit: VecDeque<Audit>,
}

#[derive(Default)]
pub struct Journal {
    dir: Option<PathBuf>,
    owner: String,
    pub grants: Vec<Grant>,
    audit: VecDeque<Audit>,
    error: Option<String>,
}

impl Journal {
    pub fn open(dir: &Path, owner: String) -> Result<Self, String> {
        let dir = fs::canonicalize(dir).map_err(|_| LOAD_ERROR)?;
        let mut journal = Self {
            dir: Some(dir.clone()),
            owner,
            ..Self::default()
        };
        // If an atomic save failed (including ENOSPC), the previous snapshot
        // may still list revoked devices. Only recover the audit in that case.
        let recovery = dir.join(RECOVERY);
        let recovering = match fs::symlink_metadata(&recovery) {
            Ok(_) => true,
            Err(e) if e.kind() == io::ErrorKind::NotFound => false,
            Err(_) => return Err(LOAD_ERROR.into()),
        };
        let path = if recovering {
            recovery.clone()
        } else {
            dir.join(STORE)
        };
        match fs::symlink_metadata(&path) {
            Err(e) if !recovering && e.kind() == io::ErrorKind::NotFound => return Ok(journal),
            Ok(metadata)
                if metadata.len() <= MAX_BYTES && !exclusive::is_reparse_point(&metadata) => {}
            _ => return Err(LOAD_ERROR.into()),
        }
        let input = exclusive::regular_reader(&path).map_err(|_| LOAD_ERROR)?;
        root::single_link(&input).map_err(|_| LOAD_ERROR)?;
        let saved: Snapshot =
            serde_json::from_reader(input.take(MAX_BYTES + 1)).map_err(|_| LOAD_ERROR)?;
        if saved.schema != SCHEMA
            || saved.audit.len() > CAP
            || saved
                .grants
                .iter()
                .any(|g| g.lifetime == Lifetime::Session || g.id.is_empty())
        {
            return Err(LOAD_ERROR.into());
        }
        let same_owner = saved.owner == journal.owner;
        if same_owner {
            journal.audit = saved.audit;
            if !recovering {
                journal.grants = saved.grants;
            }
        }
        if !same_owner || recovering {
            journal.persist()?;
            if recovering {
                fs::remove_file(recovery).map_err(|_| STORE_ERROR)?;
                atomic_write::sync_directory(&dir);
            }
        }
        Ok(journal)
    }

    pub fn blocked(reason: String) -> Self {
        Self {
            error: Some(reason),
            ..Self::default()
        }
    }

    pub fn dir(&self) -> Option<&Path> {
        self.dir.as_deref()
    }
    pub fn check(&self) -> Result<(), String> {
        self.error.clone().map_or(Ok(()), Err)
    }

    pub fn entries(&self) -> &VecDeque<Audit> {
        &self.audit
    }

    pub fn clear(&mut self) -> Result<(), String> {
        let previous = std::mem::take(&mut self.audit);
        if let Err(error) = self.persist() {
            self.audit = previous;
            return Err(error);
        }
        Ok(())
    }

    pub fn record(&mut self, entry: Audit) -> Result<(), String> {
        if self.audit.len() >= CAP {
            self.audit.pop_back();
        }
        self.audit.push_front(entry);
        self.persist()
    }

    /// A persistence failure never turns an unrecorded change into a live grant.
    pub fn persist(&mut self) -> Result<(), String> {
        self.check()?;
        let Some(dir) = &self.dir else { return Ok(()) };
        let saved = Snapshot {
            schema: SCHEMA,
            owner: self.owner.clone(),
            grants: self
                .grants
                .iter()
                .filter(|g| g.lifetime != Lifetime::Session)
                .cloned()
                .collect(),
            audit: self.audit.clone(),
        };
        if write_snapshot(dir, &saved).is_err() {
            // A rename within this directory normally still works when there
            // isn't room for another snapshot. Never overwrite recovery data.
            if exclusive::rename_new(&dir.join(STORE), &dir.join(RECOVERY)).is_ok() {
                atomic_write::sync_directory(dir);
            }
            self.grants.clear();
            self.error = Some(STORE_ERROR.into());
            return Err(STORE_ERROR.into());
        }
        Ok(())
    }
}

fn write_snapshot(dir: &Path, snapshot: &Snapshot) -> io::Result<()> {
    let data = serde_json::to_vec(snapshot)?;
    if data.len() as u64 > MAX_BYTES {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let path = dir.join(STORE);
    let seq = NEXT.fetch_add(1, Ordering::Relaxed);
    let tmp = dir.join(format!(".workspace-{}-{seq}.tmp", std::process::id()));
    let mut file = exclusive::create_private(&tmp)?;
    let result = (|| {
        file.write_all(&data)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&tmp, path)?;
        atomic_write::sync_directory(dir);
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}
