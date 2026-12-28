use super::*;
use nekolattice_protocol::WorkspaceChangeKind as Kind;
use std::sync::mpsc;

#[test]
fn only_successful_mutations_publish_shared_root_relative_changes() {
    let mut f = Fixture::new();
    let (tx, rx) = mpsc::channel();
    f.runtime.on_change(move |change| tx.send(change).unwrap());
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
