//! Single-file copies over the existing authenticated workspace operations. Only
//! private staging paths receive chunks. Publish after read-back, never over a name.
mod jobs;
pub use jobs::{CopyJob, CopyJobs, CopyStatus};

use super::filesystem::relative_path_to_path;
use super::types::{
    DirectoryEntryKind, RemoteAccessRequest as Request, RemoteAccessResponse as Response,
    MAX_FILE_READ_BYTES,
};
use nekolattice_storage::{check_receive_space, exclusive, ResumePlan};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

const UPLOAD: &str = ".nekolattice-upload-";
const UNSAFE: &str = "远程路径包含不安全的路径段";
const CHANGED: &str = "文件或共享位置已改变，请刷新后重试";
const EXISTS: &str = "目标名称已经存在";
const CHUNK: usize = MAX_FILE_READ_BYTES as usize;

#[cfg(unix)]
pub(super) fn is_upload_payload(path: &str) -> bool {
    let Some(folder) = path.strip_suffix("/payload") else {
        return false;
    };
    folder
        .rsplit('/')
        .next()
        .and_then(|s| s.strip_prefix(UPLOAD))
        .is_some_and(|s| s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit()))
}

fn suffix() -> Result<String, String> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(hex::encode(bytes))
}

fn io_error(err: io::Error) -> String {
    if err.kind() == io::ErrorKind::AlreadyExists {
        EXISTS.to_owned()
    } else {
        err.to_string()
    }
}

fn child(parent: &str, name: &str) -> String {
    if parent == "." {
        name.to_owned()
    } else {
        format!("{parent}/{name}")
    }
}

/// A remote label is never a local path. In particular reject Windows streams,
/// reserved names and trailing dots, even when the controller is a Mac.
fn safe_name(name: &str) -> Result<(), String> {
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    let reserved = matches!(
        stem.as_str(),
        "CON" | "NUL" | "PRN" | "AUX" | "CONIN$" | "CONOUT$"
    ) || ["COM", "LPT"].iter().any(|p| {
        stem.strip_prefix(p)
            .is_some_and(|n| n.chars().count() == 1 && "0123456789¹²³".contains(n))
    });
    if name.is_empty()
        || name.ends_with([' ', '.'])
        || reserved
        || name.contains(['/', '\\', ':', '"', '|', '?', '*', '<', '>'])
        || name.chars().any(|c| {
            c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
    {
        return Err(UNSAFE.into());
    }
    Ok(())
}

fn validate_directory(path: &str) -> Result<(), String> {
    if path == "." {
        return Ok(());
    }
    relative_path_to_path(path)?;
    path.split('/').try_for_each(safe_name)
}

struct Partial {
    path: PathBuf,
    published: bool,
}

impl Drop for Partial {
    fn drop(&mut self) {
        if !self.published {
            let _ = fs::remove_file(&self.path);
        }
    }
}

pub struct WorkspaceCopy<'a, F> {
    pub job: &'a CopyJob<'a>,
    pub root_label: &'a str,
    pub request: F,
}

impl<F> WorkspaceCopy<'_, F>
where
    F: FnMut(Request) -> Result<Response, String>,
{
    fn ack(&mut self, req: Request) -> Result<(), String> {
        match (self.request)(req)? {
            Response::Ack => Ok(()),
            _ => Err("远程设备返回了无效的操作确认".into()),
        }
    }

    fn check_root(&mut self) -> Result<(), String> {
        match (self.request)(Request::GetWorkspace)? {
            Response::WorkspaceOpened {
                root_label,
                current_path,
            } if root_label == self.root_label && current_path == "." => Ok(()),
            _ => Err(CHANGED.into()),
        }
    }

    fn check_entry(
        &mut self,
        dir: &str,
        name: &str,
        expected: Option<(u64, Option<u64>)>,
    ) -> Result<(), String> {
        self.check_root()?;
        let Response::Directory { entries, path, .. } =
            (self.request)(Request::ListDirectory { path: dir.into() })?
        else {
            return Err(CHANGED.into());
        };
        if path != dir {
            return Err(CHANGED.into());
        }
        let entry = entries.into_iter().find(|e| e.name == name);
        match (entry, expected) {
            (None, None) => Ok(()),
            (Some(_), None) => Err(EXISTS.into()),
            (Some(e), Some((size, modified)))
                if e.kind == DirectoryEntryKind::File
                    && e.size == size
                    && e.modified_unix_ms == modified
                    && e.path == child(dir, name) =>
            {
                Ok(())
            }
            _ => Err(CHANGED.into()),
        }
    }

    fn read(
        &mut self,
        path: &str,
        name: &str,
        size: u64,
        mut output: Option<&mut File>,
    ) -> Result<[u8; 32], String> {
        let mut hash = Sha256::new();
        let mut offset = 0;
        let phase = if output.is_some() {
            "transfer"
        } else {
            "verify"
        };
        loop {
            self.job.update(phase, name, offset, size)?;
            let Response::FileChunk {
                path: got_path,
                offset: got_offset,
                total_bytes,
                eof,
                bytes,
            } = (self.request)(Request::ReadFile {
                path: path.into(),
                offset,
                max_bytes: MAX_FILE_READ_BYTES,
            })?
            else {
                return Err(CHANGED.into());
            };
            if got_path != path
                || offset != got_offset
                || total_bytes != size
                || bytes.len() > CHUNK
                || bytes.len() as u64 > size - offset
                || (bytes.is_empty() && !eof)
                || eof != (bytes.len() as u64 == size - offset)
            {
                return Err(CHANGED.into());
            }
            if let Some(file) = &mut output {
                file.write_all(&bytes).map_err(io_error)?;
            }
            hash.update(&bytes);
            offset += bytes.len() as u64;
            if eof {
                return Ok(hash.finalize().into());
            }
        }
    }

    pub fn download(
        &mut self,
        path: &str,
        size: u64,
        modified: Option<u64>,
        folder: &Path,
    ) -> Result<String, String> {
        let (dir, name) = path.rsplit_once('/').unwrap_or((".", path));
        validate_directory(dir)?;
        safe_name(name)?;
        let meta = fs::symlink_metadata(folder).map_err(io_error)?;
        if !meta.is_dir() || exclusive::is_reparse_point(&meta) {
            return Err(UNSAFE.into());
        }
        let folder = folder.canonicalize().map_err(io_error)?;
        let target = folder.join(name);
        if target.try_exists().map_err(io_error)? {
            return Err(EXISTS.into());
        }
        self.job.update("transfer", name, 0, size)?;
        let expected = Some((size, modified));
        self.check_entry(dir, name, expected)?;
        check_receive_space(
            &folder,
            size,
            &ResumePlan {
                transfer_id: String::new(),
                files: Vec::new(),
            },
        )
        .map_err(|err| err.to_string())?;
        let temp = folder.join(format!(".nekolattice-download-{}", suffix()?));
        let mut file = exclusive::create_private(&temp).map_err(io_error)?;
        let mut temp = Partial {
            path: temp,
            published: false,
        };
        let hash = self.read(path, name, size, Some(&mut file))?;
        file.sync_all().map_err(io_error)?;
        drop(file);
        // v1 has no remote digest. Re-read to catch same-sized replacements between chunks.
        if self.read(path, name, size, None)? != hash {
            return Err(CHANGED.into());
        }
        self.check_entry(dir, name, expected)?;
        self.job.update("publish", name, size, size)?;
        exclusive::rename_new(&temp.path, &target).map_err(io_error)?;
        temp.published = true;
        Ok(name.into())
    }

    pub fn upload(&mut self, dir: &str, source: &Path) -> Result<String, String> {
        validate_directory(dir)?;
        let name = source.file_name().and_then(|s| s.to_str()).ok_or(UNSAFE)?;
        safe_name(name)?;
        let mut file = exclusive::regular_reader(source).map_err(io_error)?;
        let initial = file.metadata().map_err(io_error)?;
        let size = initial.len();
        self.job.update("transfer", name, 0, size)?;
        self.check_entry(dir, name, None)?;
        let folder = child(dir, &format!("{UPLOAD}{}", suffix()?));
        let payload = child(&folder, "payload");
        self.job.update("transfer", name, 0, size)?;
        self.ack(Request::CreateDirectory {
            path: folder.clone(),
        })?;
        let result = (|| {
            let mut hash = Sha256::new();
            let mut offset = 0;
            loop {
                self.job.update("transfer", name, offset, size)?;
                let len = (size - offset).min(CHUNK as u64) as usize;
                let mut bytes = vec![0; len];
                file.read_exact(&mut bytes).map_err(io_error)?;
                hash.update(&bytes);
                self.ack(Request::WriteFile {
                    path: payload.clone(),
                    offset,
                    truncate: offset == 0,
                    bytes,
                })?;
                offset += len as u64;
                if offset == size {
                    break;
                }
            }
            let expected: [u8; 32] = hash.finalize().into();
            if self.read(&payload, name, size, None)? != expected {
                return Err(CHANGED.into());
            }
            let after = file.metadata().map_err(io_error)?;
            if size != after.len() || after.modified().ok() != initial.modified().ok() {
                return Err(CHANGED.into());
            }
            self.check_entry(dir, name, None)?;
            self.job.update("publish", name, size, size)?;
            self.ack(Request::Rename {
                path: payload.clone(),
                new_path: child(dir, name),
            })
        })();
        // Only clean our exact staging file and the empty directory. A lost final
        // acknowledgement is not proof that the destination should be removed.
        if result.is_err() {
            let _ = self.ack(Request::Delete {
                path: payload,
                recursive: false,
            });
        }
        let _ = self.ack(Request::Delete {
            path: folder,
            recursive: false,
        });
        result.map(|()| name.into())
    }
}

#[cfg(test)]
mod tests;
