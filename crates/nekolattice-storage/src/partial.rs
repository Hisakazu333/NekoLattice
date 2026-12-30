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
        // Windows may finalize the write time only when the writer flushes.
        // If flushing fails, do not create a receipt that authorizes cleanup.
        #[cfg(windows)]
        if file.sync_all().is_err() {
            return;
        }
        if let Some(proof) = PartialProof::capture(file, manifest, written, hash) {
            observer.interruption = Some(Interruption { proof, previous });
        }
    });
}

#[derive(PartialEq, Eq)]
struct FileStamp {
    identity: String,
    modified_ns: u64,
    bytes: u64,
}

fn stamp(file: &File) -> Option<FileStamp> {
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
    Some(FileStamp {
        identity: identity(file, &meta)?,
        modified_ns,
        bytes: meta.len(),
    })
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
        let FileStamp {
            identity,
            modified_ns,
            bytes,
        } = stamp(file)?;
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
        stamp(file).is_some_and(|current| {
            current.identity == self.identity && self.same_size_and_time(&current)
        })
    }

    fn same_size_and_time(&self, stamp: &FileStamp) -> bool {
        stamp.modified_ns == self.modified_ns && stamp.bytes == self.bytes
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
            #[cfg(windows)]
            verified: file,
        })
    }
}

pub struct VerifiedPartial<'a> {
    proof: &'a PartialProof,
    // A FAT directory entry can get a different file ID when renamed.
    // Keep the verified object open across quarantine.
    #[cfg(windows)]
    verified: File,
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
        #[cfg(windows)]
        if !self.proof.matches(&self.verified) {
            return Ok(false);
        }
        let staged = path.with_file_name(format!(".nekolattice-clean-{nonce:016x}.tmp"));
        rename_new(&path, &staged)?;
        match self.remove_staged(&staged) {
            Ok(true) => Ok(true),
            other => {
                rename_new(&staged, &path)?;
                other
            }
        }
    }

    #[cfg(not(windows))]
    fn remove_staged(&self, staged: &Path) -> io::Result<bool> {
        if !regular_reader(staged).is_ok_and(|file| self.proof.matches(&file)) {
            return Ok(false);
        }
        fs::remove_file(staged)?;
        Ok(true)
    }

    #[cfg(windows)]
    fn remove_staged(&self, staged: &Path) -> io::Result<bool> {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::{
            DELETE, FILE_FLAG_OPEN_REPARSE_POINT, FILE_GENERIC_READ, FILE_SHARE_READ,
        };
        // exFAT can change the index on rename. Compare both handles after
        // quarantine, then delete through the locked handle we just checked.
        let file = fs::OpenOptions::new()
            .access_mode(FILE_GENERIC_READ | DELETE)
            .share_mode(FILE_SHARE_READ)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(staged)?;
        let Some(current) = stamp(&self.verified) else {
            return Ok(false);
        };
        if !self.proof.same_size_and_time(&current) || stamp(&file).as_ref() != Some(&current) {
            return Ok(false);
        }
        delete_on_close(&file)?;
        Ok(true)
    }
}

#[cfg(windows)]
fn delete_on_close(file: &File) -> io::Result<()> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        FileDispositionInfo, SetFileInformationByHandle, FILE_DISPOSITION_INFO,
    };

    let info = FILE_DISPOSITION_INFO { DeleteFile: true };
    // SAFETY: the verified handle and fixed-size disposition remain live for this call.
    let ok = unsafe {
        SetFileInformationByHandle(
            file.as_raw_handle(),
            FileDispositionInfo,
            std::ptr::from_ref(&info).cast(),
            std::mem::size_of_val(&info) as u32,
        )
    };
    if ok == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(test)]
mod tests;
