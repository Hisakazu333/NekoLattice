//! Enforce levels on the target, including every chunk. A read/write upload
//! may only clean up the staging directory this exact grant created.
use super::*;
use nekolattice_protocol::workspace::{MAX_FILE_CHUNK_BYTES, MAX_FILE_READ_BYTES};
use nekolattice_storage::workspace::{is_upload_payload, PayloadId, CONFLICT};

pub(super) struct Upload {
    grant: String,
    folder: String,
    last: u64,
    staging: RemoteFileSystem,
    written: Option<(u64, PayloadId)>,
}

impl Upload {
    fn verify(&self, fs: &RemoteFileSystem) -> Result<(), String> {
        // Staging names alone are not capabilities. Do not read, append, move
        // or remove an object that the target replaced after the last chunk.
        self.staging.validate().map_err(|_| DENIED)?;
        if fs.resolve_directory(&self.folder).map_err(|_| DENIED)?
            != Path::new(&self.staging.id().path)
        {
            return Err(DENIED.into());
        }
        if let Some((_, expected)) = &self.written {
            let current = fs
                .payload_id(&format!("{}/payload", self.folder))
                .map_err(|_| DENIED)?;
            if expected != &current {
                return Err(DENIED.into());
            }
        }
        Ok(())
    }
}

fn reserved(path: &str) -> bool {
    path.split('/').any(|name| {
        let lower = name.to_ascii_lowercase();
        lower.starts_with(".nekolattice-upload-")
            || lower.starts_with(".nekolattice-download-")
            || (lower.starts_with('.')
                && lower.contains(".nekolattice-")
                && lower.ends_with(".tmp"))
    })
}

pub(super) fn audit_path(req: &Request) -> Option<&str> {
    match req {
        Request::ListDirectory { path }
        | Request::ReadFile { path, .. }
        | Request::WriteFile { path, .. }
        | Request::SaveFile { path, .. }
        | Request::CreateDirectory { path }
        | Request::Delete { path, .. } => Some(path),
        Request::Rename { new_path, .. } => Some(new_path),
        _ => None,
    }
}

pub(super) fn operation(req: &Request) -> Operation {
    match req {
        Request::ListDirectory { .. } => Operation::List,
        Request::ReadFile { .. } => Operation::Read,
        Request::SaveFile { .. } => Operation::Save,
        Request::WriteFile { .. } => Operation::Upload,
        Request::CreateDirectory { .. } => Operation::CreateDirectory,
        Request::Rename { path, .. } if is_upload_payload(path) => Operation::Upload,
        Request::Rename { .. } => Operation::Rename,
        Request::Delete { .. } => Operation::Delete,
        Request::RequestAccess { .. } => Operation::Request,
        Request::StartTerminal { .. } | Request::ClaimTerminal { .. } => Operation::TerminalRequest,
        Request::CloseTerminal { .. } => Operation::TerminalEnd,
        _ => Operation::Access,
    }
}

impl RemoteAccessRuntime {
    pub(super) fn file_action(
        &mut self,
        peer: &Peer,
        grant: &Grant,
        fs: &RemoteFileSystem,
        req: Request,
    ) -> Result<Response, String> {
        let op = operation(&req);
        let path = audit_path(&req).map(str::to_owned);
        let previous = match &req {
            Request::Rename { path, .. } if op == Operation::Rename => Some(path.clone()),
            _ => None,
        };
        // Keep an uninterrupted download from evicting all grant and revoke
        // records. A different reader/path, offset zero, or any failure logs again.
        let continuation = matches!(&req, Request::ReadFile { offset, .. } if *offset != 0)
            && self.audit().front().is_some_and(|last| {
                last.device_id == peer.device_id
                    && last.fingerprint == peer.fingerprint
                    && last.operation == Operation::Read
                    && last.outcome == Outcome::Allowed
                    && last.path == path
                    && now().saturating_sub(last.at_ms) < 30_000
            });
        let result = self.perform(grant, fs, req);
        let outcome = match result.as_ref().err().map(String::as_str) {
            None => Outcome::Allowed,
            Some(CONFLICT) => Outcome::Conflict,
            Some(DENIED | REVOKED) => Outcome::Denied,
            Some(_) => Outcome::Failed,
        };
        // Record a completed publication once, not a separate 'change' for every
        // staging chunk, readback, or cleanup. Denials and failures always count.
        if outcome != Outcome::Allowed || (!continuation && !path.as_deref().is_some_and(reserved))
        {
            self.record_paths(
                peer,
                op,
                outcome,
                Some(grant.level),
                path.as_deref(),
                previous.as_deref(),
            )?;
        }
        result
    }

    fn perform(
        &mut self,
        grant: &Grant,
        fs: &RemoteFileSystem,
        req: Request,
    ) -> Result<Response, String> {
        if grant.level == AccessLevel::Read
            && !matches!(
                req,
                Request::ListDirectory { .. } | Request::ReadFile { .. }
            )
        {
            return Err(DENIED.into());
        }
        if let Some(path) = audit_path(&req) {
            relative_path_to_path(path).map_err(|_| DENIED)?;
        }
        match req {
            Request::ListDirectory { path } if !reserved(&path) => {
                let (mut entries, truncated) = fs.list_directory(&path)?;
                entries.retain(|entry| !reserved(&entry.path));
                return Ok(Response::Directory {
                    path,
                    entries,
                    truncated,
                });
            }
            Request::ReadFile {
                path,
                offset,
                max_bytes,
            } => {
                if reserved(&path) && self.owned_payload(grant, fs, &path)?.written.is_none() {
                    return Err(DENIED.into());
                }
                if max_bytes > MAX_FILE_READ_BYTES {
                    return Err("单次读取不能超过 256 KiB".into());
                }
                let (bytes, eof, total_bytes) = fs.read_file_chunk(&path, offset, max_bytes)?;
                return Ok(Response::FileChunk {
                    path,
                    offset,
                    bytes,
                    eof,
                    total_bytes,
                });
            }
            Request::SaveFile {
                path,
                expected_sha256,
                bytes,
            } if !reserved(&path) => {
                fs.save_text(&path, expected_sha256.as_deref(), &bytes)?;
            }
            Request::CreateDirectory { path } => {
                if reserved(&path) {
                    if self.uploads.len() >= 16
                        || !is_upload_payload(&format!("{path}/payload"))
                        || path
                            .rsplit_once('/')
                            .is_some_and(|(parent, _)| reserved(parent))
                    {
                        return Err(DENIED.into());
                    }
                    fs.create_directory(&path)?;
                    let staging = RemoteFileSystem::open(fs.resolve_directory(&path)?)?;
                    self.uploads.push(Upload {
                        staging,
                        grant: grant.id.clone(),
                        folder: path,
                        last: now(),
                        written: None,
                    });
                } else {
                    fs.create_directory(&path)?;
                }
            }
            Request::WriteFile {
                path,
                offset,
                truncate,
                bytes,
            } => {
                let u = self.owned_payload(grant, fs, &path)?;
                if u.written.as_ref().map_or(0, |v| v.0) != offset
                    || truncate != u.written.is_none()
                    || bytes.len() > MAX_FILE_CHUNK_BYTES as usize
                {
                    return Err(DENIED.into());
                }
                if truncate {
                    fs.create_payload(&path, &bytes)?;
                } else {
                    fs.write_file_chunk(&path, offset, false, &bytes)?;
                }
                u.written = Some((offset + bytes.len() as u64, fs.payload_id(&path)?));
                u.last = now();
            }
            Request::Rename { path, new_path } if !reserved(&new_path) => {
                if reserved(&path) {
                    let u = self.owned_payload(grant, fs, &path)?;
                    if u.written.is_none() {
                        return Err(DENIED.into());
                    }
                    fs.rename(&path, &new_path)?;
                    u.written = None;
                } else {
                    relative_path_to_path(&path).map_err(|_| DENIED)?;
                    fs.rename(&path, &new_path)?;
                }
            }
            Request::Delete { path, recursive } if reserved(&path) => {
                if recursive {
                    return Err(DENIED.into());
                }
                if is_upload_payload(&path) {
                    let u = self.owned_payload(grant, fs, &path)?;
                    if u.written.is_none() {
                        return Err(DENIED.into());
                    }
                    fs.delete(&path, false)?;
                    u.written = None;
                } else {
                    let index = self
                        .uploads
                        .iter()
                        .position(|s| s.grant == grant.id && s.folder == path)
                        .ok_or(DENIED)?;
                    self.uploads[index].verify(fs)?;
                    fs.delete(&path, false)?;
                    self.uploads.remove(index);
                }
            }
            Request::Delete { path, recursive } if grant.level == AccessLevel::ReadWriteDelete => {
                fs.delete(&path, recursive)?;
            }
            _ => return Err(DENIED.into()),
        }
        Ok(Response::Ack)
    }

    fn owned_payload(
        &mut self,
        grant: &Grant,
        fs: &RemoteFileSystem,
        path: &str,
    ) -> Result<&mut Upload, String> {
        let folder = path.strip_suffix("/payload").ok_or(DENIED)?;
        let upload = self
            .uploads
            .iter_mut()
            .find(|s| s.grant == grant.id && s.folder == folder)
            .ok_or(DENIED)?;
        upload.verify(fs)?;
        Ok(upload)
    }

    pub(super) fn drop_grant_uploads(&mut self, g: &Grant) {
        let root = self.scope(g).ok();
        self.uploads.retain(|upload| {
            if upload.grant != g.id {
                return true;
            }
            if let Some(fs) = &root {
                cleanup(fs, upload);
            }
            false
        });
    }

    pub(super) fn prune_uploads(&mut self, at: u64) {
        let mut i = 0;
        while i < self.uploads.len() {
            if at.saturating_sub(self.uploads[i].last) < 120_000 {
                i += 1;
                continue;
            }
            let upload = self.uploads.remove(i);
            if let Some(g) = self.journal.grants.iter().find(|g| g.id == upload.grant) {
                if let Ok(fs) = self.scope(g) {
                    cleanup(&fs, &upload);
                }
            }
        }
    }
}

fn cleanup(fs: &RemoteFileSystem, upload: &Upload) {
    if upload.verify(fs).is_err() {
        return;
    }
    if upload.written.is_some() {
        let _ = fs.delete(&format!("{}/payload", upload.folder), false);
    }
    let _ = fs.delete(&upload.folder, false);
}
