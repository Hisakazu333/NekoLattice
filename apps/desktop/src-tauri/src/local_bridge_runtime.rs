mod http;
mod limits;

use std::io::Write;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::AtomicUsize;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use serde::Serialize;

use crate::app_state::{
    AppState, LocalBridgeRuntimeState, LocalBridgeRuntimeStatusState, TransferStatusState,
};
use crate::commands;
use crate::trusted_devices::TrustedDeviceRecord;

use http::{
    read_local_bridge_http_request, LOCAL_BRIDGE_APPS_PATH, LOCAL_BRIDGE_MAX_REQUEST_BYTES,
    LOCAL_BRIDGE_REQUEST_PATH,
};
pub(crate) use limits::LocalBridgeRateLimiter;
use limits::ConnectionPermit;

const LOCAL_BRIDGE_BIND_HOST: &str = "127.0.0.1";
const LOCAL_BRIDGE_DEFAULT_PORT: u16 = 45921;
const LOCAL_BRIDGE_BIND_ATTEMPTS: u16 = 20;
const LOCAL_BRIDGE_READ_TIMEOUT: Duration = Duration::from_secs(5);

struct LocalBridgeRuntimeContext {
    trusted_devices: Arc<Mutex<Vec<TrustedDeviceRecord>>>,
    transfer_status: Arc<Mutex<Option<TransferStatusState>>>,
    runtime: Arc<LocalBridgeRuntimeState>,
    active_connections: Arc<AtomicUsize>,
}

#[derive(Debug, Serialize)]
struct LocalBridgeErrorResponse {
    status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    error_kind: Option<String>,
    message: String,
}

pub fn start_local_bridge_runtime(state: &AppState) {
    let context = Arc::new(LocalBridgeRuntimeContext {
        trusted_devices: state.trusted_devices.clone(),
        transfer_status: state.transfer_status.clone(),
        runtime: state.local_bridge_runtime.clone(),
        active_connections: Arc::new(AtomicUsize::new(0)),
    });

    thread::spawn(move || {
        let listener = match bind_local_bridge_listener(LOCAL_BRIDGE_DEFAULT_PORT) {
            Ok(listener) => listener,
            Err(error) => {
                set_local_bridge_runtime_status(
                    &context.runtime,
                    false,
                    LOCAL_BRIDGE_DEFAULT_PORT,
                    Some(error.clone()),
                );
                eprintln!("local bridge runtime unavailable: {error}");
                return;
            }
        };
        let Ok(address) = listener.local_addr() else {
            let error = "listener address is unavailable".to_string();
            set_local_bridge_runtime_status(
                &context.runtime,
                false,
                LOCAL_BRIDGE_DEFAULT_PORT,
                Some(error.clone()),
            );
            eprintln!("local bridge runtime unavailable: {error}");
            return;
        };
        set_local_bridge_runtime_status(&context.runtime, true, address.port(), None);
        eprintln!("local bridge runtime listening on {address}");

        for stream in listener.incoming() {
            let context = context.clone();
            match stream {
                Ok(mut stream) => {
                    let Some(permit) = ConnectionPermit::try_acquire(&context.active_connections)
                    else {
                        let _ = stream.set_write_timeout(Some(LOCAL_BRIDGE_READ_TIMEOUT));
                        let _ = write_local_bridge_error_response(
                            &mut stream,
                            503,
                            "Service Unavailable",
                            Some("too_many_connections"),
                            "local bridge connection limit reached",
                        );
                        continue;
                    };
                    if thread::spawn(move || {
                        let _permit = permit;
                        handle_local_bridge_connection(stream, context);
                    })
                    .is_err()
                    {
                        eprintln!("local bridge runtime failed to spawn worker thread");
                    }
                }
                Err(error) => {
                    eprintln!("local bridge runtime accept failed: {error}");
                }
            }
        }
    });
}

fn handle_local_bridge_connection(mut stream: TcpStream, context: Arc<LocalBridgeRuntimeContext>) {
    let _ = stream.set_read_timeout(Some(LOCAL_BRIDGE_READ_TIMEOUT));
    let _ = stream.set_write_timeout(Some(LOCAL_BRIDGE_READ_TIMEOUT));

    let Ok(peer_addr) = stream.peer_addr() else {
        let _ = write_local_bridge_error_response(
            &mut stream,
            403,
            "Forbidden",
            None,
            "peer address unavailable",
        );
        return;
    };
    if !peer_addr.ip().is_loopback() {
        let _ = write_local_bridge_error_response(
            &mut stream,
            403,
            "Forbidden",
            None,
            "local bridge only accepts loopback clients",
        );
        return;
    }

    let request = match read_local_bridge_http_request(&mut stream) {
        Ok(request) => request,
        Err(error) => {
            let _ = write_local_bridge_error_response(
                &mut stream,
                error.status,
                error.reason,
                None,
                &error.message,
            );
            return;
        }
    };

    if request.path == LOCAL_BRIDGE_APPS_PATH {
        handle_local_app_http_request(
            &mut stream,
            &context,
            request.bearer_token.as_deref(),
            &request.body,
        );
        return;
    }

    let response = commands::handle_local_bridge_request_for_runtime(
        &context.trusted_devices,
        &context.transfer_status,
        &context.runtime,
        &request.body,
    );
    match response {
        Ok(response) => {
            let _ = write_local_bridge_json_response(&mut stream, 200, "OK", &response);
        }
        Err(error) => {
            let _ =
                write_local_bridge_error_response(&mut stream, 400, "Bad Request", None, &error);
        }
    }
}

fn handle_local_app_http_request(
    stream: &mut TcpStream,
    context: &LocalBridgeRuntimeContext,
    bearer_token: Option<&str>,
    body: &str,
) {
    let now = u64::try_from(nekolattice_core::now_ms()).unwrap_or(u64::MAX);
    let is_register = is_app_register_request(body);
    if let Ok(mut limiter) = context.runtime.rate_limiter.lock() {
        if is_register {
            if !limiter.allow_registration(now) {
                let _ = write_local_bridge_error_response(
                    stream,
                    429,
                    "Too Many Requests",
                    Some("rate_limited"),
                    "too many local app registration requests; try again later",
                );
                return;
            }
        } else if limiter.auth_failures_throttled(now) {
            let _ = write_local_bridge_error_response(
                stream,
                429,
                "Too Many Requests",
                Some("rate_limited"),
                "too many authentication failures; try again later",
            );
            return;
        }
    }

    match commands::handle_local_app_bridge_request_for_runtime(
        &context.trusted_devices,
        &context.runtime,
        bearer_token,
        body,
    ) {
        Ok(response) => {
            if is_auth_failure_kind(response.error_kind.as_deref()) {
                if let Ok(mut limiter) = context.runtime.rate_limiter.lock() {
                    limiter.record_auth_failure(now);
                }
            }
            let _ = write_local_bridge_json_response(stream, 200, "OK", &response);
        }
        Err(error) => {
            let _ = write_local_bridge_error_response(stream, 400, "Bad Request", None, &error);
        }
    }
}

fn is_app_register_request(body: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|value| {
            value
                .get("kind")
                .and_then(serde_json::Value::as_str)
                .map(|kind| kind == "app.register")
        })
        .unwrap_or(false)
}

fn is_auth_failure_kind(kind: Option<&str>) -> bool {
    matches!(
        kind,
        Some("missing_credential" | "invalid_credential" | "app_revoked" | "client_id_mismatch")
    )
}

fn validate_local_bridge_bind_host(bind_host: &str) -> Result<(), String> {
    if bind_host == LOCAL_BRIDGE_BIND_HOST {
        Ok(())
    } else {
        Err(format!(
            "local bridge must bind to {LOCAL_BRIDGE_BIND_HOST}, got {bind_host}"
        ))
    }
}

fn bind_local_bridge_listener(requested_port: u16) -> Result<TcpListener, String> {
    validate_local_bridge_bind_host(LOCAL_BRIDGE_BIND_HOST)?;
    let bind_address = local_bridge_bind_address(requested_port)?;
    if requested_port == 0 {
        return TcpListener::bind(bind_address).map_err(|error| format!("{bind_address}: {error}"));
    }

    let mut last_error = None;
    for offset in 0..LOCAL_BRIDGE_BIND_ATTEMPTS {
        let Some(port) = requested_port.checked_add(offset) else {
            break;
        };
        let bind_address = local_bridge_bind_address(port)?;
        match TcpListener::bind(bind_address) {
            Ok(listener) => return Ok(listener),
            Err(error) => last_error = Some(format!("{bind_address}: {error}")),
        }
    }

    Err(format!(
        "local bridge could not bind to {LOCAL_BRIDGE_BIND_HOST}:{}..{}: {}",
        requested_port,
        requested_port.saturating_add(LOCAL_BRIDGE_BIND_ATTEMPTS.saturating_sub(1)),
        last_error.unwrap_or_else(|| "no port was attempted".to_string())
    ))
}

fn local_bridge_bind_address(requested_port: u16) -> Result<SocketAddr, String> {
    format!("{LOCAL_BRIDGE_BIND_HOST}:{requested_port}")
        .parse::<SocketAddr>()
        .map_err(|error| format!("invalid local bridge bind address: {error}"))
}

fn write_local_bridge_error_response(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    error_kind: Option<&str>,
    message: &str,
) -> std::io::Result<()> {
    write_local_bridge_json_response(
        stream,
        status,
        reason,
        &LocalBridgeErrorResponse {
            status: "error".to_string(),
            error_kind: error_kind.map(str::to_string),
            message: message.to_string(),
        },
    )
}

fn write_local_bridge_json_response<T: Serialize>(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    value: &T,
) -> std::io::Result<()> {
    let body = serde_json::to_vec(value).unwrap_or_else(|_| {
        br#"{"status":"error","message":"failed to serialize local bridge response"}"#.to_vec()
    });
    write!(
        stream,
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    )?;
    stream.write_all(&body)
}

pub(crate) fn local_bridge_runtime_status(
    runtime: &LocalBridgeRuntimeState,
) -> LocalBridgeRuntimeStatusSnapshot {
    let status = runtime
        .status
        .lock()
        .map(|status| status.clone())
        .unwrap_or_default();
    // Project only what the user can review. Never send the code to the WebView.
    let pending_authorization = runtime
        .pending_authorization
        .lock()
        .ok()
        .and_then(|pending| {
            pending
                .as_ref()
                .filter(|p| p.expires_at_ms >= nekolattice_core::now_ms())
                .map(|p| AuthorizationPrompt {
                    decision_id: p.decision_id,
                    client_id: p.client.client_id.clone(),
                    display_name: p.client.display_name.clone(),
                    scopes: p.requested_scopes.clone(),
                    expires_at_ms: p.expires_at_ms,
                })
        });
    let pending_authorization_client = pending_authorization
        .as_ref()
        .map(|p| p.display_name.clone());
    let authorization_count = runtime
        .authorizations
        .lock()
        .map(|authorizations| authorizations.len())
        .unwrap_or_default();
    let pending_action_count = runtime
        .pending_actions
        .lock()
        .map(|actions| actions.len())
        .unwrap_or_default();

    LocalBridgeRuntimeStatusSnapshot {
        active: status.active,
        bind_host: status.bind_host,
        port: status.port,
        request_path: status.request_path,
        max_request_bytes: status.max_request_bytes,
        pending_authorization_client,
        pending_authorization,
        authorization_count,
        pending_action_count,
        last_error: status.last_error,
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LocalBridgeRuntimeStatusSnapshot {
    pub active: bool,
    pub bind_host: String,
    pub port: u16,
    pub request_path: String,
    pub max_request_bytes: usize,
    pub pending_authorization_client: Option<String>,
    pub pending_authorization: Option<AuthorizationPrompt>,
    pub authorization_count: usize,
    pub pending_action_count: usize,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct AuthorizationPrompt {
    pub decision_id: u64,
    pub client_id: String,
    pub display_name: String,
    pub scopes: Vec<nekolattice_protocol::LocalBridgePermissionScope>,
    pub expires_at_ms: u128,
}

fn set_local_bridge_runtime_status(
    runtime: &LocalBridgeRuntimeState,
    active: bool,
    port: u16,
    last_error: Option<String>,
) {
    {
        // 锁中毒时恢复数据继续执行，而非静默跳过（跳过会让状态永久卡住）
        let mut status = runtime
            .status
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *status = LocalBridgeRuntimeStatusState {
            active,
            bind_host: LOCAL_BRIDGE_BIND_HOST.to_string(),
            port,
            request_path: LOCAL_BRIDGE_REQUEST_PATH.to_string(),
            max_request_bytes: LOCAL_BRIDGE_MAX_REQUEST_BYTES,
            last_error,
        };
    }
}

#[cfg(test)]
mod tests;
#[cfg(test)]
pub(crate) use tests::{post_test_app_request, post_test_request};
