//! Bounded in-memory cache for the desktop's periodic, read-only bundle listings.
//! Never use cached results to import, prune, publish, or delete a file.
use std::{
    collections::{HashMap, VecDeque},
    fs::{self, Metadata},
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
    time::{Duration, Instant, SystemTime},
};

use nekolattice_core::NekoDropResult;

use super::paths::matches_digest;
use crate::exclusive::is_reparse_point;

#[cfg(windows)]
const WRITE_TIME_RESOLUTION: Duration = Duration::from_secs(2);
const MAX_ENTRIES: usize = 2048;
const MAX_AGE: Duration = Duration::from_secs(60);

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Check {
    Listing,
    Full,
}

#[derive(PartialEq, Eq)]
struct Revision {
    length: u64,
    modified: SystemTime,
    #[cfg(unix)]
    identity: (u64, u64, i64, i64),
    #[cfg(windows)]
    created: u64,
}

impl Revision {
    fn read(metadata: &Metadata) -> Option<Self> {
        #[cfg(unix)]
        use std::os::unix::fs::MetadataExt;
        #[cfg(windows)]
        use std::os::windows::fs::MetadataExt;

        if !metadata.is_file() || is_reparse_point(metadata) {
            return None;
        }
        let modified = metadata.modified().ok()?;
        // Windows volumes can round write times to a two-second boundary.
        // Hash recent and future-dated files until that interval has passed.
        #[cfg(windows)]
        if modified.elapsed().ok()? < WRITE_TIME_RESOLUTION {
            return None;
        }
        Some(Self {
            length: metadata.len(),
            modified,
            #[cfg(unix)]
            identity: (
                metadata.dev(),
                metadata.ino(),
                metadata.ctime(),
                metadata.ctime_nsec(),
            ),
            #[cfg(windows)]
            created: metadata.creation_time(),
        })
    }
}

struct Entry {
    revision: Revision,
    expected: String,
    matched: bool,
    checked: Instant,
}

#[derive(Default)]
struct Cache {
    entries: HashMap<PathBuf, Entry>,
    order: VecDeque<PathBuf>,
}

static PREVIEWS: LazyLock<Mutex<Cache>> = LazyLock::new(Mutex::default);

impl Check {
    pub(super) fn matches(
        self,
        path: &Path,
        metadata: &Metadata,
        expected: &str,
    ) -> NekoDropResult<bool> {
        let Some(revision) = Revision::read(metadata).filter(|_| self == Self::Listing) else {
            return matches_digest(path, expected);
        };
        if let Ok(cache) = PREVIEWS.lock() {
            if let Some(hit) = cache.entries.get(path) {
                if hit.revision == revision
                    && hit.expected == expected
                    && hit.checked.elapsed() < MAX_AGE
                {
                    return Ok(hit.matched);
                }
            }
        }
        // Hash without the cache lock. A concurrent save invalidates this result for reuse.
        let matched = matches_digest(path, expected)?;
        let current = fs::symlink_metadata(path)
            .ok()
            .and_then(|m| Revision::read(&m));
        if current.as_ref() != Some(&revision) {
            return Ok(false);
        }
        if let Ok(mut cache) = PREVIEWS.lock() {
            if !cache.entries.contains_key(path) {
                if cache.order.len() == MAX_ENTRIES {
                    if let Some(old) = cache.order.pop_front() {
                        cache.entries.remove(&old);
                    }
                }
                cache.order.push_back(path.to_owned());
            }
            cache.entries.insert(
                path.to_owned(),
                Entry {
                    revision,
                    expected: expected.to_owned(),
                    matched,
                    checked: Instant::now(),
                },
            );
        }
        Ok(matched)
    }
}
