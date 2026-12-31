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
        "POST /bridge/apps HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer tok123\r\nContent-Length: {}\r\n\r\n{body}",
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
            "POST /bridge/apps HTTP/1.1\r\nHost: 127.0.0.1\r\n{bad_header}Content-Length: {}\r\n\r\n{body}",
            body.len()
        );
        assert!(
            parse_local_bridge_http_request(raw.as_bytes()).is_err(),
            "expected error for {bad_header:?}"
        );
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
        "POST /bridge/request HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: {}\r\n\r\n{}",
        body.len(),
        body
    );

    let error = parse_local_bridge_http_request(http.as_bytes()).unwrap_err();

    assert!(error.contains("too large"));
}

#[test]
fn local_bridge_rejects_mutating_method_and_path() {
    let method_error =
        parse_local_bridge_http_request(b"GET /bridge/request HTTP/1.1\r\n\r\n").unwrap_err();
    let path_error =
        parse_local_bridge_http_request(b"POST /wrong HTTP/1.1\r\nContent-Length: 0\r\n\r\n")
            .unwrap_err();

    assert!(method_error.contains("POST"));
    assert!(path_error.contains("/bridge/request"));
}

#[test]
fn local_bridge_runtime_keeps_authorized_mutations_pending() {
    let runtime = LocalBridgeRuntimeState::default();
    let context = LocalBridgeRuntimeContext {
        trusted_devices: Arc::new(Mutex::new(Vec::new())),
        transfer_status: Arc::new(Mutex::new(None)),
        runtime: Arc::new(runtime),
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
