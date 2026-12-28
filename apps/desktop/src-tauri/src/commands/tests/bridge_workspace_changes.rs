//! The local editor can watch changes only for the application and time window
//! that the user approved. An old poll must never see a new event kind.
use super::fixtures::{local_bridge_authorization, unique_bundle_temp_dir};
use super::*;
use nekolattice_protocol::{
    LocalBridgePermissionScope as Scope, WorkspaceChange, WorkspaceChangeKind,
};
use serde_json::{json, Value};

fn change(at: u64, name: &str) -> WorkspaceChange {
    WorkspaceChange {
        operation: WorkspaceChangeKind::Save,
        path: name.into(),
        previous_path: None,
        changed_at_ms: at,
    }
}

fn ask() -> Value {
    json!({
        "request_id":"watch",
        "client":{"client_id":"editor", "display_name":"Editor", "app_kind":"agent"},
        "include_workspace_changes": true
    })
}

fn poll(runtime: &LocalBridgeRuntimeState, payload: Value, at: u128) -> LocalBridgeResponseDto {
    let body = json!({"kind":"events.poll","payload":payload});
    handle_local_bridge_request_with_runtime_at(
        &body.to_string(),
        &[],
        None,
        Path::new("."),
        Path::new("."),
        runtime,
        true,
        at,
    )
    .unwrap()
}

#[test]
fn new_scope_only_exposes_changes_after_consent_and_explicit_opt_in() {
    let runtime = LocalBridgeRuntimeState::default();
    runtime
        .authorizations
        .lock()
        .unwrap()
        .push(local_bridge_authorization(
            "editor",
            &[Scope::TransferStatusRead, Scope::BundleRead],
            100,
            5000,
        ));
    publish_workspace_change(&runtime, change(200, "unobserved.txt")).unwrap();
    assert!(runtime.events.lock().unwrap().is_empty());

    runtime
        .authorizations
        .lock()
        .unwrap()
        .push(local_bridge_authorization(
            "other",
            &[Scope::WorkspaceChangesRead],
            300,
            5000,
        ));
    publish_workspace_change(&runtime, change(400, "old.txt")).unwrap();
    let hidden = poll(&runtime, ask(), 500);
    assert!(hidden.events.is_empty());
    assert_eq!(hidden.events_cursor_state, "empty");
    assert_eq!(hidden.events_visible_count, 0);
    assert_eq!(hidden.events_visible_first_id, None);
    assert_eq!(hidden.events_visible_last_id, None);

    runtime
        .authorizations
        .lock()
        .unwrap()
        .push(local_bridge_authorization(
            "editor",
            &[Scope::WorkspaceChangesRead],
            600,
            5000,
        ));
    publish_workspace_change(&runtime, change(700, "one.txt")).unwrap();
    publish_workspace_change(&runtime, change(700, "two.txt")).unwrap();
    let mut legacy = ask();
    legacy
        .as_object_mut()
        .unwrap()
        .remove("include_workspace_changes");
    assert!(poll(&runtime, legacy, 800).events.is_empty());
    let mut filtered = ask();
    filtered["action_request_id"] = "another-action".into();
    assert!(poll(&runtime, filtered, 800).events.is_empty());
    let mut wrong_kind = ask();
    wrong_kind["client"]["app_kind"] = "other".into();
    assert_eq!(poll(&runtime, wrong_kind, 800).status, "pending_auth");
    let mut page = ask();
    page["limit"] = 1.into();
    let first = poll(&runtime, page.clone(), 1000);
    assert_eq!(first.events_visible_count, 2);
    assert!(first.events_has_more);
    assert_eq!(first.events[0]["payload"]["path"], "one.txt");
    assert_ne!(first.events_visible_first_id, first.events_visible_last_id);
    page["after_event_id"] = first.events_next_after_id.unwrap().into();
    let second = poll(&runtime, page, 1100);
    assert_eq!(second.events.len(), 1);
    assert_eq!(second.events[0]["payload"]["path"], "two.txt");
    assert!(!second.events_has_more);
    let grants = runtime.authorizations.lock().unwrap();
    assert_eq!(grants[0].last_used_at_ms, 100);
    assert_eq!(grants[1].last_used_at_ms, 300);
    assert!(grants[2].last_used_at_ms >= 1100);
}

#[test]
fn consent_separates_changes_even_when_the_clock_has_not_ticked() {
    let runtime = LocalBridgeRuntimeState::default();
    runtime
        .authorizations
        .lock()
        .unwrap()
        .push(local_bridge_authorization(
            "other",
            &[Scope::WorkspaceChangesRead],
            300,
            5000,
        ));
    let request = json!({
        "kind": "authorization.request",
        "payload": {
            "request_id": "authorize-editor",
            "client": ask()["client"],
            "requested_scopes": ["workspace.changes.read"],
            "reason": "Reload edited files",
            "ttl_seconds": 900
        }
    });
    let result = handle_local_bridge_request_with_runtime_at(
        &request.to_string(),
        &[],
        None,
        Path::new("."),
        Path::new("."),
        &runtime,
        false,
        400,
    )
    .unwrap();
    let id = runtime
        .pending_authorization
        .lock()
        .unwrap()
        .as_ref()
        .unwrap()
        .decision_id;
    publish_workspace_change(&runtime, change(500, "before.txt")).unwrap();
    confirm_local_bridge_runtime_authorization_at(
        &runtime,
        id,
        result.authorization_code.as_deref().unwrap(),
        500,
        |_| Ok(()),
    )
    .unwrap();
    publish_workspace_change(&runtime, change(500, "after.txt")).unwrap();

    let page = poll(&runtime, ask(), 600);
    assert_eq!(page.events_visible_count, 1);
    assert_eq!(page.events.len(), 1);
    assert_eq!(page.events[0]["payload"]["path"], "after.txt");
    assert_eq!(page.events_visible_first_id, page.events_visible_last_id);
    let mut other = ask();
    other["client"]["client_id"] = "other".into();
    let previous = poll(&runtime, other, 600);
    assert_eq!(previous.events.len(), 2);
    let mut with_hidden_cursor = ask();
    with_hidden_cursor["after_event_id"] = previous.events[0]["payload"]["event_id"].clone();
    assert_eq!(
        poll(&runtime, with_hidden_cursor, 600).events_cursor_state,
        "missing"
    );

    // A full queue can evict the consent marker, but not the permission.
    for _ in 0..LOCAL_BRIDGE_EVENT_QUEUE_LIMIT {
        publish_workspace_change(&runtime, change(700, "new.txt")).unwrap();
    }
    let current = poll(&runtime, ask(), 800);
    assert_eq!(current.events_visible_count, LOCAL_BRIDGE_EVENT_QUEUE_LIMIT);
    assert_eq!(current.events[0]["payload"]["path"], "new.txt");
}

#[test]
fn waiting_poll_rechecks_expiry_without_another_event() {
    let runtime = LocalBridgeRuntimeState::default();
    runtime
        .authorizations
        .lock()
        .unwrap()
        .push(local_bridge_authorization(
            "editor",
            &[Scope::WorkspaceChangesRead],
            1,
            1020,
        ));
    let mut payload = ask();
    payload["timeout_ms"] = 2000.into();
    let response = poll(&runtime, payload, 1000);
    assert_eq!(response.status, "pending_auth");
    assert!(response.events.is_empty());
    assert_eq!(runtime.authorizations.lock().unwrap()[0].last_used_at_ms, 1);
}

#[test]
fn revoking_a_watcher_while_it_waits_hides_the_next_publication() {
    let dir = unique_bundle_temp_dir("revoke-editor");
    let runtime = Arc::new(LocalBridgeRuntimeState::default());
    for id in ["editor", "other"] {
        runtime
            .authorizations
            .lock()
            .unwrap()
            .push(local_bridge_authorization(
                id,
                &[Scope::WorkspaceChangesRead],
                100,
                10_000,
            ));
    }
    let waiting = runtime.clone();
    let worker = thread::spawn(move || {
        let mut payload = ask();
        payload["timeout_ms"] = 2000.into();
        poll(&waiting, payload, 1000)
    });
    thread::sleep(Duration::from_millis(30));
    let scope = parse_local_bridge_permission_scope("workspace.changes.read").unwrap();
    assert!(revoke_local_bridge_authorization_at(
        &runtime,
        "editor",
        Some("agent"),
        Some(scope),
        1100,
        &dir.join("auth.json")
    )
    .unwrap());
    publish_workspace_change(&runtime, change(1200, "after.txt")).unwrap();
    let reply = worker.join().unwrap();
    assert!(reply.events.is_empty());
    assert_eq!(reply.status, "pending_auth");
    assert_eq!(runtime.events.lock().unwrap().len(), 1);
    fs::remove_dir_all(dir).unwrap();
}
