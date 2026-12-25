//! Evidence for managing interrupted desktop receives. A filename suffix, a directory
//! scan or an arbitrary existing prefix never grants permission to remove the file.
use crate::exclusive::{is_reparse_point, regular_reader, rename_new};
use crate::receive_dir::safe_join_receive_path;
use crate::received_file::partial_path_for;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cell::RefCell;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct PartialProof {
    pub manifest_path: String,
    pub bytes: u64,
    identity: String,
    modified_ns: u64,
    sha256: String,
}

#[derive(Debug)]
pub struct Interruption {
    pub proof: PartialProof,
    /// On resume, the prior proof must also belong to this installation.
    pub previous: Option<PartialProof>,
}

// The public synchronous stream API is shared with the CLI. Observe just the
// enclosed call on this receive thread; never send local metadata over the wire.
thread_local! {
    static OBSERVER: RefCell<Option<Observer>> = const { RefCell::new(None) };
}

struct Observer {
    root: PathBuf,
    interruption: Option<Interruption>,
}

pub fn capture_interruption<T>(root: &Path, work: impl FnOnce() -> T) -> (T, Option<Interruption>) {
    struct Reset(Option<Observer>);
    impl Drop for Reset {
        fn drop(&mut self) {
            OBSERVER.replace(self.0.take());
        }
    }
    let _reset = Reset(OBSERVER.replace(Some(Observer {
        root: root.to_owned(),
        interruption: None,
    })));
    let result = work();
    (result, OBSERVER.take().and_then(|o| o.interruption))
}

pub(crate) fn observe_failure(
    root: &Path,
    file: &File,
    manifest: &str,
    written: u64,
    hash: &Sha256,
    previous: Option<PartialProof>,
) {
    OBSERVER.with_borrow_mut(|observer| {
        let Some(observer) = observer.as_mut().filter(|o| o.root == root) else {
            return;
        };
        if let Some(proof) = PartialProof::capture(file, manifest, written, hash) {
            observer.interruption = Some(Interruption { proof, previous });
        }
    });
}

fn stamp(file: &File) -> Option<(String, u64, u64)> {
    let meta = file.metadata().ok()?;
    if !meta.is_file() || is_reparse_point(&meta) {
        return None;
    }
    let modified_ns = meta
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()?
        .as_nanos()
        .try_into()
        .ok()?;
    Some((identity(file, &meta)?, modified_ns, meta.len()))
}

#[cfg(unix)]
fn identity(_: &File, meta: &fs::Metadata) -> Option<String> {
    use std::os::unix::fs::MetadataExt;
    (meta.nlink() == 1 && meta.ino() != 0).then(|| format!("{}:{}", meta.dev(), meta.ino()))
}

#[cfg(windows)]
fn identity(file: &File, _: &fs::Metadata) -> Option<String> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
    };
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the file stays open; the output buffer belongs to this call.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0
        || info.nNumberOfLinks != 1
        || (info.nFileIndexLow == 0 && info.nFileIndexHigh == 0)
    {
        return None;
    }
    Some(format!(
        "{}:{}:{}",
        info.dwVolumeSerialNumber, info.nFileIndexHigh, info.nFileIndexLow
    ))
}

#[cfg(not(any(unix, windows)))]
fn identity(_: &File, _: &fs::Metadata) -> Option<String> {
    None
}

impl PartialProof {
    pub(crate) fn capture(
        file: &File,
        manifest: &str,
        written: u64,
        hash: &Sha256,
    ) -> Option<Self> {
        let (identity, modified_ns, bytes) = stamp(file)?;
        if bytes != written {
            return None;
        }
        Some(Self {
            identity,
            bytes,
            modified_ns,
            manifest_path: manifest.into(),
            sha256: hex::encode(hash.clone().finalize()),
        })
    }

    fn path(&self, root: &Path) -> Option<PathBuf> {
        let metadata = root.symlink_metadata().ok()?;
        if is_reparse_point(&metadata) || !metadata.is_dir() {
            return None;
        }
        let target = safe_join_receive_path(root, &self.manifest_path).ok()?;
        if target.try_exists().ok()? {
            return None;
        }
        partial_path_for(&target).ok()
    }

    fn matches(&self, file: &File) -> bool {
        stamp(file).is_some_and(|(id, time, size)| {
            id == self.identity && time == self.modified_ns && size == self.bytes
        })
    }

    pub fn is_current(&self, root: &Path) -> bool {
        self.path(root)
            .and_then(|p| regular_reader(&p).ok())
            .is_some_and(|f| self.matches(&f))
    }

    /// Read without holding any UI or receive lock. A caller must check the active
    /// receive slot and the current ledger again before publishing the removal.
    pub fn verify(&self, root: &Path) -> Option<VerifiedPartial<'_>> {
        let path = self.path(root)?;
        let mut file = regular_reader(&path).ok()?;
        if !self.matches(&file) {
            return None;
        }
        let mut hash = Sha256::new();
        let mut buffer = [0; 64 * 1024];
        let mut remaining = self.bytes;
        while remaining > 0 {
            let n = remaining.min(buffer.len() as u64) as usize;
            file.read_exact(&mut buffer[..n]).ok()?;
            hash.update(&buffer[..n]);
            remaining -= n as u64;
        }
        if !self.matches(&file) || hex::encode(hash.finalize()) != self.sha256 {
            return None;
        }
        Some(VerifiedPartial {
            proof: self,
            root: root.to_path_buf(),
        })
    }
}

pub struct VerifiedPartial<'a> {
    proof: &'a PartialProof,
    root: PathBuf,
}

impl VerifiedPartial<'_> {
    /// Quarantine in the same folder and check the moved file again. A racing
    /// replacement is restored without overwriting a newer file, never deleted.
    pub fn remove(self, nonce: u64) -> io::Result<bool> {
        let Some(path) = self.proof.path(&self.root) else {
            return Ok(false);
        };
        if !self.proof.is_current(&self.root) {
            return Ok(false);
        }
        let staged = path.with_file_name(format!(".nekolattice-clean-{nonce:016x}.tmp"));
        rename_new(&path, &staged)?;
        if !regular_reader(&staged).is_ok_and(|file| self.proof.matches(&file)) {
            rename_new(&staged, &path)?;
            return Ok(false);
        }
        if let Err(error) = fs::remove_file(&staged) {
            rename_new(&staged, &path)?;
            return Err(error);
        }
        Ok(true)
    }
}

#[cfg(test)]
mod tests;
