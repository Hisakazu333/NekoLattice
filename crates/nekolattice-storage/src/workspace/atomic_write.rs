//! 远程保存的原子替换（#297「Atomic writes」，不改线格式）：
//! 内容先写进同一文件夹里的临时文件并刷盘，再 rename 覆盖原文件。
//! 目标电脑上的人和工具读这个文件时，看到的要么是完整的旧内容、要么是完整的新内容，不会读到清空或写了一半的文件；
//! 中途出错时原文件不动，临时文件删掉。
//! 只改其中一段（`truncate == false`）时，先把原文件整份抄进临时文件再改，同样一次替换。

use crate::exclusive;
use std::fs::{self, File};
use std::io::{self, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use super::display_io_error;

static NEXT_TEMP: AtomicU64 = AtomicU64::new(1);

/// 写到一半出错时删掉临时文件；`persist` 成功后就不再删。
pub(super) struct TempFile {
    pub(super) path: PathBuf,
    pub(super) file: File,
    pub(super) persisted: bool,
}

impl TempFile {
    pub(super) fn create(directory: &Path, target_name: &str) -> Result<Self, String> {
        for _ in 0..8 {
            let sequence = NEXT_TEMP.fetch_add(1, Ordering::Relaxed);
            let path = directory.join(format!(
                ".{target_name}.nekolattice-{}-{sequence}.tmp",
                std::process::id()
            ));
            match exclusive::create_private(&path) {
                Ok(file) => {
                    return Ok(Self {
                        path,
                        file,
                        persisted: false,
                    })
                }
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(display_io_error(error)),
            }
        }
        Err("无法在目标文件夹里创建临时文件".to_string())
    }

    fn persist(mut self, target: &Path) -> Result<(), String> {
        #[cfg(windows)]
        self.replace(target).map_err(display_io_error)?;
        #[cfg(not(windows))]
        fs::rename(&self.path, target).map_err(display_io_error)?;
        self.persisted = true;
        Ok(())
    }
}

impl Drop for TempFile {
    fn drop(&mut self) {
        if !self.persisted {
            #[cfg(windows)]
            if !self.owns_path() {
                return;
            }
            let _ = fs::remove_file(&self.path);
        }
    }
}

/// 把 `bytes` 写到 `path` 的 `offset` 处并原子替换原文件。调用方已经校验过路径在共享文件夹内、不是符号链接或文件夹，
/// 以及 `truncate` 时 `offset == 0`、不截断时 `offset` 不超过现有长度。
pub(super) fn write_file_atomically(
    path: &Path,
    offset: u64,
    truncate: bool,
    bytes: &[u8],
) -> Result<(), String> {
    let directory = path
        .parent()
        .ok_or_else(|| "目标路径没有所在的文件夹".to_string())?;
    let target_name = path
        .file_name()
        .ok_or_else(|| "目标路径没有文件名".to_string())?
        .to_string_lossy()
        .into_owned();
    let existing = match fs::metadata(path) {
        // Copying the read-only flag would also prevent cleanup of the temp file.
        #[cfg(windows)]
        Ok(metadata) if metadata.permissions().readonly() => {
            return Err(display_io_error(io::ErrorKind::PermissionDenied.into()));
        }
        Ok(metadata) => Some(metadata),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(display_io_error(error)),
    };

    let mut temp = TempFile::create(directory, &target_name)?;
    if !truncate && existing.is_some() {
        let mut original = exclusive::regular_reader(path).map_err(display_io_error)?;
        io::copy(&mut original, &mut temp.file).map_err(display_io_error)?;
    }
    temp.file
        .seek(SeekFrom::Start(offset))
        .map_err(display_io_error)?;
    temp.file.write_all(bytes).map_err(display_io_error)?;
    temp.file.sync_all().map_err(display_io_error)?;
    if let Some(metadata) = &existing {
        // 覆盖后保留原文件的权限位（比如只给自己读写的 0600）
        fs::set_permissions(&temp.path, metadata.permissions()).map_err(display_io_error)?;
    }
    temp.persist(path)?;
    sync_directory(directory);
    Ok(())
}

/// rename 本身要落盘还得刷一下所在文件夹；做不到（比如 Windows 打不开文件夹句柄）也不影响替换的原子性。
pub(super) fn sync_directory(directory: &Path) {
    #[cfg(unix)]
    if let Ok(handle) = File::open(directory) {
        let _ = handle.sync_all();
    }
    #[cfg(not(unix))]
    let _ = directory;
}

#[cfg(windows)]
mod windows {
    use super::{exclusive, fs, io, Path, TempFile};
    use crate::workspace::{root, RootId};

    const MAX_RETRIES: usize = 16;

    // Rename failures on Windows may be transient while a reader has the file open.
    // Stop retrying when the destination is missing, read-only or no longer matches.
    #[derive(PartialEq, Eq)]
    struct Destination {
        id: RootId,
        bytes: u64,
        modified: std::time::SystemTime,
    }

    impl Destination {
        fn read(path: &Path) -> Option<Self> {
            let metadata = fs::symlink_metadata(path).ok()?;
            if !metadata.is_file()
                || metadata.permissions().readonly()
                || exclusive::is_reparse_point(&metadata)
            {
                return None;
            }
            Some(Self {
                id: RootId::identity_of(path, &metadata).ok()?,
                bytes: metadata.len(),
                modified: metadata.modified().ok()?,
            })
        }
    }

    fn might_be_busy(error: &io::Error) -> bool {
        use windows_sys::Win32::Foundation::{ERROR_ACCESS_DENIED, ERROR_SHARING_VIOLATION};
        matches!(
            error.raw_os_error().map(|code| code as u32),
            Some(ERROR_ACCESS_DENIED | ERROR_SHARING_VIOLATION)
        )
    }

    fn wait_for_reader(attempt: usize) {
        const YIELDS: usize = 4;
        if attempt < YIELDS {
            std::thread::yield_now();
        } else {
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
    }

    impl TempFile {
        pub(super) fn replace(&self, target: &Path) -> io::Result<()> {
            let original = Destination::read(target);
            for attempt in 0..MAX_RETRIES {
                let error = match fs::rename(&self.path, target) {
                    Ok(()) => return Ok(()),
                    Err(error) if might_be_busy(&error) && original.is_some() => error,
                    Err(error) => return Err(error),
                };
                wait_for_reader(attempt);
                if Destination::read(target) != original || !self.owns_path() {
                    return Err(error);
                }
            }
            fs::rename(&self.path, target)
        }

        pub(super) fn owns_path(&self) -> bool {
            root::matches_handle(&self.path, &self.file).unwrap_or(false)
        }
    }
}
