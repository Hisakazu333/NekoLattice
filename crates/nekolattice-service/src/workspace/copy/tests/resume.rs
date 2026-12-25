use super::*;
use crate::workspace::{DENIED, REVOKED};
use std::time::{Duration, Instant};

fn disconnect() -> ExchangeError {
    ExchangeError::Disconnected("test: connection lost".into())
}

fn wait_for(jobs: &CopyJobs, id: &str, state: CopyState) -> CopyStatus {
    let limit = Instant::now() + Duration::from_secs(3);
    loop {
        let row = jobs.status(id).expect("task disappeared");
        if row.state == state {
            return row;
        }
        if Instant::now() > limit {
            jobs.cancel(id);
            panic!("expected {state:?}: {row:?}");
        }
        std::thread::sleep(Duration::from_millis(3));
    }
}

#[test]
fn a_lost_ack_after_create_write_or_publish_is_never_a_second_mutation() {
    for fail in ["create", "before-write", "after-write", "publish", "empty"] {
        let mut f = Fixture::new();
        let local = f.local.join("src.bin");
        let data = if fail == "empty" {
            vec![]
        } else {
            vec![7; 2 * CHUNK + 9]
        };
        fs::write(&local, &data).unwrap();
        let jobs = CopyJobs::default();
        let job = jobs.start("A".into()).unwrap();
        let mut failed = false;
        let mut writes = vec![];
        let mut creations = 0;
        let mut publications = 0;
        let mut checks = 0;
        let mut copy = WorkspaceCopy {
            job: &job,
            root_label: "remote",
            request: |op| {
                let lose = match &op {
                    Request::CreateDirectory { .. } => {
                        creations += 1;
                        fail == "create"
                    }
                    Request::WriteFile { offset, .. } => {
                        if !failed && fail == "before-write" && *offset == CHUNK as u64 {
                            failed = true;
                            return Err(disconnect());
                        }
                        writes.push(*offset);
                        (fail == "after-write" && *offset == CHUNK as u64) || fail == "empty"
                    }
                    Request::InspectUpload { .. } => {
                        checks += 1;
                        false
                    }
                    Request::Rename { .. } => {
                        publications += 1;
                        fail == "publish"
                    }
                    _ => false,
                };
                let response = f.request(op)?;
                if lose && !failed {
                    failed = true;
                    Err(disconnect())
                } else {
                    Ok(response)
                }
            },
        };
        std::thread::scope(|scope| {
            scope.spawn(|| {
                let row = wait_for(&jobs, "A", CopyState::Reconnecting);
                assert!(row.wait_until_ms.is_some());
                assert_eq!(row.total, data.len() as u64);
                if fail == "publish" {
                    assert!(!jobs.cancel("A"));
                }
                assert!(jobs.control("A", CopyControl::Resume));
            });
            assert_eq!(copy.upload(".", &local).unwrap(), "src.bin");
        });
        assert!(failed);
        assert_eq!((creations, checks, publications), (1, 1, 1), "{fail}");
        let expected = if fail == "empty" {
            vec![0]
        } else {
            vec![0, CHUNK as u64, 2 * CHUNK as u64]
        };
        assert_eq!(writes, expected);
        assert_eq!(fs::read(f.remote.join("src.bin")).unwrap(), data);
        assert_eq!(fs::read_dir(&f.remote).unwrap().count(), 1);
    }
}

#[test]
fn download_keeps_the_received_prefix_and_retries_only_the_missing_chunk_in_each_pass() {
    let mut f = Fixture::new();
    let data: Vec<u8> = (0..=255).cycle().take(CHUNK * 2 + 11).collect();
    fs::write(f.remote.join("file"), &data).unwrap();
    let modified = f.modified();
    let local = f.local.clone();
    let jobs = CopyJobs::default();
    let job = jobs.start("A".into()).unwrap();
    let mut reads = vec![];
    let mut lost = 0;
    let mut copy = WorkspaceCopy {
        job: &job,
        root_label: "remote",
        request: |op| {
            if let Request::ReadFile { offset, .. } = &op {
                let phase = jobs.status("A").unwrap().phase;
                reads.push((phase, *offset));
                if *offset == CHUNK as u64
                    && matches!((phase, lost), ("transfer", 0) | ("verify", 1))
                {
                    lost += 1;
                    return Err(disconnect());
                }
            }
            f.request(op)
        },
    };
    // Exercise the real backoff twice without any clicks or another native picker.
    let out = copy.download("file", data.len() as u64, modified, &local);
    job.finish(&out);
    assert_eq!(out.unwrap(), "file");
    assert_eq!(lost, 2);
    for phase in ["transfer", "verify"] {
        let offsets = reads
            .iter()
            .filter_map(|(p, n)| (*p == phase).then_some(*n))
            .collect::<Vec<_>>();
        assert_eq!(offsets, [0, CHUNK as u64, CHUNK as u64, CHUNK as u64 * 2]);
    }
    assert_eq!(fs::read(local.join("file")).unwrap(), data);
    assert_eq!(jobs.list().unwrap()[0].state, CopyState::Completed);
    assert!(!jobs.cancel("A"));
    assert!(jobs.control("A", CopyControl::Dismiss));
    assert!(jobs.list().unwrap().is_empty());
}

#[test]
fn paused_task_retains_its_handle_while_other_tasks_start_and_cancellation_wakes_backoff() {
    let mut f = Fixture::new();
    fs::write(f.remote.join("data"), vec![1; CHUNK + 1]).unwrap();
    let modified = f.modified();
    let local = f.local.clone();
    let jobs = CopyJobs::default();
    let first = jobs.start("first".into()).unwrap();
    let mut copy = WorkspaceCopy {
        job: &first,
        root_label: "remote",
        request: |op| {
            if matches!(op, Request::ReadFile { offset, .. } if offset > 0) {
                return Err(disconnect());
            }
            f.request(op)
        },
    };
    let result = std::thread::scope(|s| {
        s.spawn(|| {
            let item = wait_for(&jobs, "first", CopyState::Reconnecting);
            assert_eq!(item.bytes, CHUNK as u64);
            assert!(jobs.control("first", CopyControl::Pause));
            assert_eq!(jobs.status("first").unwrap().state, CopyState::Paused);
            let second = jobs.start("second".into()).unwrap();
            second.update("transfer", "other", 0, 25).unwrap();
            assert_eq!(jobs.list().unwrap().len(), 2);
            assert!(jobs.cancel("first"));
            assert!(second.check().is_ok());
        });
        copy.download("data", (CHUNK + 1) as u64, modified, &local)
    });
    assert_eq!(result, Err(jobs::CANCELLED.to_owned()));
    first.finish(&result);
    assert_eq!(jobs.status("first").unwrap().state, CopyState::Cancelled);
    assert_eq!(fs::read_dir(&local).unwrap().count(), 0);
}

#[test]
fn a_removed_grant_replaced_source_or_corrupt_checkpoint_cannot_resume() {
    use nekolattice_protocol::workspace::UploadCheckpoint;
    for issue in ["revoked", "changed", "receipt", "offset"] {
        let mut f = Fixture::new();
        let src = f.local.join("data");
        fs::write(&src, vec![0; CHUNK + 1]).unwrap();
        let jobs = CopyJobs::default();
        let job = jobs.start("A".into()).unwrap();
        let mut dropped = false;
        let mut copy = WorkspaceCopy {
            job: &job,
            root_label: "remote",
            request: |op| {
                if !dropped && matches!(op, Request::WriteFile { offset: 0, .. }) {
                    f.request(op)?;
                    dropped = true;
                    if issue == "revoked" {
                        f.runtime.prune_untrusted_peers(&[]);
                    }
                    if issue == "changed" {
                        fs::rename(&src, f.local.join("old")).unwrap();
                        fs::write(&src, vec![9; CHUNK + 1]).unwrap();
                    }
                    return Err(disconnect());
                }
                assert!(!matches!(op, Request::Rename { .. }));
                let mut response = f.request(op)?;
                if let Response::UploadState {
                    checkpoint: UploadCheckpoint::Staging { written, sha256 },
                } = &mut response
                {
                    if issue == "receipt" {
                        sha256.clear();
                    }
                    if issue == "offset" {
                        *written = Some(42);
                    }
                }
                Ok(response)
            },
        };
        std::thread::scope(|s| {
            s.spawn(|| {
                wait_for(&jobs, "A", CopyState::Reconnecting);
                jobs.control("A", CopyControl::Resume);
            });
            assert_eq!(
                copy.upload(".", &src).unwrap_err(),
                if issue == "revoked" { REVOKED } else { CHANGED }
            );
        });
        assert_eq!(fs::read_dir(f.remote.clone()).unwrap().count(), 0);
    }
}

#[test]
fn a_rejection_is_final_even_if_its_text_looks_like_a_connection_failure() {
    let jobs = CopyJobs::default();
    let job = jobs.start("A".into()).unwrap();
    for err in [DENIED, "connection reset", "disk full"] {
        let mut calls = 0;
        let mut copy = WorkspaceCopy {
            job: &job,
            root_label: "remote",
            request: |_| {
                calls += 1;
                Err(ExchangeError::Rejected(err.into()))
            },
        };
        assert_eq!(copy.check_root().unwrap_err(), err);
        assert_eq!(calls, 1);
    }
}

#[test]
fn pause_during_final_probe_requires_a_fresh_grant_and_destination_check_both_ways() {
    for upload in [false, true] {
        for revoke in [false, true] {
            let mut f = Fixture::new();
            let data = b"last directory response";
            let local = f.local.clone();
            let src = if upload { &local } else { &f.remote };
            fs::write(src.join("file"), data).unwrap();
            let modified = (!upload).then(|| f.modified()).flatten();
            let jobs = CopyJobs::default();
            let job = jobs.start("resume".into()).unwrap();
            let mut probes = 0;
            let mut copy = WorkspaceCopy {
                job: &job,
                root_label: "remote",
                request: |op| {
                    if matches!(&op, Request::ListDirectory { .. }) {
                        probes += 1;
                        if probes == 2 {
                            let answer = f.request(op);
                            assert!(jobs.control("resume", CopyControl::Pause));
                            assert_eq!(jobs.status("resume").unwrap().state, CopyState::Paused);
                            if revoke {
                                f.grant_id = "expired".into();
                            }
                            assert!(jobs.control("resume", CopyControl::Resume));
                            return answer;
                        }
                    }
                    f.request(op)
                },
            };
            let result = if upload {
                copy.upload(".", &local.join("file"))
            } else {
                copy.download("file", data.len() as u64, modified, &local)
            };
            job.finish(&result);
            let dest = if upload { &f.remote } else { &local };
            if revoke {
                assert!(result.is_err());
                assert!(!dest.join("file").exists());
                assert_eq!(jobs.status("resume").unwrap().state, CopyState::Failed);
            } else {
                assert_eq!(result.unwrap(), "file");
                assert_eq!(probes, 3);
                assert_eq!(fs::read(dest.join("file")).unwrap(), data);
            }
        }
    }
}

#[test]
fn cancelling_a_disconnected_final_download_probe_never_publishes_or_leaves_a_partial() {
    let mut f = Fixture::new();
    fs::write(f.remote.join("file"), b"ok").unwrap();
    let local = f.local.clone();
    let modified = f.modified();
    let jobs = CopyJobs::default();
    let job = jobs.start("last".into()).unwrap();
    let mut copy = WorkspaceCopy {
        job: &job,
        root_label: "remote",
        request: |op| {
            if matches!(&op, Request::ListDirectory { .. })
                && job.status().unwrap().phase == "verify"
            {
                return Err(disconnect());
            }
            f.request(op)
        },
    };
    let result = std::thread::scope(|s| {
        s.spawn(|| {
            wait_for(&jobs, "last", CopyState::Reconnecting);
            assert!(jobs.cancel("last"));
        });
        copy.download("file", 2, modified, &local)
    });
    assert_eq!(result.as_ref().unwrap_err(), jobs::CANCELLED);
    job.finish(&result);
    assert_eq!(jobs.status("last").unwrap().state, CopyState::Cancelled);
    assert_eq!(fs::read_dir(local).unwrap().count(), 0);
}

#[test]
fn an_interrupted_download_never_overwrites_or_deletes_a_replacement_partial() {
    let mut f = Fixture::new();
    fs::write(f.remote.join("file"), b"ok").unwrap();
    let local = f.local.clone();
    let modified = f.modified();
    let jobs = CopyJobs::default();
    let job = jobs.start("pin".into()).unwrap();
    let mut copy = WorkspaceCopy {
        job: &job,
        root_label: "remote",
        request: |op| {
            if matches!(&op, Request::ReadFile { .. }) {
                let partial = fs::read_dir(&local)
                    .unwrap()
                    .next()
                    .unwrap()
                    .unwrap()
                    .path();
                assert!(partial
                    .file_name()
                    .unwrap()
                    .to_str()
                    .unwrap()
                    .starts_with(".nekolattice-download-"));
                fs::rename(&partial, f.base.join("old")).unwrap();
                fs::write(&partial, b"another program").unwrap();
            }
            f.request(op)
        },
    };
    let result = copy.download("file", 2, modified, &local);
    assert!(result.is_err());
    assert!(!local.join("file").exists());
    let other = fs::read_dir(&local)
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    assert_eq!(fs::read(other).unwrap(), b"another program");
    assert!(fs::read(f.base.join("old")).unwrap().is_empty());
}
