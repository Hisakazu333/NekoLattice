//! Single-file controller. Each operation still uses the signed workspace
//! grant. A disconnect keeps the selected handles and the exact verified prefix
//! inside the worker, without serializing paths or authority to the renderer.
mod jobs;
mod upload;
pub use jobs::{CopyControl, CopyJob, CopyJobs, CopyState, CopyStatus};

use super::token as suffix;
use nekolattice_protocol::workspace::{
    DirectoryEntryKind, RemoteAccessRequest as Request, RemoteAccessResponse as Response,
    MAX_FILE_READ_BYTES,
};
use nekolattice_storage::workspace::{relative_path_to_path, DownloadFile, UploadSource};
use nekolattice_storage::{check_receive_space, ResumePlan};
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::Read;
use std::path::Path;

const UPLOAD: &str = ".nekolattice-upload-";
const UNSAFE: &str = "远程路径包含不安全的路径段";
const CHANGED: &str = "文件或共享位置已改变，请刷新后重试";
const EXISTS: &str = "目标名称已经存在";
const CHUNK: usize = MAX_FILE_READ_BYTES as usize;

/// Only transport failures may be retried. Messages from the peer, including
/// a refusal that happens to look like an OS error, are never retry signals.
#[derive(Debug)]
pub enum ExchangeError {
    Disconnected(String),
    Rejected(String),
}

impl From<String> for ExchangeError {
    fn from(message: String) -> Self {
        Self::Rejected(message)
    }
}

impl ExchangeError {
    pub fn message(self) -> String {
        match self {
            Self::Disconnected(s) | Self::Rejected(s) => s,
        }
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

pub struct WorkspaceCopy<'a, F> {
    pub job: &'a CopyJob<'a>,
    pub root_label: &'a str,
    pub request: F,
}

impl<F> WorkspaceCopy<'_, F>
where
    F: FnMut(Request) -> Result<Response, ExchangeError>,
{
    /// Read requests can be replayed at the same offset. A mutation must use
    /// the explicit checkpoint protocol in upload.rs.
    fn query(&mut self, op: Request) -> Result<Response, String> {
        debug_assert!(matches!(
            &op,
            Request::GetWorkspace
                | Request::ListDirectory { .. }
                | Request::ReadFile { .. }
                | Request::InspectUpload { .. }
        ));
        loop {
            self.job.check()?;
            match (self.request)(op.clone()) {
                Err(ExchangeError::Disconnected(_)) => self.job.reconnect()?,
                Err(ExchangeError::Rejected(e)) | Ok(Response::Error { message: e }) => {
                    return Err(e)
                }
                Ok(response) => return Ok(response),
            }
        }
    }

    fn local_hash(&self, file: &mut File, size: u64) -> Result<[u8; 32], String> {
        let mut buffer = vec![0u8; CHUNK];
        let mut hash = Sha256::new();
        let mut left = size;
        while left > 0 {
            self.job.check()?;
            let chunk = &mut buffer[..left.min(CHUNK as u64) as usize];
            file.read_exact(chunk).map_err(|_| CHANGED)?;
            hash.update(&*chunk);
            left -= chunk.len() as u64;
        }
        Ok(hash.finalize().into())
    }

    fn check_root(&mut self) -> Result<bool, String> {
        match self.query(Request::GetWorkspace)? {
            Response::WorkspaceOpened {
                root_label,
                current_path,
                copy_resume,
            } if root_label == self.root_label && current_path == "." => Ok(copy_resume),
            _ => Err(CHANGED.into()),
        }
    }

    fn check_entry(
        &mut self,
        dir: &str,
        name: &str,
        expected: Option<(u64, Option<u64>)>,
    ) -> Result<bool, String> {
        let resume = self.check_root()?;
        let Response::Directory { entries, path, .. } =
            self.query(Request::ListDirectory { path: dir.into() })?
        else {
            return Err(CHANGED.into());
        };
        if path != dir {
            return Err(CHANGED.into());
        }
        let entry = entries.into_iter().find(|e| e.name == name);
        match (entry, expected) {
            (None, None) => Ok(resume),
            (Some(_), None) => Err(EXISTS.into()),
            (Some(e), Some((size, modified)))
                if e.kind == DirectoryEntryKind::File
                    && e.size == size
                    && e.modified_unix_ms == modified
                    && e.path == child(dir, name) =>
            {
                Ok(resume)
            }
            _ => Err(CHANGED.into()),
        }
    }

    fn confirm_destination(
        &mut self,
        dir: &str,
        name: &str,
        expected: Option<(u64, Option<u64>)>,
        size: u64,
    ) -> Result<(), String> {
        loop {
            let generation = self.job.generation()?;
            self.check_entry(dir, name, expected)?;
            if self.job.begin_publish(generation, size)? {
                return Ok(());
            }
        }
    }

    fn read(
        &mut self,
        path: &str,
        name: &str,
        size: u64,
        mut output: Option<&mut DownloadFile>,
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
            } = self.query(Request::ReadFile {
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
                self.job.check()?;
                file.append(offset, &bytes)?;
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
        self.job.update("transfer", name, 0, size)?;
        let mut temp = DownloadFile::create(folder, name, &suffix()?)?;
        let expected = Some((size, modified));
        self.check_entry(dir, name, expected)?;
        check_receive_space(
            folder,
            size,
            &ResumePlan {
                transfer_id: String::new(),
                files: Vec::new(),
            },
        )
        .map_err(|err| err.to_string())?;
        let hash = self.read(path, name, size, Some(&mut temp))?;
        self.job.update("verify", name, 0, size)?;
        if self.local_hash(&mut temp.reader()?, size)? != hash
            || self.read(path, name, size, None)? != hash
        {
            return Err(CHANGED.into());
        }
        self.confirm_destination(dir, name, expected, size)?;
        temp.publish()?;
        Ok(name.into())
    }
}

#[cfg(test)]
mod tests;
