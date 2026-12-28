//! Desktop-only index of interrupted receives. It lives outside the inbox, uses
//! a separate policy per folder and grants no deletion by arbitrary renderer path.
use crate::atomic_file::replace_private_file;
use nekolattice_storage::partial::{Interruption, PartialProof};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const MAX_RECORDS: usize = 256;
const DAY: u64 = 86_400_000;
const FAILED: &str = "无法更新续传清理记录";
pub(crate) const BUSY: &str = "收件或清理正在进行，请稍后再试";
static INDEX_LOCK: Mutex<()> = Mutex::new(());

#[derive(Clone, Deserialize, Serialize)]
struct Entry {
    id: String,
    interrupted_ms: u64,
    proof: PartialProof,
}

#[derive(Serialize, Deserialize, Default)]
struct Index {
    days: u8,
    entries: Vec<Entry>,
}

#[derive(Serialize)]
pub(crate) struct Review {
    scope: String,
    days: u8,
    items: Vec<Item>,
}

#[derive(Serialize)]
struct Item {
    id: String,
    path: String,
    bytes: u64,
}

pub(crate) struct Cleanup {
    root: PathBuf,
    scope: String,
    ledger: PathBuf,
}

enum Selection<'a> {
    Review(&'a [String]),
    Expired(u64),
}

impl Selection<'_> {
    fn includes(&self, days: u8, entry: &Entry) -> bool {
        match self {
            Self::Review(ids) => ids.contains(&entry.id),
            Self::Expired(now) => {
                matches!(days, 7 | 30)
                    && now.saturating_sub(entry.interrupted_ms) >= u64::from(days) * DAY
            }
        }
    }
}

impl Cleanup {
    pub fn new(config: &Path, root: &Path) -> Result<Self, String> {
        let key = root.to_str().ok_or(FAILED)?;
        if !root.is_absolute() {
            return Err(FAILED.into());
        }
        let scope = hex::encode(Sha256::digest(key.as_bytes()));
        let ledger = config.join(format!("resume-cleanup-v1-{scope}.json"));
        Ok(Self {
            root: root.to_owned(),
            scope,
            ledger,
        })
    }

    fn read(&self) -> Result<Index, String> {
        match fs::read(&self.ledger) {
            Ok(bytes) => {
                let data: Index = serde_json::from_slice(&bytes).map_err(|_| FAILED)?;
                if !matches!(data.days, 0 | 7 | 30) || data.entries.len() > MAX_RECORDS {
                    return Err(FAILED.into());
                }
                Ok(data)
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Index::default()),
            Err(_) => Err(FAILED.into()),
        }
    }

    fn save(&self, data: &Index) -> Result<(), String> {
        let bytes = serde_json::to_vec(data).map_err(|_| FAILED)?;
        replace_private_file(&self.ledger, &bytes).map_err(|_| FAILED.into())
    }

    pub fn record(&self, event: Interruption, now: u64) -> Result<(), String> {
        let _guard = INDEX_LOCK.lock().map_err(|_| FAILED)?;
        let mut data = self.read()?;
        let Interruption { proof, previous } = event;
        if !proof.is_current(&self.root) {
            return Ok(());
        }
        if let Some(prior) = previous {
            // A resumed prefix from outside this installation is not ours to clean.
            if !data.entries.iter().any(|entry| entry.proof == prior) {
                return Ok(());
            }
        }
        data.entries
            .retain(|entry| entry.proof.manifest_path != proof.manifest_path);
        let mut token = [0; 16];
        getrandom::fill(&mut token).map_err(|_| FAILED)?;
        data.entries.insert(
            0,
            Entry {
                id: hex::encode(token),
                interrupted_ms: now,
                proof,
            },
        );
        data.entries.truncate(MAX_RECORDS);
        self.save(&data)
    }

    pub fn review(&self) -> Result<Review, String> {
        let data = self.read()?;
        let items = data
            .entries
            .into_iter()
            .filter(|e| e.proof.is_current(&self.root))
            .map(|entry| Item {
                id: entry.id,
                path: entry.proof.manifest_path,
                bytes: entry.proof.bytes,
            })
            .collect();
        Ok(Review {
            scope: self.scope.clone(),
            days: data.days,
            items,
        })
    }

    pub fn set_days(&self, scope: &str, days: u8) -> Result<(), String> {
        if scope != self.scope || !matches!(days, 0 | 7 | 30) {
            return Err(FAILED.into());
        }
        let _guard = INDEX_LOCK.lock().map_err(|_| FAILED)?;
        let mut data = self.read()?;
        data.days = days;
        self.save(&data)
    }

    pub fn clear<G>(
        &self,
        scope: &str,
        ids: &[String],
        idle: impl Fn() -> Option<G>,
    ) -> Result<usize, String> {
        if scope != self.scope || ids.is_empty() || ids.len() > MAX_RECORDS {
            return Err(FAILED.into());
        }
        self.clean(Selection::Review(ids), idle)
    }

    pub fn expire<G>(&self, now: u64, idle: impl Fn() -> Option<G>) -> Result<usize, String> {
        self.clean(Selection::Expired(now), idle)
    }

    fn clean<G>(
        &self,
        selection: Selection<'_>,
        idle: impl Fn() -> Option<G>,
    ) -> Result<usize, String> {
        let snapshot = self.read()?;
        let mut removed = 0;
        for entry in snapshot.entries {
            if !selection.includes(snapshot.days, &entry) {
                continue;
            }
            if idle().is_none() {
                if removed == 0 {
                    return Err(BUSY.into());
                }
                break;
            }
            let Some(file) = entry.proof.verify(&self.root) else {
                continue;
            };
            // Hold the same lock as the receiver only while publishing the removal.
            // The potentially long checksum pass above never blocks an incoming offer.
            let Some(_idle) = idle() else {
                if removed == 0 {
                    return Err(BUSY.into());
                }
                break;
            };
            let _guard = INDEX_LOCK.lock().map_err(|_| FAILED)?;
            let mut data = self.read()?;
            if !selection.includes(data.days, &entry)
                || !data
                    .entries
                    .iter()
                    .any(|current| current.id == entry.id && current.proof == entry.proof)
            {
                continue;
            }
            let nonce = getrandom::u64().map_err(|_| FAILED)?;
            if file.remove(nonce).map_err(|_| FAILED)? {
                removed += 1;
                data.entries.retain(|current| current.id != entry.id);
                self.save(&data)?;
            }
        }
        Ok(removed)
    }
}

#[cfg(test)]
mod tests;
