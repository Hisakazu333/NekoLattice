use super::*;
use nekolattice_protocol::{WorkspaceChange, WorkspaceChangeKind as Kind};
use std::sync::mpsc;

fn watch_changes(fixture: &mut Fixture) -> mpsc::Receiver<WorkspaceChange> {
    let (sender, receiver) = mpsc::channel();
    fixture
        .runtime
        .on_change(move |change| sender.send(change).unwrap());
    receiver
}

#[test]
fn only_successful_mutations_publish_shared_root_relative_changes() {
    let mut f = Fixture::new();
    let rx = watch_changes(&mut f);
    let id = f.grant(
        peer("A"),
        AccessLevel::ReadWriteDelete,
        Lifetime::Session,
        true,
    );
    let other = f.grant(peer("B"), AccessLevel::Read, Lifetime::Session, false);
    assert!(matches!(
        f.send("B", &other, delete("sibling")),
        Response::Error { .. }
    ));
    assert!(matches!(
        f.send("A", &id, read("note")),
        Response::FileChunk { .. }
    ));
    assert!(matches!(
        f.send("A", &id, save("secret text")),
        Response::Ack
    ));
    assert!(matches!(
        f.send("A", &id, save("stale")),
        Response::Error { .. }
    ));
    assert!(matches!(
        f.send(
            "A",
            &id,
            Request::CreateDirectory {
                path: "文档".into()
            }
        ),
        Response::Ack
    ));
    assert!(matches!(
        f.send(
            "A",
            &id,
            Request::Rename {
                path: "note".into(),
                new_path: "文档/memo".into()
            }
        ),
        Response::Ack
    ));
    assert!(matches!(
        f.send("A", &id, delete("文档/memo")),
        Response::Ack
    ));
    assert!(matches!(
        f.send("A", &id, delete("文档/memo")),
        Response::Error { .. }
    ));
    let changes: Vec<_> = rx.try_iter().collect();
    let summary: Vec<_> = changes
        .iter()
        .map(|c| (c.operation, c.path.as_str(), c.previous_path.as_deref()))
        .collect();
    assert_eq!(
        summary,
        [
            (Kind::Save, "sub/note", None),
            (Kind::CreateDirectory, "sub/文档", None),
            (Kind::Rename, "sub/文档/memo", Some("sub/note")),
            (Kind::Delete, "sub/文档/memo", None),
        ]
    );
    assert!(changes.iter().all(|c| c.changed_at_ms > 0));
    assert!(f
        .runtime
        .audit()
        .iter()
        .any(|r| r.outcome == Outcome::Conflict));
}

#[test]
fn repeated_text_save_is_acknowledged_and_audited_without_another_change() {
    let mut f = Fixture::new();
    let rx = watch_changes(&mut f);
    let id = f.grant(peer("A"), AccessLevel::ReadWrite, Lifetime::Session, true);

    // The first reply may have been lost. Retry with the same original base version.
    assert_eq!(f.send("A", &id, save("updated")), Response::Ack);
    let event = rx.try_recv().unwrap();
    assert_eq!(event.operation, Kind::Save);
    assert_eq!(event.path, "sub/note");
    assert_eq!(f.send("A", &id, save("updated")), Response::Ack);
    let saves = f
        .runtime
        .audit()
        .iter()
        .filter(|r| r.operation == Operation::Save && r.outcome == Outcome::Allowed)
        .count();
    assert_eq!(saves, 2);
    assert_eq!(rx.try_iter().count(), 0, "the retry made no change");

    // A real edit at the same path must still reach the subscriber.
    let edit = Request::SaveFile {
        path: "note".into(),
        expected_sha256: Some(nekolattice_storage::workspace::content_version(b"updated")),
        bytes: b"initial".to_vec(),
    };
    assert_eq!(f.send("A", &id, edit), Response::Ack);
    assert_eq!(rx.try_recv().unwrap().operation, Kind::Save);
    assert_eq!(rx.try_iter().count(), 0);
}

#[test]
fn unchanged_text_requires_write_access_and_does_not_hide_conflicts() {
    let mut f = Fixture::new();
    let rx = watch_changes(&mut f);
    let writer = f.grant(peer("A"), AccessLevel::ReadWrite, Lifetime::Session, true);
    let reader = f.grant(peer("B"), AccessLevel::Read, Lifetime::Session, true);

    assert!(matches!(
        f.send("B", &reader, save("initial")),
        Response::Error { .. }
    ));
    assert_eq!(f.runtime.audit().front().unwrap().outcome, Outcome::Denied);
    assert_eq!(f.send("A", &writer, save("initial")), Response::Ack);
    assert_eq!(rx.try_iter().count(), 0);

    fs::write(f.base.join("chosen/sub/note"), "local edit").unwrap();
    assert!(matches!(
        f.send("A", &writer, save("stale")),
        Response::Error { .. }
    ));
    assert_eq!(
        f.runtime.audit().front().unwrap().outcome,
        Outcome::Conflict
    );
    assert_eq!(
        fs::read(f.base.join("chosen/sub/note")).unwrap(),
        b"local edit"
    );
    assert_eq!(rx.try_iter().count(), 0);
}

#[test]
fn an_empty_create_publishes_once_and_cannot_overwrite_an_existing_file() {
    let mut f = Fixture::new();
    let rx = watch_changes(&mut f);
    let id = f.grant(peer("A"), AccessLevel::ReadWrite, Lifetime::Session, true);
    let create = || Request::SaveFile {
        path: "blank".into(),
        expected_sha256: None,
        bytes: vec![],
    };
    assert_eq!(f.send("A", &id, create()), Response::Ack);
    assert_eq!(rx.try_recv().unwrap().path, "sub/blank");
    assert!(matches!(f.send("A", &id, create()), Response::Error { .. }));
    assert!(fs::read(f.base.join("chosen/sub/blank"))
        .unwrap()
        .is_empty());
    assert_eq!(rx.try_iter().count(), 0);
}
