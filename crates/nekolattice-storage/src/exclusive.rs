//! Workspace transfers publish a completed file only if the destination is still free.
//! A prior exists() check is insufficient: another writer can win between it and rename.

use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::Path;

/// Move a file or directory in the same filesystem. Never fall back to replacing a target.
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let from = CString::new(from.as_os_str().as_bytes())?;
    let to = CString::new(to.as_os_str().as_bytes())?;
    // SAFETY: both names are NUL-terminated and live through the synchronous rename.
    #[cfg(target_os = "macos")]
    let status = unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) };
    #[cfg(target_os = "linux")]
    let status = unsafe {
        libc::syscall(
            libc::SYS_renameat2,
            libc::AT_FDCWD,
            from.as_ptr(),
            libc::AT_FDCWD,
            to.as_ptr(),
            libc::RENAME_NOREPLACE,
        )
    };
    if status == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

#[cfg(target_os = "windows")]
pub fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::MoveFileW;
    fn wide(path: &Path) -> io::Result<Vec<u16>> {
        let mut name: Vec<_> = path.as_os_str().encode_wide().collect();
        if name.contains(&0) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        name.push(0);
        Ok(name)
    }
    let (from, to) = (wide(from)?, wide(to)?);
    // SAFETY: both names are NUL-terminated. MoveFileW rejects existing destinations.
    if unsafe { MoveFileW(from.as_ptr(), to.as_ptr()) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
pub fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    fs::hard_link(from, to)?;
    fs::remove_file(from)
}

/// Native pickers and remote file lists refer to regular files only.
pub fn regular_reader(path: &Path) -> io::Result<File> {
    open_regular(path, false)
}

pub(crate) fn resume_handle(path: &Path) -> io::Result<File> {
    open_regular(path, true)
}

fn open_regular(path: &Path, append: bool) -> io::Result<File> {
    if !fs::symlink_metadata(path)?.is_file() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let mut options = OpenOptions::new();
    options.read(true).append(append);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT);
    }
    let file = options.open(path)?;
    let metadata = file.metadata()?;
    if !metadata.is_file() || is_reparse_point(&metadata) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    #[cfg(unix)]
    if append {
        use std::os::unix::fs::MetadataExt;
        if metadata.nlink() != 1 {
            return Err(io::ErrorKind::InvalidInput.into());
        }
    }
    #[cfg(windows)]
    if append {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::{
            GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
        };
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        // SAFETY: file owns a live handle and the unshared output is valid for this call.
        if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
            return Err(io::Error::last_os_error());
        }
        if info.nNumberOfLinks != 1 {
            return Err(io::ErrorKind::InvalidInput.into());
        }
    }
    Ok(file)
}

pub fn is_reparse_point(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
    }
    #[cfg(not(windows))]
    metadata.is_symlink()
}

/// Only used for the unpublished payload of a workspace copy. Skip the fast path
/// where we cannot check link count. Never append through a symlink or another hard link.
#[cfg(unix)]
pub fn append_private_chunk(path: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
    use std::io::Write;
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
    let mut file = OpenOptions::new()
        .append(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)?;
    let meta = file.metadata()?;
    if !meta.is_file() || meta.len() != offset || meta.nlink() != 1 || meta.mode() & 0o077 != 0 {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    file.write_all(bytes)?;
    file.sync_all()
}

/// Private temporary files must not inherit group or world access from the umask.
pub fn create_private(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Barrier;

    #[test]
    fn only_one_concurrent_publisher_wins_and_the_other_file_survives() {
        let dir = std::env::temp_dir().join(format!(
            "nl-publish-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        fs::create_dir(&dir).unwrap();
        let destination = dir.join("结果");
        let ready = Barrier::new(2);
        let writers = [dir.join("one"), dir.join("two")];
        for path in &writers {
            create_private(path).unwrap();
            fs::write(path, path.file_name().unwrap().to_str().unwrap()).unwrap();
        }
        let outcomes = std::thread::scope(|s| {
            let threads = writers.each_ref().map(|path| {
                s.spawn(|| {
                    ready.wait();
                    rename_new(path, &destination)
                })
            });
            threads.map(|handle| handle.join().unwrap())
        });
        assert_eq!(outcomes.iter().filter(|r| r.is_ok()).count(), 1);
        let winner = outcomes.iter().position(|r| r.is_ok()).unwrap();
        assert_eq!(
            outcomes[1 - winner].as_ref().unwrap_err().kind(),
            io::ErrorKind::AlreadyExists
        );
        assert_eq!(
            fs::read_to_string(&destination).unwrap(),
            writers[winner].file_name().unwrap().to_str().unwrap()
        );
        assert!(writers[1 - winner].is_file());
        fs::remove_dir_all(dir).unwrap();
    }
}
