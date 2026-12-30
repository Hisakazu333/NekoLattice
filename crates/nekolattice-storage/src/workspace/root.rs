//! A path by itself is not an identity. Pin the actual directory and reject a
//! removed/recreated mount even when its name has not changed.
use super::{display_io_error, RemoteFileSystem};
use crate::exclusive;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RootId {
    pub path: String,
    volume: u64,
    index: u64,
    created: Option<u64>,
}

#[cfg(unix)]
fn identity(path: &Path) -> Result<(u64, u64), String> {
    use std::os::unix::fs::MetadataExt;
    let info = fs::symlink_metadata(path).map_err(display_io_error)?;
    Ok((info.dev(), info.ino()))
}

/// Compare an already-open file with the named object before reusing a
/// partial. A path and an equal length alone are not evidence of ownership.
pub(super) fn matches_handle(path: &Path, handle: &File) -> Result<bool, String> {
    #[cfg(unix)]
    let expected = {
        use std::os::unix::fs::MetadataExt;
        let metadata = handle.metadata().map_err(display_io_error)?;
        (metadata.dev(), metadata.ino())
    };
    #[cfg(windows)]
    let expected = {
        let info = windows_info(handle)?;
        (
            info.dwVolumeSerialNumber.into(),
            (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow),
        )
    };
    Ok(expected == identity(path)?)
}

#[cfg(windows)]
fn windows_info(
    file: &File,
) -> Result<windows_sys::Win32::Storage::FileSystem::BY_HANDLE_FILE_INFORMATION, String> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
    };
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the handle remains live and info is exclusively borrowed for the call.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
        return Err(display_io_error(std::io::Error::last_os_error()));
    }
    Ok(info)
}

#[cfg(windows)]
fn identity(path: &Path) -> Result<(u64, u64), String> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    };
    let file = fs::OpenOptions::new()
        .read(true)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .map_err(display_io_error)?;
    let info = windows_info(&file)?;
    Ok((
        info.dwVolumeSerialNumber.into(),
        (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow),
    ))
}

pub(super) fn single_link(file: &File) -> Result<(), String> {
    #[cfg(unix)]
    let multiple = {
        use std::os::unix::fs::MetadataExt;
        file.metadata().map_err(display_io_error)?.nlink() != 1
    };
    #[cfg(windows)]
    let multiple = windows_info(file)?.nNumberOfLinks != 1;
    if multiple {
        return Err("不允许访问多重硬链接文件".into());
    }
    Ok(())
}

impl RootId {
    pub(super) fn read(path: &Path) -> Result<Self, String> {
        let metadata = fs::symlink_metadata(path).map_err(display_io_error)?;
        if !metadata.is_dir() || exclusive::is_reparse_point(&metadata) || path.parent().is_none() {
            return Err("请选择具体文件夹，不能共享磁盘根目录".into());
        }
        Self::identity_of(path, &metadata)
    }

    pub(super) fn identity_of(path: &Path, metadata: &fs::Metadata) -> Result<Self, String> {
        let (volume, index) = identity(path)?;
        let created = metadata
            .created()
            .ok()
            .and_then(|s| s.duration_since(std::time::UNIX_EPOCH).ok())
            .and_then(|d| d.as_nanos().try_into().ok());
        Ok(Self {
            path: path.to_str().ok_or("远程路径包含不安全的路径段")?.into(),
            volume,
            index,
            created,
        })
    }
}

impl RemoteFileSystem {
    pub fn id(&self) -> &RootId {
        &self.id
    }

    pub fn validate(&self) -> Result<(), String> {
        if fs::canonicalize(&self.root).ok().as_ref() != Some(&self.root)
            || RootId::read(&self.root).as_ref() != Ok(&self.id)
        {
            return Err("共享状态已改变，请重新确认".into());
        }
        Ok(())
    }

    pub fn subdirectory(&self, picked: &Path) -> Result<Self, String> {
        self.validate()?;
        let selected = Self::open(picked)?;
        self.ensure_inside_root(&selected.root)?;
        if selected.root == self.root {
            return Err("请选择共享文件夹里的子文件夹".into());
        }
        Ok(selected)
    }

    pub fn check_private_dir(&self, private: &Path) -> Result<(), String> {
        let private = fs::canonicalize(private).map_err(display_io_error)?;
        if private.starts_with(&self.root) || self.root.starts_with(private) {
            return Err("不能共享应用数据目录或它的上级目录".into());
        }
        Ok(())
    }
}

/// Retain the exact private payload identity between requests. Re-using the
/// path of an interrupted upload must never grant access to another file.
#[derive(Debug, PartialEq, Eq)]
pub struct PayloadId(RootId, u64, Option<std::time::SystemTime>);

impl RemoteFileSystem {
    pub fn payload_id(&self, relative: &str) -> Result<PayloadId, String> {
        if !super::is_upload_payload(relative) {
            return Err("远程路径包含不安全的路径段".into());
        }
        let resolved = self.resolve_existing_non_root(relative)?;
        let input = exclusive::regular_reader(&resolved).map_err(display_io_error)?;
        single_link(&input)?;
        let meta = input.metadata().map_err(display_io_error)?;
        Ok(PayloadId(
            RootId::identity_of(&resolved, &meta)?,
            meta.len(),
            meta.modified().ok(),
        ))
    }
}
