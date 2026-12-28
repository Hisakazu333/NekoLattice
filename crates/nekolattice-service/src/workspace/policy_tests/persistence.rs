use super::*;

#[test]
fn changing_the_target_identity_invalidates_permanent_access_even_if_restored() {
    let mut f = Fixture::new();
    let id = f.grant(peer("A"), AccessLevel::Read, Lifetime::Standing, false);
    let next = Journal::open(&f.base.join("private"), "replacement".into()).unwrap();
    assert!(next.grants.is_empty());
    f.restart();
    assert!(f.runtime.permissions().grants.is_empty());
    assert!(matches!(f.send("A", &id, list()), Response::Error { .. }));
}

#[test]
fn failed_durable_revoke_never_reactivates_a_stale_snapshot() {
    let mut f = Fixture::new();
    let id = f.grant(
        peer("A"),
        AccessLevel::ReadWriteDelete,
        Lifetime::Standing,
        false,
    );
    let dir = f.base.join("private");
    let memory = &mut f.runtime.journal;
    // Force the real write error path by exceeding the snapshot size limit.
    memory.grants[0].peer.name = "x".repeat(8 * 1024 * 1024);
    assert!(memory.persist().is_err());
    assert!(memory.grants.is_empty());
    assert!(memory.check().is_err());
    assert!(!dir.join("workspace-access.json").exists());
    assert!(dir.join("workspace-access.revoked.json").exists());
    f.restart();
    assert!(!dir.join("workspace-access.revoked.json").exists());
    assert!(matches!(f.send("A", &id, list()), Response::Error { .. }));
    assert!(f.runtime.permissions().grants.is_empty());
    assert!(f
        .runtime
        .audit()
        .iter()
        .any(|e| e.operation == Operation::Grant));
}

#[test]
fn invalid_or_future_ledger_blocks_requests_and_never_overwrites_the_original() {
    let mut f = Fixture::new();
    let dir = f.base.join("private");
    let path = dir.join("workspace-access.json");
    for raw in [
        "{",
        r#"{"schema":900,"owner":"owner","grants":[],"audit":[]}"#,
    ] {
        fs::write(&path, raw).unwrap();
        let journal = Journal::open(&dir, "owner".into()).unwrap_or_else(Journal::blocked);
        assert!(journal.check().is_err());
        f.runtime = RemoteAccessRuntime::with_journal(journal);
        f.runtime.configure(&f.cfg);
        assert!(f.runtime.shared_root_error().is_some());
        assert!(matches!(f.ask("A"), Response::Error { .. }));
        assert!(f.runtime.permissions().pending.is_empty());
        assert_eq!(fs::read_to_string(&path).unwrap(), raw);
    }
}

#[test]
fn audit_is_private_bounded_and_clear_does_not_change_scope() {
    let mut f = Fixture::new();
    let id = f.grant(peer("A"), AccessLevel::Read, Lifetime::Standing, true);
    let mut ledger = Journal::default();
    let mut event = f.runtime.audit()[0].clone();
    for i in 0..625 {
        event.at_ms = i;
        ledger.record(event.clone()).unwrap();
    }
    assert_eq!(ledger.entries().len(), 500);
    assert_eq!(ledger.entries()[0].at_ms, 624);
    assert_eq!(ledger.entries()[499].at_ms, 125);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(f.base.join("private/workspace-access.json"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
    }
    f.runtime
        .decide(Decision::ClearAudit, &[peer("A")], None)
        .unwrap();
    f.restart();
    assert!(f.runtime.audit().is_empty());
    let Response::Directory { entries, .. } = f.send("A", &id, list()) else {
        panic!()
    };
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].name, "note");
}

#[test]
fn audit_groups_sequential_read_chunks_and_keeps_both_rename_paths() {
    let mut f = Fixture::new();
    let id = f.grant(peer("A"), AccessLevel::ReadWrite, Lifetime::Standing, true);
    let part = |offset| Request::ReadFile {
        path: "note".into(),
        offset,
        max_bytes: 1,
    };
    for pos in 0..6 {
        assert!(matches!(
            f.send("A", &id, part(pos)),
            Response::FileChunk { .. }
        ));
    }
    assert_eq!(
        f.runtime
            .audit()
            .iter()
            .filter(|e| e.operation == Operation::Read)
            .count(),
        1
    );
    assert!(matches!(
        f.send("A", &id, part(0)),
        Response::FileChunk { .. }
    ));
    assert_eq!(
        f.runtime
            .audit()
            .iter()
            .filter(|e| e.operation == Operation::Read)
            .count(),
        2
    );
    let change = Request::Rename {
        path: "note".into(),
        new_path: "notes.md".into(),
    };
    assert_eq!(f.send("A", &id, change), Response::Ack);
    f.restart();
    let event = &f.runtime.audit()[0];
    assert_eq!(event.operation, Operation::Rename);
    assert_eq!(event.previous_path.as_deref(), Some("note"));
    assert_eq!(event.path.as_deref(), Some("notes.md"));
}
