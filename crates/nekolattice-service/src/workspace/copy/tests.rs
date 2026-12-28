//! Interrupted copies, concurrent changes and cleanup against the real file operations.
use super::*;
mod resume;
use crate::workspace::{Decision, Lifetime, Peer, RemoteAccessRuntime};
use nekolattice_core::RemoteAccessHostConfig;
use nekolattice_protocol::workspace::{AccessLevel, WorkspaceCall};
use std::cell::Cell;
use std::{fs, path::PathBuf};

struct Fixture {
    base: PathBuf,
    local: PathBuf,
    remote: PathBuf,
    runtime: RemoteAccessRuntime,
    peer: Peer,
    grant_id: String,
}

impl Fixture {
    fn new() -> Self {
        let base = std::env::temp_dir().join(format!("nl-copy-{}", suffix().unwrap()));
        let local = base.join("local");
        let remote = base.join("remote");
        fs::create_dir(&base).unwrap();
        fs::create_dir(&local).unwrap();
        fs::create_dir(&remote).unwrap();
        let mut runtime = RemoteAccessRuntime::new();
        runtime.configure(&RemoteAccessHostConfig {
            enabled: true,
            shared_root: Some(remote.display().to_string()),
            terminal_enabled: false,
        });
        let peer = Peer {
            device_id: "copy".into(),
            name: "copy".into(),
            fingerprint: "pin".into(),
            public_key: "key".into(),
            paired_at_ms: 1,
        };
        runtime
            .decide(
                Decision::Grant {
                    epoch: runtime.permissions().epoch,
                    device_id: peer.device_id.clone(),
                    fingerprint: peer.fingerprint.clone(),
                    paired_at_ms: 1,
                    previous: None,
                    request_id: None,
                    level: AccessLevel::ReadWrite,
                    lifetime: Lifetime::Session,
                    pick_subfolder: false,
                },
                std::slice::from_ref(&peer),
                None,
            )
            .unwrap();
        let grant_id = runtime.permissions().grants[0].id.clone();
        Self {
            peer,
            grant_id,
            base,
            local,
            remote,
            runtime,
        }
    }

    fn request(&mut self, op: Request) -> Result<Response, ExchangeError> {
        match self.runtime.handle(
            &self.peer,
            WorkspaceCall::WorkspaceV2 {
                grant_id: Some(self.grant_id.clone()),
                request: op,
            },
        ) {
            Response::Error { message } => Err(message.into()),
            value => Ok(value),
        }
    }

    fn modified(&mut self) -> Option<u64> {
        let Response::Directory { entries, .. } = self
            .request(Request::ListDirectory { path: ".".into() })
            .unwrap()
        else {
            panic!("listing")
        };
        entries[0].modified_unix_ms
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.base);
    }
}

#[test]
fn empty_files_round_trip_and_existing_names_are_preserved() {
    let mut f = Fixture::new();
    let local = f.local.clone();
    let source = local.join("zero");
    fs::write(&source, []).unwrap();
    let jobs = CopyJobs::default();
    let job = jobs.start("1".into()).unwrap();
    let mut upload = WorkspaceCopy {
        job: &job,
        root_label: "remote",
        request: |op| f.request(op),
    };
    assert_eq!(upload.upload(".", &source).unwrap(), "zero");
    drop(job);
    assert!(!jobs.cancel("1"));
    let modified = f.modified();
    let job = jobs.start("2".into()).unwrap();
    let mut download = WorkspaceCopy {
        job: &job,
        root_label: "remote",
        request: |op| f.request(op),
    };
    fs::write(&source, b"existing").unwrap();
    assert_eq!(
        download.download("zero", 0, modified, &local).unwrap_err(),
        EXISTS
    );
    assert_eq!(fs::read(&source).unwrap(), b"existing");
    assert_eq!(download.upload(".", &source).unwrap_err(), EXISTS);
    fs::remove_file(&source).unwrap();
    download.download("zero", 0, modified, &local).unwrap();
    assert!(fs::read(source).unwrap().is_empty());
    assert!(!jobs.cancel("2"));
    assert_eq!(fs::read_dir(&f.remote).unwrap().count(), 1);
}

#[test]
fn cancelling_mid_upload_only_removes_this_jobs_staging_files_and_allows_retry() {
    let mut f = Fixture::new();
    let jobs = CopyJobs::default();
    let job = jobs.start("current".into()).unwrap();
    assert!(jobs.start("other".into()).is_err());
    assert!(!jobs.cancel("other"));
    let source = f.local.join("sample");
    fs::write(&source, vec![1; CHUNK + 16]).unwrap();
    fs::write(f.remote.join("keep"), b"original").unwrap();
    let mut upload = WorkspaceCopy {
        job: &job,
        root_label: "remote",
        request: |op| {
            if matches!(op, Request::WriteFile { .. }) {
                assert_eq!(jobs.status("current").unwrap().total, (CHUNK + 16) as u64);
                assert!(jobs.cancel("current"));
            }
            assert!(!matches!(
                op,
                Request::Delete {
                    recursive: true,
                    ..
                }
            ));
            f.request(op)
        },
    };
    assert_eq!(upload.upload(".", &source).unwrap_err(), "传输已取消");
    assert_eq!(fs::read_dir(&f.remote).unwrap().count(), 1);
    assert_eq!(fs::read(f.remote.join("keep")).unwrap(), b"original");
    drop(job);
    let job = jobs.start("next".into()).unwrap();
    assert!(!jobs.cancel("current"));
    let mut upload = WorkspaceCopy {
        job: &job,
        root_label: "remote",
        request: |op| f.request(op),
    };
    upload.upload(".", &source).unwrap();
    assert_eq!(
        fs::read(f.remote.join("sample")).unwrap(),
        fs::read(source).unwrap()
    );
}

#[test]
fn a_last_instant_destination_collision_or_corrupt_readback_never_publishes_the_upload() {
    for collide in [false, true] {
        let mut f = Fixture::new();
        let jobs = CopyJobs::default();
        let job = jobs.start("job".into()).unwrap();
        let source = f.local.join("sample");
        let target = f.remote.join("sample");
        fs::write(&source, b"original").unwrap();
        let mut upload = WorkspaceCopy {
            job: &job,
            root_label: "remote",
            request: |op| {
                if matches!(op, Request::Rename { .. }) {
                    assert!(collide);
                    fs::write(&target, b"winner").unwrap();
                }
                let mut reply = f.request(op)?;
                if let Response::FileChunk { bytes, .. } = &mut reply {
                    if !collide {
                        bytes[0] ^= 1;
                    }
                }
                Ok(reply)
            },
        };
        let expected = if collide { EXISTS } else { CHANGED };
        assert_eq!(upload.upload(".", &source).unwrap_err(), expected);
        if collide {
            assert_eq!(fs::read(&target).unwrap(), b"winner");
        }
        assert_eq!(
            fs::read_dir(&f.remote).unwrap().count(),
            usize::from(collide)
        );
    }
}

#[test]
fn cancellation_truncation_invalid_chunks_or_moving_sources_leave_no_local_file() {
    for problem in [
        "cancel", "offset", "eof", "empty", "path", "size", "new", "disk", "late",
    ] {
        let mut f = Fixture::new();
        fs::write(f.remote.join("file"), b"hello").unwrap();
        let modified = f.modified();
        let local = f.local.clone();
        let jobs = CopyJobs::default();
        let job = jobs.start("a".into()).unwrap();
        let reads = Cell::new(0);
        let mut copy = WorkspaceCopy {
            job: &job,
            root_label: "remote",
            request: |op| {
                let mut reply = f.request(op)?;
                if let Response::FileChunk {
                    bytes,
                    offset,
                    path,
                    eof,
                    total_bytes,
                } = &mut reply
                {
                    reads.set(reads.get() + 1);
                    match problem {
                        "cancel" => assert!(jobs.cancel("a")),
                        "offset" => *offset += 1,
                        "eof" => *eof = false,
                        "empty" => {
                            bytes.clear();
                            *eof = false;
                        }
                        "path" => *path = "elsewhere".into(),
                        "size" => *total_bytes = 3,
                        "new" if reads.get() == 2 => bytes[2] = 0,
                        "disk" => return Err(ExchangeError::Rejected("read failed".into())),
                        "late" if reads.get() == 2 => {
                            fs::write(local.join("file"), b"other").unwrap()
                        }
                        _ => {}
                    }
                }
                Ok(reply)
            },
        };
        assert!(
            copy.download("file", 5, modified, &local).is_err(),
            "{problem}"
        );
        if problem == "late" {
            assert_eq!(fs::read(local.join("file")).unwrap(), b"other");
        }
        assert_eq!(
            fs::read_dir(&local).unwrap().count(),
            usize::from(problem == "late")
        );
    }
}

#[test]
fn invalid_paths_and_a_changed_share_cannot_start_writing() {
    let mut f = Fixture::new();
    let jobs = CopyJobs::default();
    let job = jobs.start("path".into()).unwrap();
    let local = f.local.clone();
    let mut copy = WorkspaceCopy {
        job: &job,
        root_label: "previous",
        request: |req| {
            assert!(matches!(req, Request::GetWorkspace));
            f.request(req)
        },
    };
    for path in [
        "",
        ".",
        "../secret",
        "/outside",
        "dir/../file",
        "a:b",
        "a\\b",
        "NUL.txt",
        "con",
        "file.",
        "a\nb",
        "LPT1",
        "a\u{202e}txt",
    ] {
        assert!(copy.download(path, 1, None, &local).is_err(), "{path}");
    }
    fs::write(local.join("one"), b"a").unwrap();
    assert_eq!(copy.upload(".", &local.join("one")).unwrap_err(), CHANGED);
    assert_eq!(fs::read_dir(&f.remote).unwrap().count(), 0);
}
