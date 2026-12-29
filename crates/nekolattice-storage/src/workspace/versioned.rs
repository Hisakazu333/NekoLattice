//! A text edit is a compare-and-replace on the target. It cannot use the raw
//! upload chunk API. Only a create with no base version may add a new file.
use super::atomic_write::{sync_directory, TempFile};
use super::{
    display_io_error, exclusive, fs, root, Path, Read, RemoteFileSystem, MAX_FILE_READ_BYTES,
};
use sha2::{Digest, Sha256};
use std::io::{self, Write};

pub const CONFLICT: &str = "文件已在对方电脑上更改，请核对后再保存";

pub fn content_version(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

fn version(path: &Path) -> Result<String, String> {
    let mut f = exclusive::regular_reader(path).map_err(|_| CONFLICT)?;
    root::single_link(&f)?;
    let mut bytes = Vec::new();
    (&mut f)
        .take(u64::from(MAX_FILE_READ_BYTES) + 1)
        .read_to_end(&mut bytes)
        .map_err(display_io_error)?;
    if bytes.len() > MAX_FILE_READ_BYTES as usize {
        return Err(CONFLICT.into());
    }
    Ok(content_version(&bytes))
}

/// A successful text save can acknowledge an earlier write.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SaveOutcome {
    Written,
    Unchanged,
}

impl RemoteFileSystem {
    pub fn save_text(&self, relative: &str, base: Option<&str>, data: &[u8]) -> Result<(), String> {
        self.save_text_with_outcome(relative, base, data)
            .map(|_| ())
    }

    /// Reports whether this call created or replaced the file.
    /// A retry with the requested content already on disk still succeeds.
    pub fn save_text_with_outcome(
        &self,
        relative: &str,
        base: Option<&str>,
        data: &[u8],
    ) -> Result<SaveOutcome, String> {
        if data.len() > MAX_FILE_READ_BYTES as usize || std::str::from_utf8(data).is_err() {
            return Err("单个文本文件编辑上限为 256 KiB".into());
        }
        let path = self.resolve_new_or_existing(relative)?;
        let parent = path.parent().ok_or("目标路径没有所在的文件夹")?;
        let next = content_version(data);
        if let Some(expected) = base {
            let actual = version(&path)?;
            if actual == next {
                return Ok(SaveOutcome::Unchanged);
            }
            if actual != expected {
                return Err(CONFLICT.into());
            }
        }
        let mut temp = TempFile::create(parent, "edit")?;
        temp.file.write_all(data).map_err(display_io_error)?;
        if base.is_some() {
            let permissions = fs::symlink_metadata(&path)
                .map_err(|_| CONFLICT)?
                .permissions();
            temp.file
                .set_permissions(permissions)
                .map_err(display_io_error)?;
        }
        temp.file.sync_all().map_err(display_io_error)?;
        if self.resolve_new_or_existing(relative)? != path {
            return Err(CONFLICT.into());
        }
        match base {
            None => {
                exclusive::rename_new(&temp.path, &path).map_err(|error| {
                    if error.kind() == io::ErrorKind::AlreadyExists {
                        "目标名称已经存在".to_owned()
                    } else {
                        display_io_error(error)
                    }
                })?;
                temp.persisted = true;
            }
            Some(expected) => {
                if version(&path)? != expected {
                    return Err(CONFLICT.into());
                }
                replace(&mut temp, &path, expected, &next)?;
            }
        }
        sync_directory(parent);
        Ok(SaveOutcome::Written)
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn swap(a: &Path, b: &Path) -> io::Result<()> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let a = CString::new(a.as_os_str().as_bytes())?;
    let b = CString::new(b.as_os_str().as_bytes())?;
    // SAFETY: the C strings outlive this system call. Both files are in the same directory.
    #[cfg(target_os = "macos")]
    let rc = unsafe { libc::renamex_np(a.as_ptr(), b.as_ptr(), libc::RENAME_SWAP) };
    #[cfg(target_os = "linux")]
    let rc = unsafe {
        libc::syscall(
            libc::SYS_renameat2,
            libc::AT_FDCWD,
            a.as_ptr(),
            libc::AT_FDCWD,
            b.as_ptr(),
            libc::RENAME_EXCHANGE,
        )
    };
    if rc != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn replace(temp: &mut TempFile, path: &Path, expected: &str, next: &str) -> Result<(), String> {
    swap(&temp.path, path).map_err(display_io_error)?;
    if version(&temp.path).as_deref() == Ok(expected) {
        return Ok(());
    }
    // A local writer raced the exchange. Never remove an unrecognised version,
    // even if another editor changed the destination again before rollback.
    temp.persisted = true;
    if version(path).as_deref() == Ok(next)
        && swap(&temp.path, path).is_ok()
        && version(&temp.path).as_deref() == Ok(next)
    {
        temp.persisted = false;
    }
    Err(CONFLICT.into())
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn replace(temp: &mut TempFile, path: &Path, _: &str, _: &str) -> Result<(), String> {
    fs::rename(&temp.path, path).map_err(display_io_error)?;
    temp.persisted = true;
    Ok(())
}
