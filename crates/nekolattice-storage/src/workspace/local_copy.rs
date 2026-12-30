//! Keep controller-side file handles open across workspace connection loss.
//! No file chosen by the renderer and no path-based adoption of an old partial.
use super::{root, RemoteFileSystem};
use crate::exclusive;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

pub const CHANGED: &str = "文件或共享位置已改变，请刷新后重试";
const EXISTS: &str = "目标名称已经存在";
const UNSAFE: &str = "远程路径包含不安全的路径段";

fn io_error(err: io::Error) -> String {
    if err.kind() == io::ErrorKind::AlreadyExists {
        EXISTS.into()
    } else {
        err.to_string()
    }
}

#[derive(PartialEq, Eq)]
struct FileStamp {
    len: u64,
    modified: Option<SystemTime>,
}

impl FileStamp {
    fn read(file: &File) -> Result<Self, String> {
        let metadata = file.metadata().map_err(io_error)?;
        Ok(Self {
            len: metadata.len(),
            modified: metadata.modified().ok(),
        })
    }

    fn matches_download(&self, current: &Self) -> bool {
        // On Windows, sync_all can advance the last write time of our own
        // file. create_download denies other writers for the handle's lifetime.
        self.len == current.len && (cfg!(windows) || self.modified == current.modified)
    }
}

pub struct UploadSource {
    path: PathBuf,
    file: File,
    initial: FileStamp,
}

impl UploadSource {
    pub fn open(path: &Path) -> Result<Self, String> {
        let file = exclusive::regular_reader(path).map_err(io_error)?;
        let initial = FileStamp::read(&file)?;
        Ok(Self {
            path: path.to_owned(),
            file,
            initial,
        })
    }

    pub fn size(&self) -> u64 {
        self.initial.len
    }

    pub fn validate(&self) -> Result<(), String> {
        if FileStamp::read(&self.file)? != self.initial
            || !root::matches_handle(&self.path, &self.file).unwrap_or(false)
        {
            return Err(CHANGED.into());
        }
        Ok(())
    }

    pub fn reader(&mut self) -> &mut File {
        &mut self.file
    }
}

#[cfg(windows)]
fn create_download(path: &Path) -> io::Result<File> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{FILE_SHARE_DELETE, FILE_SHARE_READ};

    // Allow readback, rename and cleanup, but never share write access.
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_DELETE)
        .open(path)
}

#[cfg(not(windows))]
use crate::exclusive::create_private as create_download;

pub struct DownloadFile {
    folder: RemoteFileSystem,
    path: PathBuf,
    target: PathBuf,
    file: File,
    version: FileStamp,
    published: bool,
}

impl DownloadFile {
    pub fn create(folder: &Path, name: &str, token: &str) -> Result<Self, String> {
        if name.is_empty()
            || name == "."
            || name == ".."
            || name.contains(['/', '\\', ':'])
            || token.len() != 32
            || !token.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err(UNSAFE.into());
        }
        let meta = fs::symlink_metadata(folder).map_err(io_error)?;
        if !meta.is_dir() || exclusive::is_reparse_point(&meta) {
            return Err(UNSAFE.into());
        }
        let folder = RemoteFileSystem::open(folder)?;
        let target = folder.root.join(name);
        if target.try_exists().map_err(io_error)? {
            return Err(EXISTS.into());
        }
        let path = folder.root.join(format!(".nekolattice-download-{token}"));
        let file = create_download(&path).map_err(io_error)?;
        let version = FileStamp::read(&file)?;
        Ok(Self {
            folder,
            path,
            target,
            file,
            version,
            published: false,
        })
    }

    fn validate(&self) -> Result<(), String> {
        self.folder.validate()?;
        root::single_link(&self.file)?;
        let current = FileStamp::read(&self.file)?;
        if !root::matches_handle(&self.path, &self.file).unwrap_or(false)
            || !self.version.matches_download(&current)
        {
            return Err(CHANGED.into());
        }
        Ok(())
    }

    pub fn append(&mut self, offset: u64, bytes: &[u8]) -> Result<(), String> {
        self.validate()?;
        if self.version.len != offset {
            return Err(CHANGED.into());
        }
        let result = self.file.write_all(bytes);
        // Even a failed write can have advanced. Remember exactly what we own
        // so that cleanup never deletes a replacement file.
        self.version = FileStamp::read(&self.file)?;
        result.map_err(io_error)?;
        if self.version.len != offset.saturating_add(bytes.len() as u64) {
            return Err(CHANGED.into());
        }
        Ok(())
    }

    pub fn reader(&self) -> Result<File, String> {
        self.file.sync_all().map_err(io_error)?;
        self.validate()?;
        let reader = exclusive::regular_reader(&self.path).map_err(io_error)?;
        root::single_link(&reader)?;
        if !root::matches_handle(&self.path, &reader)? {
            return Err(CHANGED.into());
        }
        Ok(reader)
    }

    pub fn publish(mut self) -> Result<(), String> {
        self.validate()?;
        exclusive::rename_new(&self.path, &self.target).map_err(io_error)?;
        self.published = true;
        Ok(())
    }
}

impl Drop for DownloadFile {
    fn drop(&mut self) {
        if !self.published && self.validate().is_ok() {
            let _ = fs::remove_file(&self.path);
        }
    }
}
