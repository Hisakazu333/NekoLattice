use std::io::Read;

use super::http::{parse_local_bridge_http_request, LOCAL_BRIDGE_MAX_REQUEST_BYTES};
use super::limits::{
    ConnectionPermit, LocalBridgeRateLimiter, MAX_AUTH_FAILURES_PER_WINDOW,
    MAX_LOCAL_BRIDGE_CONNECTIONS, MAX_REGISTRATIONS_PER_WINDOW, RATE_LIMIT_WINDOW_MS,
};
use super::*;

/// One real loopback request with an isolated runtime and an ephemeral port.
pub(crate) fn post_test_request(
    runtime: &Arc<LocalBridgeRuntimeState>,
    body: serde_json::Value,
) -> serde_json::Value {
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let mut stream = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    let context = Arc::new(LocalBridgeRuntimeContext {
        trusted_devices: Arc::default(),
        transfer_status: Arc::default(),
        runtime: runtime.clone(),
        active_connections: Arc::new(AtomicUsize::new(0)),
    });
    let (peer, _) = listener.accept().unwrap();
    let worker = thread::spawn(move || handle_local_bridge_connection(peer, context));
    let body = body.to_string();
    write!(stream, "POST /bridge/request HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}", body.len()).unwrap();
    let mut reply = String::new();
    stream.read_to_string(&mut reply).unwrap();
    worker.join().unwrap();
    let (headers, data) = reply.split_once("\r\n\r\n").unwrap();
    assert!(headers.starts_with("HTTP/1.1 200"), "{reply}");
    serde_json::from_str(data).unwrap()
}

/// One real loopback HTTP POST to `/bridge/apps` with an optional Bearer token.
pub(crate) fn post_test_app_request(
    runtime: &Arc<LocalBridgeRuntimeState>,
    trusted_devices: &Arc<Mutex<Vec<TrustedDeviceRecord>>>,
    bearer_token: Option<&str>,
    body: serde_json::Value,
) -> (u16, serde_json::Value) {
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let mut stream = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    let context = Arc::new(LocalBridgeRuntimeContext {
        trusted_devices: trusted_devices.clone(),
        transfer_status: Arc::default(),
        runtime: runtime.clone(),
        active_connections: Arc::new(AtomicUsize::new(0)),
    });
    let (peer, _) = listener.accept().unwrap();
    let worker = thread::spawn(move || handle_local_bridge_connection(peer, context));
    let body = body.to_string();
    let auth_header = bearer_token
        .map(|token| format!("Authorization: Bearer {token}\r\n"))
        .unwrap_or_default();
    write!(
        stream,
        "POST /bridge/apps HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n{auth_header}Content-Length: {}\r\n\r\n{body}",
        body.len()
    )
    .unwrap();
    let mut reply = String::new();
    stream.read_to_string(&mut reply).unwrap();
    worker.join().unwrap();
    let (headers, data) = reply.split_once("\r\n\r\n").unwrap();
    let status = headers
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|code| code.parse::<u16>().ok())
        .unwrap();
    (status, serde_json::from_str(data).unwrap())
}

#[test]
fn local_bridge_authorization_header_validation_rejects_malformed_and_duplicate_headers() {
    let body = r#"{"kind":"app.whoami","payload":{"request_id":"r1"}}"#;
    let valid = format!(
        "POST /bridge/apps HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nAuthorization: Bearer tok123\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    let parsed = parse_local_bridge_http_request(valid.as_bytes()).unwrap();
    assert_eq!(parsed.path, "/bridge/apps");
    assert_eq!(parsed.bearer_token.as_deref(), Some("tok123"));

    for bad_header in [
        "Authorization: Basic abcdef\r\n",
        "Authorization: Bearer \r\n",
        "Authorization: Bearer tok 1\r\n",
        "Authorization: Bearer a\r\nAuthorization: Bearer b\r\n",
    ] {
        let raw = format!(
            "POST /bridge/apps HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n{bad_header}Content-Length: {}\r\n\r\n{body}",
            body.len()
        );
        let error = parse_local_bridge_http_request(raw.as_bytes()).unwrap_err();
        assert_eq!(error.status, 400, "expected 400 for {bad_header:?}");
    }
}

#[test]
fn local_bridge_bind_address_is_loopback_only() {
    let address = local_bridge_bind_address(45921).unwrap();

    assert!(address.ip().is_loopback());
    assert_eq!(address.ip().to_string(), "127.0.0.1");
    assert_eq!(address.port(), 45921);
}

#[test]
fn local_bridge_rejects_non_loopback_bind_address() {
    let error = validate_local_bridge_bind_host("0.0.0.0").unwrap_err();

    assert!(error.contains("127.0.0.1"));
}

#[test]
fn local_bridge_accepts_read_only_http_request() {
    let request = serde_json::json!({
        "kind": "transfer.status",
        "payload": {
            "request_id": "bridge-request-status",
            "transfer_id": null
        }
    })
    .to_string();
    let http = format!(
        "POST /bridge/request HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
        request.len(),
        request
    );

    let parsed = parse_local_bridge_http_request(http.as_bytes()).unwrap();

    assert_eq!(parsed.body, request);
}

#[test]
fn local_bridge_rejects_oversized_request_body() {
    let body = "x".repeat(LOCAL_BRIDGE_MAX_REQUEST_BYTES + 1);
    let http = format!(
        "POST /bridge/request HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
        body.len(),
        body
    );

    let error = parse_local_bridge_http_request(http.as_bytes()).unwrap_err();

    assert_eq!(error.status, 413);
    assert!(error.message.contains("too large"));
}

#[test]
fn local_bridge_rejects_mutating_method_and_path() {
    let method_error =
        parse_local_bridge_http_request(b"GET /bridge/request HTTP/1.1\r\n\r\n").unwrap_err();
    let path_error =
        parse_local_bridge_http_request(b"POST /wrong HTTP/1.1\r\nContent-Length: 0\r\n\r\n")
            .unwrap_err();

    assert_eq!(method_error.status, 405);
    assert!(method_error.message.contains("POST"));
    assert_eq!(path_error.status, 404);
    assert!(path_error.message.contains("/bridge/request"));
}

#[test]
fn local_bridge_http_hardening_enforces_loopback_host_csrf_and_json_content_type() {
    let body = r#"{"kind":"app.whoami","payload":{"request_id":"r1"}}"#;

    // Valid numeric loopback hosts, JSON with charset, and Sec-Fetch-Site: none pass.
    for host in ["127.0.0.1", "127.0.0.1:45921", "[::1]", "[::1]:45921"] {
        let raw = format!(
            "POST /bridge/apps HTTP/1.1\r\nHost: {host}\r\nContent-Type: application/json; charset=utf-8\r\nSec-Fetch-Site: none\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        );
        assert!(
            parse_local_bridge_http_request(raw.as_bytes()).is_ok(),
            "expected valid request for Host: {host}"
        );
    }

    // DNS rebinding hosts, missing Host, Origin, and browser Sec-Fetch-Site fail with 403.
    for (label, extra_headers, expected_status) in [
        (
            "localhost",
            "Host: localhost:45921\r\nContent-Type: application/json\r\n",
            403,
        ),
        (
            "external-host",
            "Host: evil.example\r\nContent-Type: application/json\r\n",
            403,
        ),
        (
            "prefix-host",
            "Host: 127.0.0.1.evil.example\r\nContent-Type: application/json\r\n",
            403,
        ),
        (
            "port-zero",
            "Host: 127.0.0.1:0\r\nContent-Type: application/json\r\n",
            403,
        ),
        ("missing-host", "Content-Type: application/json\r\n", 403),
        (
            "dup-host",
            "Host: 127.0.0.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n",
            400,
        ),
        (
            "origin-evil",
            "Host: 127.0.0.1\r\nOrigin: https://evil.example\r\nContent-Type: application/json\r\n",
            403,
        ),
        (
            "origin-null",
            "Host: 127.0.0.1\r\nOrigin: null\r\nContent-Type: application/json\r\n",
            403,
        ),
        (
            "sec-fetch-cross",
            "Host: 127.0.0.1\r\nSec-Fetch-Site: cross-site\r\nContent-Type: application/json\r\n",
            403,
        ),
        (
            "sec-fetch-same",
            "Host: 127.0.0.1\r\nSec-Fetch-Site: same-origin\r\nContent-Type: application/json\r\n",
            403,
        ),
        ("missing-ct", "Host: 127.0.0.1\r\n", 415),
        (
            "text-plain",
            "Host: 127.0.0.1\r\nContent-Type: text/plain\r\n",
            415,
        ),
        (
            "form-post",
            "Host: 127.0.0.1\r\nContent-Type: application/x-www-form-urlencoded\r\n",
            415,
        ),
    ] {
        let raw = format!(
            "POST /bridge/apps HTTP/1.1\r\n{extra_headers}Content-Length: {}\r\n\r\n{body}",
            body.len()
        );
        let error = parse_local_bridge_http_request(raw.as_bytes()).unwrap_err();
        assert_eq!(error.status, expected_status, "case {label}");
    }

    // Header validation rejects Origin over live loopback before waiting for body bytes.
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let mut stream = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    let context = Arc::new(LocalBridgeRuntimeContext {
        trusted_devices: Arc::default(),
        transfer_status: Arc::default(),
        runtime: Arc::default(),
        active_connections: Arc::new(AtomicUsize::new(0)),
    });
    let (peer, _) = listener.accept().unwrap();
    let worker = thread::spawn(move || handle_local_bridge_connection(peer, context));
    write!(
        stream,
        "POST /bridge/apps HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: https://evil.example\r\nContent-Type: application/json\r\nContent-Length: 4096\r\n\r\n"
    )
    .unwrap();
    let mut reply = String::new();
    stream.read_to_string(&mut reply).unwrap();
    worker.join().unwrap();
    assert!(reply.starts_with("HTTP/1.1 403 Forbidden"), "{reply}");
}

#[test]
fn local_bridge_connection_limit_returns_503_and_recovers_on_drop() {
    let counter = Arc::new(AtomicUsize::new(0));
    let mut permits = Vec::new();
    for _ in 0..MAX_LOCAL_BRIDGE_CONNECTIONS {
        permits.push(ConnectionPermit::try_acquire(&counter).unwrap());
    }
    assert!(ConnectionPermit::try_acquire(&counter).is_none());

    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let mut stream = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    let context = Arc::new(LocalBridgeRuntimeContext {
        trusted_devices: Arc::default(),
        transfer_status: Arc::default(),
        runtime: Arc::default(),
        active_connections: counter.clone(),
    });
    let (peer, _) = listener.accept().unwrap();
    dispatch_local_bridge_connection(peer, context);
    let mut reply = String::new();
    stream.read_to_string(&mut reply).unwrap();
    assert!(
        reply.starts_with("HTTP/1.1 503 Service Unavailable"),
        "{reply}"
    );
    let (_, data) = reply.split_once("\r\n\r\n").unwrap();
    let json: serde_json::Value = serde_json::from_str(data).unwrap();
    assert_eq!(json["error_kind"], "too_many_connections");

    // Releasing one permit immediately restores capacity.
    permits.pop();
    assert!(ConnectionPermit::try_acquire(&counter).is_some());
}

#[test]
fn local_bridge_rate_limiter_enforces_sliding_windows_and_recovers() {
    let mut limiter = LocalBridgeRateLimiter::default();
    let start = 10_000;
    for offset in 0..MAX_REGISTRATIONS_PER_WINDOW {
        assert!(limiter.allow_registration(start + offset as u64 * 100));
    }
    assert!(!limiter.allow_registration(start + 1_000));
    assert!(limiter.allow_registration(start + RATE_LIMIT_WINDOW_MS + 1));

    for offset in 0..MAX_AUTH_FAILURES_PER_WINDOW {
        assert!(!limiter.auth_failures_throttled(start + offset as u64 * 100));
        limiter.record_auth_failure(start + offset as u64 * 100);
    }
    assert!(limiter.auth_failures_throttled(start + 2_000));
    assert!(!limiter.auth_failures_throttled(start + RATE_LIMIT_WINDOW_MS + 1_000));
}

#[test]
fn local_bridge_loopback_http_rate_limits_registration_and_auth_failures() {
    let runtime = Arc::new(LocalBridgeRuntimeState::default());
    let trusted = Arc::new(Mutex::new(Vec::new()));
    let register_body = |i: usize| {
        serde_json::json!({
            "kind": "app.register",
            "payload": {
                "request_id": format!("reg-{i}"),
                "client_id": "codex",
                "display_name": "Codex",
                "app_kind": "mcp_client",
                "reason": "Rate limit probe"
            }
        })
    };
    for i in 0..MAX_REGISTRATIONS_PER_WINDOW {
        let (status, body) = post_test_app_request(&runtime, &trusted, None, register_body(i));
        assert_eq!(status, 200, "attempt {i}");
        assert_eq!(body["status"], "pending_auth");
    }
    let (status, limited) = post_test_app_request(
        &runtime,
        &trusted,
        None,
        register_body(MAX_REGISTRATIONS_PER_WINDOW),
    );
    assert_eq!(status, 429);
    assert_eq!(limited["error_kind"], "rate_limited");

    let whoami = serde_json::json!({
        "kind": "app.whoami",
        "payload": { "request_id": "bad-auth", "client_id": "codex" }
    });
    for i in 0..MAX_AUTH_FAILURES_PER_WINDOW {
        let (status, body) =
            post_test_app_request(&runtime, &trusted, Some("bad-token"), whoami.clone());
        assert_eq!(status, 200, "auth failure {i}");
        assert_eq!(body["error_kind"], "invalid_credential");
    }
    let (status, throttled) = post_test_app_request(&runtime, &trusted, Some("bad-token"), whoami);
    assert_eq!(status, 429);
    assert_eq!(throttled["error_kind"], "rate_limited");
}

#[test]
fn local_bridge_runtime_keeps_authorized_mutations_pending() {
    let runtime = LocalBridgeRuntimeState::default();
    let context = LocalBridgeRuntimeContext {
        trusted_devices: Arc::new(Mutex::new(Vec::new())),
        transfer_status: Arc::new(Mutex::new(None)),
        runtime: Arc::new(runtime),
        active_connections: Arc::new(AtomicUsize::new(0)),
    };
    context.runtime.authorizations.lock().unwrap().push(
        crate::app_state::LocalBridgeAuthorizationRecord {
            client_id: "local-app".to_string(),
            display_name: "Local App".to_string(),
            app_kind: Some("generic".to_string()),
            scopes: vec![nekolattice_protocol::LocalBridgePermissionScope::BundleImportRequest],
            granted_at_ms: 1_000,
            workspace_after_id: None,
            last_used_at_ms: 1_000,
            expires_at_ms: None,
        },
    );
    let request = serde_json::json!({
        "kind": "bundle.import",
        "payload": {
            "request_id": "bridge-request-import",
            "client": {
                "client_id": "local-app",
                "display_name": "Local App",
                "app_kind": "generic"
            },
            "staged_bundle_id": "bundle_1234567890",
            "expected_bundle_type": "skill"
        }
    })
    .to_string();

    let response = commands::handle_local_bridge_request_for_runtime(
        &context.trusted_devices,
        &context.transfer_status,
        &context.runtime,
        &request,
    )
    .unwrap();

    assert_eq!(response.status, "pending_runtime");
    assert_eq!(response.security_state, "authorized");
    assert!(response.message.contains("waiting for the desktop runtime"));
    let actions = context.runtime.pending_actions.lock().unwrap();
    assert_eq!(actions.len(), 1);
}

#[test]
fn local_bridge_runtime_status_reports_loopback_boundary() {
    let runtime = LocalBridgeRuntimeState::default();
    set_local_bridge_runtime_status(&runtime, true, LOCAL_BRIDGE_DEFAULT_PORT, None);
    runtime.pending_authorization.lock().unwrap().replace(
        crate::app_state::PendingLocalBridgeAuthorization {
            decision_id: 103,
            request_id: "bridge-auth".to_string(),
            client: nekolattice_protocol::LocalBridgeClientIdentity {
                client_id: "local-app".to_string(),
                display_name: "Local App".to_string(),
                app_kind: Some("generic".to_string()),
            },
            requested_scopes: vec![nekolattice_protocol::LocalBridgePermissionScope::BundleSend],
            reason: "Send a local bundle".to_string(),
            authorization_code: "ABC-123".to_string(),
            requested_at_ms: 1_000,
            expires_at_ms: nekolattice_core::now_ms() + 100_000,
        },
    );
    runtime.pending_actions.lock().unwrap().push(
        crate::app_state::LocalBridgePendingAction::ImportBundle(
            crate::app_state::LocalBridgePendingImportBundleAction {
                request_id: "bridge-import".to_string(),
                client: nekolattice_protocol::LocalBridgeClientIdentity {
                    client_id: "local-app".to_string(),
                    display_name: "Local App".to_string(),
                    app_kind: Some("generic".to_string()),
                },
                staged_bundle_id: "bundle_1234567890".to_string(),
                expected_bundle_type: Some(nekolattice_protocol::BundleType::Skill),
                conflict_strategy: "reject".to_string(),
                requested_at_ms: 1_500,
            },
        ),
    );

    let status = local_bridge_runtime_status(&runtime);

    assert!(status.active);
    assert_eq!(status.bind_host, "127.0.0.1");
    assert_eq!(status.request_path, "/bridge/request");
    assert_eq!(status.max_request_bytes, LOCAL_BRIDGE_MAX_REQUEST_BYTES);
    assert_eq!(
        status.pending_authorization_client.as_deref(),
        Some("Local App")
    );
    assert_eq!(status.pending_action_count, 1);
    let prompt = status.pending_authorization.unwrap();
    assert_eq!(prompt.decision_id, 103);
    assert_eq!(prompt.client_id, "local-app");
    let data = serde_json::to_value(&prompt).unwrap();
    assert_eq!(data["scopes"][0], "bundle.send");
    assert!(data.get("authorization_code").is_none());
    assert!(!data.to_string().contains("ABC-123"));
    runtime
        .pending_authorization
        .lock()
        .unwrap()
        .as_mut()
        .unwrap()
        .expires_at_ms = 1;
    let expired = local_bridge_runtime_status(&runtime);
    assert!(expired.pending_authorization_client.is_none());
    assert!(expired.pending_authorization.is_none());
}
