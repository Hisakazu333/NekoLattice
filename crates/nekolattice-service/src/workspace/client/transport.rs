//! Target addressing, trusted peer verification, and authenticated TCP
//! request-response exchange for `RemoteWorkspaceClient`.

use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;

use nekolattice_protocol::workspace::{RemoteAccessResponse, WorkspaceCall};
use nekolattice_protocol::{DeviceIdentity, MessageKind, SignedSessionIdentityBinding};

use super::types::{
    DiscoveredPeer, TrustedWorkspacePeer, WorkspaceClientError, WorkspaceClientErrorKind,
    WorkspaceClientIdentity, WorkspacePeerDirectory, WorkspacePeerSnapshot,
};
use crate::workspace::connection::Connection;
use crate::workspace::copy::ExchangeError;
use crate::workspace::session::AuthenticatedSession;
use crate::workspace::{Peer, REVOKED};

pub(super) fn resolve_target(
    directory: &impl WorkspacePeerDirectory,
    device_id: &str,
    expected_fingerprint: Option<&str>,
    pinned: Option<&Peer>,
) -> Result<TrustedWorkspacePeer, WorkspaceClientError> {
    let snapshot = directory.snapshot().map_err(|message| {
        WorkspaceClientError::new(WorkspaceClientErrorKind::Rejected, message)
    })?;
    let resolved = resolve_peer_from_snapshot(&snapshot, device_id)?;
    if let Some(pin) = pinned {
        if !pin.matches(&resolved.peer) || resolved.peer.public_key != pin.public_key {
            return Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::Revoked,
                REVOKED,
            ));
        }
    }
    if let Some(expected) = expected_fingerprint {
        if expected.is_empty() || resolved.peer.fingerprint != expected {
            return Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::IdentityMismatch,
                "可信设备身份校验失败：签名指纹不匹配",
            ));
        }
    }
    Ok(resolved)
}

pub(super) fn resolve_socket_addr(
    host: &str,
    port: u16,
) -> Result<SocketAddr, WorkspaceClientError> {
    let host = host.trim();
    if host.is_empty() || port == 0 {
        return Err(WorkspaceClientError::new(
            WorkspaceClientErrorKind::Offline,
            "远程设备没有可连接的地址",
        ));
    }
    (host, port)
        .to_socket_addrs()
        .map_err(|error| {
            WorkspaceClientError::new(
                WorkspaceClientErrorKind::Disconnected,
                format!("无法解析远程设备地址：{error}"),
            )
        })?
        .next()
        .ok_or_else(|| {
            WorkspaceClientError::new(
                WorkspaceClientErrorKind::Offline,
                "远程设备没有可连接的地址",
            )
        })
}

pub(super) fn exchange_over_tcp(
    identity: &impl WorkspaceClientIdentity,
    address: SocketAddr,
    peer: &Peer,
    call: WorkspaceCall,
    connect_timeout: Duration,
    io_timeout: Duration,
) -> Result<RemoteAccessResponse, WorkspaceClientError> {
    let stream = TcpStream::connect_timeout(&address, connect_timeout).map_err(|error| {
        WorkspaceClientError::new(
            WorkspaceClientErrorKind::Disconnected,
            format!("无法连接远程工作区（目标电脑可能未在设置中开启远程工作区）：{error}"),
        )
    })?;
    stream.set_nodelay(true).map_err(|error| {
        WorkspaceClientError::new(WorkspaceClientErrorKind::Disconnected, error.to_string())
    })?;
    stream.set_read_timeout(Some(io_timeout)).map_err(|error| {
        WorkspaceClientError::new(WorkspaceClientErrorKind::Disconnected, error.to_string())
    })?;
    stream
        .set_write_timeout(Some(io_timeout))
        .map_err(|error| {
            WorkspaceClientError::new(WorkspaceClientErrorKind::Disconnected, error.to_string())
        })?;
    let mut stream = Connection::new(stream);
    let local_identity = identity.public_identity();
    let expected_peer = peer.clone();
    let mut identity_mismatch = false;
    let mut session = AuthenticatedSession::connect_initiator(
        &mut stream,
        &local_identity,
        |binding| identity.sign_session_identity_binding(binding),
        |remote_identity, binding| {
            verify_peer_binding(&expected_peer, remote_identity, binding).inspect_err(|_| {
                identity_mismatch = true;
            })
        },
    )
    .map_err(|error| {
        if identity_mismatch {
            WorkspaceClientError::new(WorkspaceClientErrorKind::IdentityMismatch, error)
        } else {
            classify_stream_error(&stream, error)
        }
    })?;
    session
        .write_payload(&mut stream, MessageKind::AgentCommand, &call)
        .map_err(|error| classify_stream_error(&stream, error))?;
    let response: RemoteAccessResponse = session
        .read_payload_once(&mut stream, MessageKind::AgentResult)
        .map_err(|error| classify_stream_error(&stream, error))?;
    match response {
        RemoteAccessResponse::Error { message } => {
            Err(WorkspaceClientError::from_target_error(message))
        }
        response => Ok(response),
    }
}

pub(super) fn verify_peer_binding(
    expected: &Peer,
    identity: &DeviceIdentity,
    signed_binding: &SignedSessionIdentityBinding,
) -> Result<(), String> {
    signed_binding
        .binding
        .verify_identity(identity)
        .map_err(|error| format!("可信设备身份校验失败：binding 不匹配: {}", error.message))?;
    if identity.device_id != expected.device_id {
        return Err("可信设备身份校验失败：device_id 不匹配".to_string());
    }
    if expected.fingerprint.is_empty() {
        return Err("可信设备身份校验失败：缺少可信指纹".to_string());
    }
    if identity.public_key_fingerprint != expected.fingerprint {
        return Err("可信设备身份校验失败：session 指纹不匹配".to_string());
    }
    if signed_binding.public_key_fingerprint != expected.fingerprint {
        return Err("可信设备身份校验失败：签名指纹不匹配".to_string());
    }
    if signed_binding.public_key != expected.public_key {
        return Err("可信设备身份校验失败：长期公钥不匹配".to_string());
    }
    Ok(())
}

fn classify_stream_error<S>(stream: &Connection<S>, error: String) -> WorkspaceClientError {
    match stream.classify(error) {
        ExchangeError::Disconnected(message) => {
            WorkspaceClientError::new(WorkspaceClientErrorKind::Disconnected, message)
        }
        ExchangeError::Rejected(message) => {
            WorkspaceClientError::new(WorkspaceClientErrorKind::Rejected, message)
        }
    }
}

fn resolve_peer_from_snapshot(
    snapshot: &WorkspacePeerSnapshot,
    device_id: &str,
) -> Result<TrustedWorkspacePeer, WorkspaceClientError> {
    if let Some(nearby) = snapshot
        .nearby
        .iter()
        .find(|item| item.device_id == device_id)
    {
        let trusted = snapshot
            .trusted
            .iter()
            .find(|record| nearby_matches_trusted(nearby, record))
            .ok_or_else(|| {
                WorkspaceClientError::new(
                    WorkspaceClientErrorKind::Untrusted,
                    "这台设备还没有可信配对，请先完成配对再发送文件。",
                )
            })?;
        return Ok(TrustedWorkspacePeer {
            peer: trusted.peer.clone(),
            host: nearby.host.clone(),
            port: trusted.port,
        });
    }
    if let Some(trusted) = snapshot
        .trusted
        .iter()
        .find(|record| record.peer.device_id == device_id)
    {
        return Ok(trusted.clone());
    }
    Err(WorkspaceClientError::new(
        WorkspaceClientErrorKind::Offline,
        "设备不在线或尚未被自动扫描到，请确认对方收件开启后重试。",
    ))
}

fn nearby_matches_trusted(nearby: &DiscoveredPeer, trusted: &TrustedWorkspacePeer) -> bool {
    nearby
        .public_key
        .as_deref()
        .zip(nearby.fingerprint.as_deref())
        .is_some_and(|(public_key, fingerprint)| {
            trusted.peer.device_id == nearby.device_id
                && trusted.peer.public_key == public_key
                && trusted.peer.fingerprint == fingerprint
        })
}
