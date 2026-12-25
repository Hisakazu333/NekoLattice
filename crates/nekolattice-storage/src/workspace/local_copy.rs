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

fn stamp(file: &File) -> Result<(u64, Option<SystemTime>), String> {
    let m = file.metadata().map_err(io_error)?;
    Ok((m.len(), m.modified().ok()))
}

pub struct UploadSource {
    path: PathBuf,
    file: File,
    initial: (u64, Option<SystemTime>),
}

impl UploadSource {
    pub fn open(path: &Path) -> Result<Self, String> {
        let file = exclusive::regular_reader(path).map_err(io_error)?;
        let initial = stamp(&file)?;
        Ok(Self {
            path: path.to_owned(),
            file,
            initial,
        })
    }

    pub fn size(&self) -> u64 {
        self.initial.0
    }

    pub fn validate(&self) -> Result<(), String> {
        if stamp(&self.file)? != self.initial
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

pub struct DownloadFile {
    folder: RemoteFileSystem,
    path: PathBuf,
    target: PathBuf,
    file: File,
    version: (u64, Option<SystemTime>),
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
        let file = exclusive::create_private(&path).map_err(io_error)?;
        let version = stamp(&file)?;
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
        if !root::matches_handle(&self.path, &self.file).unwrap_or(false)
            || stamp(&self.file)? != self.version
        {
            return Err(CHANGED.into());
        }
        Ok(())
    }

    pub fn append(&mut self, offset: u64, bytes: &[u8]) -> Result<(), String> {
        self.validate()?;
        if self.version.0 != offset {
            return Err(CHANGED.into());
        }
        let result = self.file.write_all(bytes);
        // Even a failed write can have advanced. Remember exactly what we own
        // so that cleanup never deletes a replacement file.
        self.version = stamp(&self.file)?;
        result.map_err(io_error)?;
        if self.version.0 != offset.saturating_add(bytes.len() as u64) {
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
