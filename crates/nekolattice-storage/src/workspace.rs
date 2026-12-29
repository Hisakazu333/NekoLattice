//! Target-owned directory boundary. Callers supply only relative wire paths.
use crate::exclusive;
use crate::finder_icon::is_finder_icon;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

use nekolattice_protocol::workspace::{
    DirectoryEntry, DirectoryEntryKind, MAX_FILE_CHUNK_BYTES, MAX_FILE_READ_BYTES,
};

mod atomic_write;
mod local_copy;
pub use local_copy::{DownloadFile, UploadSource};
pub mod journal;
mod versioned;
pub use versioned::{content_version, SaveOutcome, CONFLICT};
mod root;
pub use root::{PayloadId, RootId};

const MAX_DIRECTORY_ENTRIES: usize = 4_000;

#[derive(Debug, Clone)]
pub struct RemoteFileSystem {
    root: PathBuf,
    id: RootId,
}

impl RemoteFileSystem {
    pub fn open(root_path: impl AsRef<Path>) -> Result<Self, String> {
        if !root_path.as_ref().is_absolute() {
            return Err("工作区根目录必须是绝对路径".to_string());
        }
        let root = fs::canonicalize(root_path.as_ref())
            .map_err(|error| format!("无法打开远程工作目录：{error}"))?;
        if !root.is_dir() {
            return Err("远程工作目录必须是文件夹".to_string());
        }
        let id = RootId::read(&root)?;
        Ok(Self { root, id })
    }

    pub fn root_label(&self) -> String {
        self.root
            .file_name()
            .and_then(|name| name.to_str())
            .filter(|name| !name.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| self.root.display().to_string())
    }

    pub fn root_path(&self) -> String {
        self.root.display().to_string()
    }

    pub fn resolve_directory(&self, relative_path: &str) -> Result<PathBuf, String> {
        let path = self.resolve_existing(relative_path)?;
        if path.is_dir() {
            Ok(path)
        } else {
            Err("终端工作路径不是文件夹".to_string())
        }
    }

    pub fn list_directory(
        &self,
        relative_path: &str,
    ) -> Result<(Vec<DirectoryEntry>, bool), String> {
        let directory = self.resolve_existing(relative_path)?;
        if !directory.is_dir() {
            return Err("目标路径不是文件夹".to_string());
        }

        let mut entries = Vec::new();
        let mut truncated = false;
        for item in fs::read_dir(&directory).map_err(display_io_error)? {
            if entries.len() == MAX_DIRECTORY_ENTRIES {
                truncated = true;
                break;
            }
            let item = item.map_err(display_io_error)?;
            if is_finder_icon(&item.file_name()) {
                continue;
            }
            let file_type = item.file_type().map_err(display_io_error)?;
            let metadata = fs::symlink_metadata(item.path()).map_err(display_io_error)?;
            let path = item.path();
            let relative = path
                .strip_prefix(&self.root)
                .map_err(|_| "目标路径超出远程工作目录".to_string())?;
            let name = item.file_name().to_string_lossy().into_owned();
            let kind = if exclusive::is_reparse_point(&metadata) {
                DirectoryEntryKind::Symlink
            } else if file_type.is_dir() {
                DirectoryEntryKind::Directory
            } else if file_type.is_file() {
                DirectoryEntryKind::File
            } else {
                DirectoryEntryKind::Other
            };
            let modified_unix_ms = metadata
                .modified()
                .ok()
                .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
                .and_then(|duration| u64::try_from(duration.as_millis()).ok());
            entries.push(DirectoryEntry {
                name,
                path: path_to_wire(relative),
                kind,
                size: if file_type.is_file() {
                    metadata.len()
                } else {
                    0
                },
                modified_unix_ms,
            });
        }

        entries.sort_by(|left, right| {
            let left_is_directory = left.kind == DirectoryEntryKind::Directory;
            let right_is_directory = right.kind == DirectoryEntryKind::Directory;
            right_is_directory
                .cmp(&left_is_directory)
                .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
        });
        Ok((entries, truncated))
    }

    pub fn read_file_chunk(
        &self,
        relative_path: &str,
        offset: u64,
        max_bytes: u32,
    ) -> Result<(Vec<u8>, bool, u64), String> {
        let path = self.resolve_existing(relative_path)?;
        let metadata = fs::symlink_metadata(&path).map_err(display_io_error)?;
        if !metadata.is_file() {
            return Err("目标路径不是普通文件".to_string());
        }
        let mut file = exclusive::regular_reader(&path).map_err(display_io_error)?;
        root::single_link(&file)?;
        let metadata = file.metadata().map_err(display_io_error)?;
        if offset > metadata.len() {
            return Err("读取位置超过文件大小".to_string());
        }
        let chunk_size = max_bytes.clamp(1, MAX_FILE_READ_BYTES.min(MAX_FILE_CHUNK_BYTES));
        file.seek(SeekFrom::Start(offset))
            .map_err(display_io_error)?;
        let mut bytes = vec![0; chunk_size as usize];
        let bytes_read = file.read(&mut bytes).map_err(display_io_error)?;
        bytes.truncate(bytes_read);
        let eof = offset.saturating_add(bytes_read as u64) >= metadata.len();
        Ok((bytes, eof, metadata.len()))
    }

    pub fn write_file_chunk(
        &self,
        relative_path: &str,
        offset: u64,
        truncate: bool,
        bytes: &[u8],
    ) -> Result<(), String> {
        if bytes.len() > MAX_FILE_CHUNK_BYTES as usize {
            return Err("单次写入超过 1 MiB".to_string());
        }
        if truncate && offset != 0 {
            return Err("截断写入必须从文件开头开始".to_string());
        }
        let path = self.resolve_new_or_existing(relative_path)?;
        let current_length = fs::metadata(&path)
            .map(|metadata| metadata.len())
            .unwrap_or(0);
        if !truncate && offset > current_length {
            return Err("写入位置不能跳过文件现有内容".to_string());
        }
        // 只对尚未发布的上传分块做顺序追加。普通编辑始终保留原子替换语义。
        #[cfg(unix)]
        if !truncate && offset > 0 && offset == current_length && is_upload_payload(relative_path) {
            return exclusive::append_private_chunk(&path, offset, bytes).map_err(display_io_error);
        }
        // 不在原文件上截断再写：先写临时文件再整个替换，目标电脑上读这个文件的程序不会看到半截内容
        atomic_write::write_file_atomically(&path, offset, truncate, bytes)
    }

    pub fn create_payload(&self, relative: &str, bytes: &[u8]) -> Result<(), String> {
        use std::io::Write;
        if !is_upload_payload(relative) || bytes.len() > MAX_FILE_CHUNK_BYTES as usize {
            return Err("远程路径包含不安全的路径段".into());
        }
        let path = self.resolve_new_path(relative)?;
        let mut file = exclusive::create_private(&path).map_err(display_io_error)?;
        if let Err(e) = file.write_all(bytes).and_then(|_| file.sync_all()) {
            drop(file);
            let _ = fs::remove_file(path);
            return Err(display_io_error(e));
        }
        Ok(())
    }

    pub fn create_directory(&self, relative_path: &str) -> Result<(), String> {
        let path = self.resolve_new_path(relative_path)?;
        fs::create_dir(path).map_err(display_io_error)
    }

    pub fn rename(&self, relative_path: &str, new_relative_path: &str) -> Result<(), String> {
        let source = self.resolve_existing_non_root(relative_path)?;
        let destination = self.resolve_new_path(new_relative_path)?;
        match fs::symlink_metadata(&destination) {
            Ok(_) => return Err("目标名称已经存在".to_string()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(display_io_error(error)),
        }
        exclusive::rename_new(&source, &destination).map_err(|error| {
            if error.kind() == std::io::ErrorKind::AlreadyExists {
                "目标名称已经存在".to_string()
            } else {
                display_io_error(error)
            }
        })
    }

    pub fn delete(&self, relative_path: &str, recursive: bool) -> Result<(), String> {
        let path = self.resolve_existing_non_root(relative_path)?;
        let metadata = fs::symlink_metadata(&path).map_err(display_io_error)?;
        if metadata.is_dir() {
            if recursive {
                fs::remove_dir_all(path).map_err(display_io_error)
            } else {
                fs::remove_dir(path).map_err(display_io_error)
            }
        } else {
            fs::remove_file(path).map_err(display_io_error)
        }
    }

    fn resolve_existing(&self, relative_path: &str) -> Result<PathBuf, String> {
        self.validate()?;
        let relative = relative_path_to_path(relative_path)?;
        let candidate = self.root.join(&relative);
        let mut current = self.root.clone();
        for component in relative.components() {
            let Component::Normal(segment) = component else {
                return Err("远程路径包含不安全的路径段".to_string());
            };
            current.push(segment);
            let metadata = fs::symlink_metadata(&current).map_err(display_io_error)?;
            if exclusive::is_reparse_point(&metadata) {
                return Err("不允许通过符号链接访问远程工作目录".to_string());
            }
        }
        let resolved = fs::canonicalize(candidate).map_err(display_io_error)?;
        self.ensure_inside_root(&resolved)?;
        Ok(resolved)
    }

    fn resolve_existing_non_root(&self, relative_path: &str) -> Result<PathBuf, String> {
        if relative_path.trim().is_empty() || relative_path == "." {
            return Err("不能对远程工作目录本身执行此操作".to_string());
        }
        self.resolve_existing(relative_path)
    }

    fn resolve_new_path(&self, relative_path: &str) -> Result<PathBuf, String> {
        if relative_path.trim().is_empty() || relative_path == "." {
            return Err("目标路径不能为空".to_string());
        }
        self.validate()?;
        let relative = relative_path_to_path(relative_path)?;
        let parent = relative
            .parent()
            .ok_or_else(|| "目标路径缺少父目录".to_string())?;
        let parent = self.resolve_existing(&path_to_wire(parent))?;
        let name = relative
            .file_name()
            .ok_or_else(|| "目标路径缺少文件名".to_string())?;
        let destination = parent.join(name);
        self.ensure_inside_root(&destination)?;
        match fs::symlink_metadata(&destination) {
            Ok(metadata) => {
                if exclusive::is_reparse_point(&metadata) {
                    return Err("不允许通过符号链接写入远程工作目录".to_string());
                }
                let resolved = fs::canonicalize(&destination).map_err(display_io_error)?;
                self.ensure_inside_root(&resolved)?;
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(display_io_error(error)),
        }
        Ok(destination)
    }

    fn resolve_new_or_existing(&self, relative_path: &str) -> Result<PathBuf, String> {
        let path = self.resolve_new_path(relative_path)?;
        match fs::symlink_metadata(&path) {
            Ok(metadata) if exclusive::is_reparse_point(&metadata) => {
                return Err("不允许通过符号链接写入远程工作目录".to_string());
            }
            Ok(metadata) if !metadata.is_file() => {
                return Err("目标路径不是普通文件".to_string());
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(display_io_error(error)),
        }
        Ok(path)
    }

    fn ensure_inside_root(&self, path: &Path) -> Result<(), String> {
        if path.starts_with(&self.root) {
            Ok(())
        } else {
            Err("目标路径超出远程工作目录".to_string())
        }
    }
}

pub fn is_upload_payload(path: &str) -> bool {
    let Some(folder) = path.strip_suffix("/payload") else {
        return false;
    };
    folder
        .rsplit('/')
        .next()
        .and_then(|s| s.strip_prefix(".nekolattice-upload-"))
        .is_some_and(|s| s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit()))
}

pub fn relative_path_to_path(relative_path: &str) -> Result<PathBuf, String> {
    if relative_path.is_empty() || relative_path == "." {
        return Ok(PathBuf::new());
    }
    if relative_path.len() > 4096 || Path::new(relative_path).is_absolute() {
        return Err("远程路径必须是工作目录内的相对路径".to_string());
    }
    let mut path = PathBuf::new();
    for segment in relative_path.split('/') {
        if segment.is_empty()
            || segment.chars().any(char::is_control)
            || segment.ends_with([' ', '.'])
            || (cfg!(windows) && is_windows_device(segment))
            || segment == "."
            || segment == ".."
            || segment.contains('\\')
            || segment.contains(':')
            || segment.contains('\0')
        {
            return Err("远程路径必须是工作目录内的相对路径".to_string());
        }
        let mut components = Path::new(segment).components();
        if !matches!(components.next(), Some(Component::Normal(_))) || components.next().is_some() {
            return Err("远程路径包含不安全的路径段".to_string());
        }
        path.push(segment);
    }
    Ok(path)
}

fn is_windows_device(segment: &str) -> bool {
    let stem = segment
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    matches!(
        stem.as_str(),
        "CON" | "NUL" | "PRN" | "AUX" | "CONIN$" | "CONOUT$"
    ) || ["COM", "LPT"].iter().any(|prefix| {
        stem.strip_prefix(prefix)
            .is_some_and(|s| s.chars().count() == 1 && "0123456789¹²³".contains(s))
    })
}

fn path_to_wire(path: &Path) -> String {
    path.components()
        .filter_map(|component| match component {
            Component::Normal(value) => Some(value.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("/")
}

fn display_io_error(error: std::io::Error) -> String {
    error.to_string()
}

#[cfg(test)]
mod tests;
