//! Enforce levels on the target, including every chunk. A read/write upload
//! may only clean up the staging directory this exact grant created.
use super::*;
use nekolattice_protocol::workspace::{
    UploadCheckpoint, MAX_FILE_CHUNK_BYTES, MAX_FILE_READ_BYTES,
};
use nekolattice_storage::workspace::{is_upload_payload, PayloadId, SaveOutcome, CONFLICT};
use sha2::{Digest, Sha256};

pub(super) struct Upload {
    grant: String,
    folder: String,
    last: u64,
    staging: RemoteFileSystem,
    written: Option<(u64, PayloadId)>,
    hash: Sha256,
    published: Option<String>,
}

impl Upload {
    fn checkpoint(&self) -> UploadCheckpoint {
        let sha256 = hex::encode(self.hash.clone().finalize());
        match &self.published {
            Some(destination) => UploadCheckpoint::Published {
                destination: destination.clone(),
                sha256,
            },
            None => UploadCheckpoint::Staging {
                written: self.written.as_ref().map(|w| w.0),
                sha256,
            },
        }
    }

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
        | Request::InspectUpload { path }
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
        Request::WriteFile { .. } | Request::InspectUpload { .. } => Operation::Upload,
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

enum FileOutcome {
    Changed,
    Reply(Response),
}

impl FileOutcome {
    fn into_response(self) -> Response {
        match self {
            Self::Changed => Response::Ack,
            Self::Reply(response) => response,
        }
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
            if matches!(result, Ok(FileOutcome::Changed)) {
                self.notify_change(grant, op, path.as_deref(), previous.as_deref());
            }
        }
        result.map(FileOutcome::into_response)
    }

    fn perform(
        &mut self,
        grant: &Grant,
        fs: &RemoteFileSystem,
        req: Request,
    ) -> Result<FileOutcome, String> {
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
                return Ok(FileOutcome::Reply(Response::Directory {
                    path,
                    entries,
                    truncated,
                }));
            }
            Request::ReadFile {
                path,
                offset,
                max_bytes,
            } => {
                if reserved(&path) {
                    let upload = self.owned_payload(grant, fs, &path)?;
                    if upload.written.is_none() {
                        return Err(DENIED.into());
                    }
                    // A long verification pass is still activity.
                    upload.last = now();
                }
                if max_bytes > MAX_FILE_READ_BYTES {
                    return Err("单次读取不能超过 256 KiB".into());
                }
                let (bytes, eof, total_bytes) = fs.read_file_chunk(&path, offset, max_bytes)?;
                return Ok(FileOutcome::Reply(Response::FileChunk {
                    path,
                    offset,
                    bytes,
                    eof,
                    total_bytes,
                }));
            }
            Request::SaveFile {
                path,
                expected_sha256,
                bytes,
            } if !reserved(&path) => {
                let saved = fs.save_text_with_outcome(&path, expected_sha256.as_deref(), &bytes)?;
                if saved == SaveOutcome::Unchanged {
                    return Ok(FileOutcome::Reply(Response::Ack));
                }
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
                        hash: Sha256::new(),
                        published: None,
                    });
                } else {
                    fs.create_directory(&path)?;
                }
            }
            Request::InspectUpload { path } if is_upload_payload(&path) => {
                let folder = path.strip_suffix("/payload").ok_or(DENIED)?;
                // Never disclose the existence of another grant's staging area.
                let checkpoint = match self
                    .uploads
                    .iter()
                    .find(|u| u.grant == grant.id && u.folder == folder)
                {
                    Some(u) => {
                        u.verify(fs)?;
                        u.checkpoint()
                    }
                    None => UploadCheckpoint::Missing,
                };
                return Ok(FileOutcome::Reply(Response::UploadState { checkpoint }));
            }
            Request::WriteFile {
                path,
                offset,
                truncate,
                bytes,
            } => {
                let u = self.owned_payload(grant, fs, &path)?;
                if u.published.is_some()
                    || u.written.as_ref().map_or(0, |v| v.0) != offset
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
                u.hash.update(&bytes);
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
                    // Keep proof until the initiating job removes its empty staging folder.
                    u.published = Some(new_path);
                    u.last = now();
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
                    u.hash = Sha256::new();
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
        Ok(FileOutcome::Changed)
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
            if at.saturating_sub(self.uploads[i].last) < 15 * 60 * 1_000 {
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
