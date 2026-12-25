use super::*;

fn request() -> Request {
    Request::StartTerminal {
        session_id: String::new(),
        cwd: ".".into(),
    }
}

fn approve(f: &mut Fixture, id: &str, request_id: &str) -> Result<(), String> {
    f.runtime.decide(
        Decision::ApproveTerminal {
            grant_id: id.into(),
            request_id: request_id.into(),
        },
        &[peer("A"), peer("B")],
        None,
    )
}

fn deny(response: Response) {
    assert!(matches!(response, Response::Error { .. }));
}

#[test]
fn a_folder_grant_is_never_a_terminal_grant() {
    let mut f = Fixture::new();
    let a = f.grant(
        peer("A"),
        AccessLevel::ReadWriteDelete,
        Lifetime::Standing,
        false,
    );
    let b = f.grant(peer("B"), AccessLevel::Read, Lifetime::Session, false);
    deny(f.send("B", &a, request()));
    let Response::Pending(r) = f.send("A", &a, request()) else {
        panic!()
    };
    let ticket = || Request::ClaimTerminal {
        request_id: r.request_id.clone(),
    };
    assert_eq!(f.runtime.terminal_count(), 0);
    assert!(matches!(f.send("A", &a, ticket()), Response::Pending(_)));
    assert!(approve(&mut f, &b, &r.request_id).is_err());
    assert_eq!(f.runtime.terminal_count(), 0);
    approve(&mut f, &a, &r.request_id).unwrap();
    assert!(approve(&mut f, &a, &r.request_id).is_err());
    deny(f.send("B", &b, ticket()));
    let session = &f.runtime.permissions().sessions[0];
    assert!(!session.ready);
    let keys = || Request::TerminalInput {
        session_id: session.session_id.clone(),
        bytes: b"private input".to_vec(),
    };
    deny(f.send("B", &b, keys()));
    deny(f.send("A", &a, keys()));
    assert_eq!(f.runtime.terminal_count(), 1);
    assert_eq!(
        f.send(
            "A",
            "",
            Request::CancelRequest {
                request_id: r.request_id.clone()
            }
        ),
        Response::Ack
    );
    assert_eq!(f.runtime.terminal_count(), 0);
    deny(f.send("A", &a, ticket()));
    f.restart();
    assert!(f.runtime.permissions().pending.is_empty());
    assert_eq!(f.runtime.terminal_count(), 0);
    deny(f.send("A", &a, ticket()));
    assert!(matches!(f.send("A", &a, request()), Response::Pending(_)));
    assert!(
        !fs::read_to_string(f.base.join("private/workspace-access.json"))
            .unwrap()
            .contains("private input")
    );
}

#[test]
fn regranting_retains_no_old_pending_consent_or_terminal_reservation() {
    let mut f = Fixture::new();
    let a = f.grant(peer("A"), AccessLevel::Read, Lifetime::Session, false);
    let Response::Pending(first) = f.send("A", &a, request()) else {
        panic!()
    };
    let next = f.grant(peer("A"), AccessLevel::ReadWrite, Lifetime::Hour, true);
    assert!(f.runtime.permissions().pending.is_empty());
    assert!(approve(&mut f, &a, &first.request_id).is_err());
    let Response::Pending(second) = f.send("A", &next, request()) else {
        panic!()
    };
    approve(&mut f, &next, &second.request_id).unwrap();
    f.cfg.terminal_enabled = false;
    f.runtime.configure(&f.cfg);
    assert_eq!(f.runtime.terminal_count(), 0);
    f.cfg.terminal_enabled = true;
    f.runtime.configure(&f.cfg);
    deny(f.send(
        "A",
        &next,
        Request::ClaimTerminal {
            request_id: second.request_id,
        },
    ));
    assert!(matches!(
        f.send("A", &next, list()),
        Response::Directory { .. }
    ));
}

#[test]
fn failed_audit_clear_also_ends_every_reserved_terminal_and_pending_approval() {
    let mut f = Fixture::new();
    let id = f.grant(peer("A"), AccessLevel::Read, Lifetime::Standing, false);
    let Response::Pending(r) = f.send("A", &id, request()) else {
        panic!()
    };
    approve(&mut f, &id, &r.request_id).unwrap();
    assert!(matches!(f.ask("B"), Response::Pending(_)));
    f.runtime.journal.grants[0].peer.name = "x".repeat(8 * 1024 * 1024);
    assert!(f
        .runtime
        .decide(Decision::ClearAudit, &[peer("A"), peer("B")], None)
        .is_err());
    assert!(f.runtime.shared_root_error().is_some());
    let state = f.runtime.permissions();
    assert!(state.pending.is_empty() && state.grants.is_empty() && state.sessions.is_empty());
    assert!(!f.runtime.audit().is_empty());
    deny(f.send("A", &id, list()));
}

#[test]
fn target_disconnect_returns_eof_only_to_the_last_authorized_session() {
    let mut f = Fixture::new();
    let a = f.grant(peer("A"), AccessLevel::Read, Lifetime::Session, false);
    let b = f.grant(peer("B"), AccessLevel::Read, Lifetime::Session, false);
    let Response::Pending(pending) = f.send("A", &a, request()) else {
        panic!()
    };
    approve(&mut f, &a, &pending.request_id).unwrap();
    let session_id = f.runtime.permissions().sessions[0].session_id.clone();
    f.runtime.mark_claimed_for_test();
    f.runtime
        .decide(
            Decision::Disconnect {
                session_id: session_id.clone(),
            },
            &[peer("A"), peer("B")],
            None,
        )
        .unwrap();
    let count = f.runtime.audit().len();
    let poll = || Request::PollTerminal {
        session_id: session_id.clone(),
        max_chunks: 4,
    };
    assert!(
        matches!(f.send("A", &a, poll()), Response::TerminalOutput {exited:true, chunks, ..} if chunks.is_empty())
    );
    assert_eq!(
        f.send(
            "A",
            &a,
            Request::CloseTerminal {
                session_id: session_id.clone()
            }
        ),
        Response::Ack
    );
    assert_eq!(f.runtime.audit().len(), count);
    deny(f.send("B", &b, poll()));
    deny(f.send(
        "A",
        &a,
        Request::TerminalInput {
            session_id,
            bytes: vec![10],
        },
    ));
    assert_eq!(f.runtime.audit().len(), count + 2);
}
