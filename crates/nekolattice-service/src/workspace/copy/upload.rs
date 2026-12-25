//! Never guess whether a write reached the target. Compare its authenticated
//! receipt with the two possible prefixes before sending anything again.
use super::*;
use nekolattice_protocol::workspace::UploadCheckpoint;
use std::io::Seek;

const UNKNOWN: &str = "未收到保存确认，请先检查目标文件";
const OLD_PEER: &str = "对方版本不支持上传续传，请升级后重试";

struct Stage<'a> {
    payload: &'a str,
    resumable: bool,
    source: &'a UploadSource,
}

fn digest(hash: &Sha256) -> String {
    hex::encode(hash.clone().finalize())
}

/// A request has only two valid outcomes: still at the exact old prefix, or
/// at the exact new one. This includes creating a directory and publishing.
fn accepted(
    op: &Request,
    checkpoint: UploadCheckpoint,
    before: &Sha256,
    after: &Sha256,
) -> Result<bool, String> {
    use UploadCheckpoint::{Missing, Published, Staging};
    match (op, checkpoint) {
        (Request::CreateDirectory { .. }, Missing) => Ok(false),
        (
            Request::CreateDirectory { .. },
            Staging {
                written: None,
                sha256,
            },
        ) if sha256 == digest(before) => Ok(true),
        (
            Request::WriteFile {
                offset,
                bytes,
                truncate,
                ..
            },
            Staging { written, sha256 },
        ) => {
            if written == Some(*offset + bytes.len() as u64) && sha256 == digest(after) {
                Ok(true)
            } else if written == (!*truncate).then_some(*offset) && sha256 == digest(before) {
                Ok(false)
            } else {
                Err(CHANGED.into())
            }
        }
        (
            Request::Rename { new_path, .. },
            Published {
                destination,
                sha256,
            },
        ) if destination == *new_path && sha256 == digest(after) => Ok(true),
        (
            Request::Rename { .. },
            Staging {
                written: Some(_),
                sha256,
            },
        ) if sha256 == digest(before) => Ok(false),
        (Request::Rename { .. }, _) => Err(UNKNOWN.into()),
        (_, Missing) => Err(jobs::EXPIRED.into()),
        _ => Err(CHANGED.into()),
    }
}

impl<F> WorkspaceCopy<'_, F>
where
    F: FnMut(Request) -> Result<Response, ExchangeError>,
{
    fn write_confirmed(
        &mut self,
        stage: &Stage<'_>,
        op: Request,
        before: &Sha256,
        after: &Sha256,
    ) -> Result<(), String> {
        let publish = matches!(op, Request::Rename { .. });
        loop {
            self.job.check()?;
            stage.source.validate()?;
            match (self.request)(op.clone()) {
                Ok(Response::Ack) => return Ok(()),
                Err(ExchangeError::Rejected(e)) | Ok(Response::Error { message: e }) => {
                    return Err(e)
                }
                Ok(_) => return Err("远程设备返回了无效的操作确认".into()),
                Err(ExchangeError::Disconnected(_)) if !stage.resumable => {
                    return Err(if publish { UNKNOWN } else { OLD_PEER }.into());
                }
                Err(ExchangeError::Disconnected(_)) => {}
            }
            let checkpoint = self
                .job
                .reconnect()
                .and_then(|_| {
                    self.query(Request::InspectUpload {
                        path: stage.payload.into(),
                    })
                })
                .map_err(|error| if publish { UNKNOWN.into() } else { error })?;
            let Response::UploadState { checkpoint } = checkpoint else {
                return Err(CHANGED.into());
            };
            if accepted(&op, checkpoint, before, after)? {
                return Ok(());
            }
        }
    }

    pub fn upload(&mut self, dir: &str, path: &Path) -> Result<String, String> {
        validate_directory(dir)?;
        let name = path.file_name().and_then(|s| s.to_str()).ok_or(UNSAFE)?;
        safe_name(name)?;
        let mut source = UploadSource::open(path)?;
        let size = source.size();
        self.job.update("prepare", name, 0, size)?;
        let expected = self.local_hash(source.reader(), size)?;
        source.reader().rewind().map_err(|e| e.to_string())?;
        let resumable = self.check_entry(dir, name, None)?;
        let folder = child(dir, &format!("{UPLOAD}{}", suffix()?));
        let payload = child(&folder, "payload");
        let mut hash = Sha256::new();
        let mut offset = 0;
        self.job.update("transfer", name, offset, size)?;
        let result = (|| {
            self.write_confirmed(
                &Stage {
                    payload: &payload,
                    resumable,
                    source: &source,
                },
                Request::CreateDirectory {
                    path: folder.clone(),
                },
                &hash,
                &hash,
            )?;
            loop {
                self.job.update("transfer", name, offset, size)?;
                let len = (size - offset).min(CHUNK as u64) as usize;
                let mut bytes = vec![0; len];
                source
                    .reader()
                    .read_exact(&mut bytes)
                    .map_err(|_| CHANGED)?;
                let prior = hash.clone();
                hash.update(&bytes);
                self.write_confirmed(
                    &Stage {
                        payload: &payload,
                        resumable,
                        source: &source,
                    },
                    Request::WriteFile {
                        path: payload.clone(),
                        offset,
                        truncate: offset == 0,
                        bytes,
                    },
                    &prior,
                    &hash,
                )?;
                offset += len as u64;
                if offset == size {
                    break;
                }
            }
            if expected != <[u8; 32]>::from(hash.clone().finalize())
                || self.read(&payload, name, size, None)? != expected
            {
                return Err(CHANGED.into());
            }
            self.check_entry(dir, name, None)?;
            self.job.update("publish", name, size, size)?;
            self.write_confirmed(
                &Stage {
                    payload: &payload,
                    resumable,
                    source: &source,
                },
                Request::Rename {
                    path: payload.clone(),
                    new_path: child(dir, name),
                },
                &hash,
                &hash,
            )
        })();
        // Best effort, never replay cleanup or remove the final name. The host
        // verifies ownership and retires unreachable partials on its own timer.
        if result.is_err() {
            let _ = (self.request)(Request::Delete {
                path: payload,
                recursive: false,
            });
        }
        let _ = (self.request)(Request::Delete {
            path: folder,
            recursive: false,
        });
        result.map(|()| name.into())
    }
}
