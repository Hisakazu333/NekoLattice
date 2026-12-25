mod changes;
mod persistence;
mod terminals;
use super::*;
use std::fs;

fn peer(id: &str) -> Peer {
    Peer {
        device_id: id.into(),
        name: format!("Device {id}"),
        public_key: format!("key-{id}"),
        fingerprint: format!("pin-{id}"),
        paired_at_ms: 4,
    }
}

struct Fixture {
    base: std::path::PathBuf,
    cfg: RemoteAccessHostConfig,
    runtime: RemoteAccessRuntime,
}

impl Fixture {
    fn new() -> Self {
        let base = std::env::temp_dir().join(format!("workspace-{}", token().unwrap()));
        fs::create_dir_all(base.join("chosen/sub")).unwrap();
        fs::create_dir(base.join("private")).unwrap();
        fs::write(base.join("chosen/sub/note"), "initial").unwrap();
        fs::write(base.join("chosen/sibling"), "unshared").unwrap();
        let cfg = RemoteAccessHostConfig {
            enabled: true,
            shared_root: Some(base.join("chosen").display().to_string()),
            terminal_enabled: true,
        };
        let mut f = Self {
            base,
            cfg,
            runtime: RemoteAccessRuntime::new(),
        };
        f.restart();
        f
    }

    fn restart(&mut self) {
        let journal = Journal::open(&self.base.join("private"), "owner".into()).unwrap();
        self.runtime = RemoteAccessRuntime::with_journal(journal);
        self.runtime.configure(&self.cfg);
        self.runtime.prune_untrusted_peers(&[peer("A"), peer("B")]);
    }

    fn grant(&mut self, p: Peer, level: AccessLevel, term: Lifetime, sub: bool) -> String {
        let previous = self
            .runtime
            .journal
            .grants
            .iter()
            .find(|g| g.peer.matches(&p))
            .map(|g| g.id.clone());
        let pending = self
            .runtime
            .pending
            .iter()
            .find(|r| r.peer.matches(&p) && r.grant_id.is_none());
        let edit = Decision::Grant {
            epoch: self.runtime.epoch.clone(),
            device_id: p.device_id.clone(),
            fingerprint: p.fingerprint.clone(),
            paired_at_ms: p.paired_at_ms,
            previous,
            request_id: pending.map(|r| r.request_id.clone()),
            level,
            lifetime: term,
            pick_subfolder: sub,
        };
        let picked = self.base.join("chosen/sub");
        self.runtime
            .decide(edit, &[peer("A"), peer("B")], sub.then_some(&picked))
            .unwrap();
        self.runtime.journal.grants.last().unwrap().id.clone()
    }

    fn send(&mut self, who: &str, id: &str, request: Request) -> Response {
        self.runtime.handle(
            &peer(who),
            WorkspaceCall::WorkspaceV2 {
                grant_id: (!id.is_empty()).then(|| id.to_string()),
                request,
            },
        )
    }
    fn ask(&mut self, who: &str) -> Response {
        self.send(
            who,
            "",
            Request::RequestAccess {
                level: AccessLevel::ReadWrite,
                reason: "private reason".into(),
            },
        )
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.base);
    }
}

fn list() -> Request {
    Request::ListDirectory { path: ".".into() }
}
fn read(path: &str) -> Request {
    Request::ReadFile {
        path: path.into(),
        offset: 0,
        max_bytes: 100,
    }
}
fn delete(path: &str) -> Request {
    Request::Delete {
        path: path.into(),
        recursive: false,
    }
}
fn save(value: &str) -> Request {
    Request::SaveFile {
        path: "note".into(),
        expected_sha256: Some(nekolattice_storage::workspace::content_version(b"initial")),
        bytes: value.as_bytes().to_vec(),
    }
}

#[test]
fn each_peer_sees_only_its_own_directory_and_level() {
    let mut f = Fixture::new();
    assert!(matches!(
        f.send("B", "", Request::GetWorkspace),
        Response::Locked { pending: None, .. }
    ));
    let id = f.grant(peer("A"), AccessLevel::Read, Lifetime::Session, true);
    let other = f.grant(
        peer("B"),
        AccessLevel::ReadWriteDelete,
        Lifetime::Hour,
        false,
    );
    assert!(
        matches!(f.send("A","",Request::GetWorkspace),Response::Granted(ref g) if g.root_label=="sub" && g.level==AccessLevel::Read)
    );
    assert!(
        matches!(f.send("A",&id,list()),Response::Directory {entries,..} if entries.len()==1 && entries[0].name=="note")
    );
    assert!(
        matches!(f.send("A",&id,read("note")),Response::FileChunk{bytes,..} if bytes==b"initial")
    );
    for bad in [
        read("../sibling"),
        read("/sibling"),
        read("sibling"),
        delete("note"),
        save("private content"),
        Request::CreateDirectory {
            path: "folder".into(),
        },
        Request::Rename {
            path: "note".into(),
            new_path: "moved".into(),
        },
    ] {
        assert!(matches!(f.send("A", &id, bad), Response::Error { .. }));
    }
    assert!(matches!(
        f.send("A", &other, delete("sibling")),
        Response::Error { .. }
    ));
    assert!(matches!(
        f.send("B", &other, delete("sibling")),
        Response::Ack
    ));
    assert!(f
        .runtime
        .audit()
        .iter()
        .any(|event| event.operation == Operation::Delete && event.outcome == Outcome::Denied));
    assert!(f
        .runtime
        .audit()
        .iter()
        .all(|event| event.path.as_deref() != Some("/sibling")));
    assert!(f.base.join("chosen/sub/note").exists());
}

#[test]
fn replacing_deleting_or_repairing_invalidates_the_old_ticket() {
    let mut f = Fixture::new();
    let a = f.grant(
        peer("A"),
        AccessLevel::ReadWriteDelete,
        Lifetime::Standing,
        true,
    );
    let new = f.grant(peer("A"), AccessLevel::Read, Lifetime::Session, true);
    assert_ne!(a, new);
    assert!(matches!(
        f.send("A", &a, delete("note")),
        Response::Error { .. }
    ));
    let mut same_name = peer("A");
    same_name.public_key = "other".into();
    assert!(matches!(
        f.runtime.handle(
            &same_name,
            WorkspaceCall::WorkspaceV2 {
                grant_id: Some(new.clone()),
                request: list()
            }
        ),
        Response::Error { .. }
    ));
    f.runtime.prune_untrusted_peers(&[same_name]);
    assert!(f.runtime.permissions().grants.is_empty());
    let mut repaired = peer("A");
    repaired.paired_at_ms += 1;
    f.grant(peer("A"), AccessLevel::Read, Lifetime::Hour, false);
    f.runtime.prune_untrusted_peers(&[repaired]);
    assert!(f.runtime.permissions().grants.is_empty());
    let id = f.grant(peer("A"), AccessLevel::Read, Lifetime::Standing, true);
    fs::rename(f.base.join("chosen/sub"), f.base.join("chosen/old")).unwrap();
    fs::create_dir(f.base.join("chosen/sub")).unwrap();
    assert!(matches!(f.send("A", &id, list()), Response::Error { .. }));
    assert!(f.runtime.permissions().grants.is_empty());
}

#[test]
fn requests_expire_and_cannot_be_spammed_or_decided_after_cancellation() {
    let mut f = Fixture::new();
    let Response::Pending(receipt) = f.ask("A") else {
        panic!()
    };
    assert_eq!(f.ask("A"), Response::Pending(receipt.clone()));
    let p = &f.runtime.permissions().pending[0];
    assert_eq!(p.fingerprint, peer("A").fingerprint);
    assert_eq!(p.name, peer("A").name);
    assert_eq!(p.reason, "private reason");
    assert!(matches!(
        f.send(
            "B",
            "",
            Request::CancelRequest {
                request_id: receipt.request_id.clone()
            }
        ),
        Response::Error { .. }
    ));
    assert_eq!(f.runtime.pending.len(), 1);
    f.runtime
        .decide(
            Decision::Decline {
                request_id: receipt.request_id.clone(),
            },
            &[peer("A")],
            None,
        )
        .unwrap();
    assert!(matches!(f.ask("A"), Response::Error { .. }));
    assert!(f
        .runtime
        .decide(
            Decision::Grant {
                epoch: f.runtime.epoch.clone(),
                device_id: "A".into(),
                fingerprint: peer("A").fingerprint,
                paired_at_ms: 4,
                previous: None,
                request_id: Some(receipt.request_id),
                level: AccessLevel::Read,
                lifetime: Lifetime::Standing,
                pick_subfolder: false
            },
            &[peer("A")],
            None
        )
        .is_err());
    let Response::Pending(r) = f.ask("B") else {
        panic!()
    };
    f.runtime.expire(r.expires_at_ms);
    assert!(f.runtime.permissions().pending.is_empty());
    assert!(f.runtime.permissions().grants.is_empty());
    assert!(f
        .runtime
        .audit()
        .iter()
        .any(|v| v.outcome == Outcome::Expired));
}

#[test]
fn durable_grants_and_local_audit_have_distinct_lifetimes() {
    let mut f = Fixture::new();
    assert!(matches!(f.ask("A"), Response::Pending(_)));
    let a = f.grant(peer("A"), AccessLevel::ReadWrite, Lifetime::Standing, true);
    let b = f.grant(peer("B"), AccessLevel::Read, Lifetime::Session, false);
    assert_eq!(f.send("A", &a, save("confidential body")), Response::Ack);
    assert_eq!(f.send("A", &a, save("confidential body")), Response::Ack);
    assert!(
        matches!(f.send("A",&a,save("different")),Response::Error{message} if message==nekolattice_storage::workspace::CONFLICT)
    );
    assert!(matches!(
        f.send("A", &a, delete("note")),
        Response::Error { .. }
    ));
    f.restart();
    assert!(matches!(f.send("B", &b, list()), Response::Error { .. }));
    assert!(matches!(
        f.send("A", &a, list()),
        Response::Directory { .. }
    ));
    assert!(f
        .runtime
        .audit()
        .iter()
        .any(|e| e.outcome == Outcome::Conflict));
    let raw = fs::read_to_string(f.base.join("private/workspace-access.json")).unwrap();
    assert!(!raw.contains("confidential body") && !raw.contains("private reason"));
    f.runtime
        .decide(Decision::ClearAudit, &[peer("A")], None)
        .unwrap();
    f.restart();
    assert!(f.runtime.audit().is_empty());
    assert_eq!(f.runtime.permissions().grants.len(), 1);
    f.cfg.set_enabled(false);
    f.runtime.configure(&f.cfg);
    f.cfg.set_enabled(true);
    f.restart();
    assert!(f.runtime.permissions().grants.is_empty());
    assert!(f
        .runtime
        .audit()
        .iter()
        .any(|e| e.operation == Operation::Revoke));
}

#[test]
fn interrupted_upload_cannot_continue_or_clean_unrelated_files() {
    let mut f = Fixture::new();
    let id = f.grant(peer("A"), AccessLevel::ReadWrite, Lifetime::Hour, true);
    let folder = format!(".nekolattice-upload-{}", token().unwrap());
    let payload = format!("{folder}/payload");
    let chunk = || Request::WriteFile {
        path: payload.clone(),
        offset: 0,
        truncate: true,
        bytes: vec![1, 2],
    };
    assert!(matches!(f.send("A", &id, chunk()), Response::Error { .. }));
    assert_eq!(
        f.send(
            "A",
            &id,
            Request::CreateDirectory {
                path: folder.clone()
            }
        ),
        Response::Ack
    );
    assert_eq!(f.send("A", &id, chunk()), Response::Ack);
    assert!(matches!(
        f.send(
            "A",
            &id,
            Request::WriteFile {
                path: "note".into(),
                offset: 0,
                truncate: true,
                bytes: vec![]
            }
        ),
        Response::Error { .. }
    ));
    let end = f.runtime.permissions().grants[0].expires_at_ms.unwrap();
    f.runtime.expire(end);
    assert!(!f.base.join("chosen/sub").join(&folder).exists());
    assert!(matches!(f.send("A", &id, chunk()), Response::Error { .. }));
    assert!(matches!(f.send("A", &id, list()), Response::Error { .. }));
    assert_eq!(
        fs::read(f.base.join("chosen/sub/note")).unwrap(),
        b"initial"
    );
}

#[test]
fn replaced_staging_data_is_never_read_appended_or_removed_by_an_old_grant() {
    for replace_directory in [false, true] {
        let mut f = Fixture::new();
        let id = f.grant(peer("A"), AccessLevel::ReadWrite, Lifetime::Hour, true);
        let folder = format!(".nekolattice-upload-{}", token().unwrap());
        let payload = format!("{folder}/payload");
        let root = f.base.join("chosen/sub");
        let dir = root.join(&folder);
        let file = root.join(&payload);
        let chunk = |offset| Request::WriteFile {
            path: payload.clone(),
            offset,
            truncate: offset == 0,
            bytes: vec![1, 2],
        };
        assert_eq!(
            f.send(
                "A",
                &id,
                Request::CreateDirectory {
                    path: folder.clone()
                }
            ),
            Response::Ack
        );
        assert_eq!(f.send("A", &id, chunk(0)), Response::Ack);
        if replace_directory {
            fs::rename(&dir, root.join("staging-backup")).unwrap();
            fs::create_dir(&dir).unwrap();
        } else {
            fs::rename(&file, dir.join("original")).unwrap();
        }
        fs::write(&file, b"AB").unwrap();
        for req in [
            Request::ReadFile {
                path: payload.clone(),
                offset: 0,
                max_bytes: 2,
            },
            chunk(2),
            Request::Rename {
                path: payload.clone(),
                new_path: "published".into(),
            },
            delete(&payload),
        ] {
            assert!(matches!(f.send("A", &id, req), Response::Error{message} if message==DENIED));
        }
        f.runtime
            .decide(Decision::Revoke { grant_id: id }, &[peer("A")], None)
            .unwrap();
        assert_eq!(fs::read(file).unwrap(), b"AB");
    }
}

#[test]
fn scope_picker_cannot_silently_broaden_access() {
    let f = Fixture::new();
    let root = f.runtime.root().unwrap();
    assert!(root.subdirectory(&f.base.join("chosen")).is_err());
    assert!(root.subdirectory(&f.base.join("private")).is_err());
    assert!(root.subdirectory(&f.base.join("chosen/sub")).is_ok());
    let private = f.base.join("private");
    fs::create_dir_all(private.join("child")).unwrap();
    for selected in [f.base.clone(), private.clone(), private.join("child")] {
        assert!(RemoteFileSystem::open(selected)
            .unwrap()
            .check_private_dir(&private)
            .is_err());
    }
}
