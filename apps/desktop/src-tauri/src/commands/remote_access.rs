use super::*;
use nekolattice_service::workspace::{copy::ExchangeError, Peer};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

use crate::remote_access::{
    AuthenticatedSession, DirectoryEntryKind, RemoteAccessRequest, RemoteAccessResponse,
    REMOTE_ACCESS_PORT,
};
use nekolattice_protocol::{
    workspace::{AccessLevel, RequestReceipt, WorkspaceCall},
    MessageKind,
};
use nekolattice_storage::workspace::content_version;
use serde::Serialize;

const REMOTE_ACCESS_CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const REMOTE_ACCESS_READ_TIMEOUT: Duration = Duration::from_secs(20);
const MAX_REMOTE_TEXT_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, Serialize)]
pub struct RemoteAccessDirectoryDto {
    pub path: String,
    pub entries: Vec<RemoteAccessEntryDto>,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct RemoteAccessEntryDto {
    pub name: String,
    pub path: String,
    pub is_directory: bool,
    pub is_file: bool,
    pub is_symlink: bool,
    pub size: u64,
    pub modified_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct RemoteAccessFileDto {
    pub path: String,
    pub content: String,
    pub version: String,
    pub size: u64,
}

#[tauri::command(async)]
pub fn remote_access_get_workspace(
    state: State<'_, AppState>,
    device_id: String,
) -> Result<RemoteAccessResponse, String> {
    // Probe only. All actual operations require the v2 envelope, which a legacy
    // target cannot misinterpret as an unrestricted v1 command.
    let response = request_pinned_remote_access(
        &state,
        &device_id,
        None,
        WorkspaceCall::Legacy(RemoteAccessRequest::GetWorkspace),
    )?;
    match response {
        RemoteAccessResponse::Granted(ref g) if !g.grant_id.is_empty() => Ok(response),
        RemoteAccessResponse::Locked { .. } => Ok(response),
        RemoteAccessResponse::WorkspaceOpened { .. } => {
            Err(nekolattice_service::workspace::UPGRADE.into())
        }
        _ => Err("远程设备返回了无效的工作区响应".into()),
    }
}

#[tauri::command(async)]
pub fn remote_access_request(
    state: State<'_, AppState>,
    device_id: String,
    fingerprint: String,
    level: AccessLevel,
    reason: String,
) -> Result<RequestReceipt, String> {
    let request = RemoteAccessRequest::RequestAccess { level, reason };
    match request_pinned_remote_access(
        &state,
        &device_id,
        Some(&fingerprint),
        WorkspaceCall::WorkspaceV2 {
            grant_id: None,
            request,
        },
    )? {
        RemoteAccessResponse::Pending(r) => Ok(r),
        _ => Err("远程设备返回了无效的工作区响应".into()),
    }
}

#[tauri::command(async)]
pub fn remote_access_cancel_request(
    state: State<'_, AppState>,
    device_id: String,
    request_id: String,
) -> Result<(), String> {
    let request = RemoteAccessRequest::CancelRequest { request_id };
    expect_ack(request_pinned_remote_access(
        &state,
        &device_id,
        None,
        WorkspaceCall::WorkspaceV2 {
            grant_id: None,
            request,
        },
    )?)
}

#[tauri::command(async)]
pub fn remote_access_list_directory(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    path: String,
) -> Result<RemoteAccessDirectoryDto, String> {
    match request_remote_access(
        &state,
        &device_id,
        &grant_id,
        RemoteAccessRequest::ListDirectory { path },
    )? {
        RemoteAccessResponse::Directory {
            path,
            entries,
            truncated,
        } => Ok(RemoteAccessDirectoryDto {
            path,
            entries: entries
                .into_iter()
                .map(|entry| RemoteAccessEntryDto {
                    name: entry.name,
                    path: entry.path,
                    is_directory: entry.kind == DirectoryEntryKind::Directory,
                    is_file: entry.kind == DirectoryEntryKind::File,
                    is_symlink: entry.kind == DirectoryEntryKind::Symlink,
                    size: entry.size,
                    modified_at_ms: entry.modified_unix_ms,
                })
                .collect(),
            truncated,
        }),
        _ => Err("远程设备返回了无效的目录响应".to_string()),
    }
}

#[tauri::command(async)]
pub fn remote_access_read_file(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    path: String,
) -> Result<RemoteAccessFileDto, String> {
    match request_remote_access(
        &state,
        &device_id,
        &grant_id,
        RemoteAccessRequest::ReadFile {
            path,
            offset: 0,
            max_bytes: MAX_REMOTE_TEXT_BYTES as u32,
        },
    )? {
        RemoteAccessResponse::FileChunk {
            path,
            bytes,
            eof,
            total_bytes,
            ..
        } => {
            if !eof {
                return Err("文件超过 256 KiB，暂不支持在编辑器中预览".to_string());
            }
            let content = String::from_utf8(bytes)
                .map_err(|_| "该文件不是 UTF-8 文本，不能在编辑器中预览".to_string())?;
            Ok(RemoteAccessFileDto {
                version: content_version(content.as_bytes()),
                path,
                content,
                size: total_bytes,
            })
        }
        _ => Err("远程设备返回了无效的文件响应".to_string()),
    }
}

#[tauri::command(async)]
pub fn remote_access_write_file(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    path: String,
    content: String,
    expected_sha256: Option<String>,
) -> Result<String, String> {
    if content.len() > MAX_REMOTE_TEXT_BYTES {
        return Err("单个文本文件编辑上限为 256 KiB".to_string());
    }
    let version = content_version(content.as_bytes());
    expect_ack(request_remote_access(
        &state,
        &device_id,
        &grant_id,
        RemoteAccessRequest::SaveFile {
            path,
            expected_sha256,
            bytes: content.into_bytes(),
        },
    )?)?;
    Ok(version)
}

#[tauri::command(async)]
pub fn remote_access_create_directory(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    path: String,
) -> Result<(), String> {
    expect_ack(request_remote_access(
        &state,
        &device_id,
        &grant_id,
        RemoteAccessRequest::CreateDirectory { path },
    )?)
}

#[tauri::command(async)]
pub fn remote_access_rename(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    path: String,
    new_path: String,
) -> Result<(), String> {
    expect_ack(request_remote_access(
        &state,
        &device_id,
        &grant_id,
        RemoteAccessRequest::Rename { path, new_path },
    )?)
}

#[tauri::command(async)]
pub fn remote_access_delete(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    path: String,
    recursive: bool,
) -> Result<(), String> {
    expect_ack(request_remote_access(
        &state,
        &device_id,
        &grant_id,
        RemoteAccessRequest::Delete { path, recursive },
    )?)
}

pub(super) fn request_remote_access(
    state: &AppState,
    device_id: &str,
    grant_id: &str,
    request: RemoteAccessRequest,
) -> Result<RemoteAccessResponse, String> {
    request_pinned_remote_access(
        state,
        device_id,
        None,
        WorkspaceCall::WorkspaceV2 {
            grant_id: Some(grant_id.into()),
            request,
        },
    )
}

pub(super) fn request_pinned_remote_access(
    state: &AppState,
    device_id: &str,
    expected_fingerprint: Option<&str>,
    request: WorkspaceCall,
) -> Result<RemoteAccessResponse, String> {
    workspace_exchange(state, device_id, expected_fingerprint, None, request)
        .map_err(ExchangeError::message)
}

pub(super) fn workspace_exchange(
    state: &AppState,
    device_id: &str,
    expected_fingerprint: Option<&str>,
    pinned: Option<&Peer>,
    request: WorkspaceCall,
) -> Result<RemoteAccessResponse, ExchangeError> {
    let (endpoint, peer) = endpoint_and_peer_for_device_id(state, device_id)?;
    if let Some(pin) = pinned {
        let trusted = state
            .trusted_devices
            .lock()
            .map_err(|error| error.to_string())?;
        if !trusted.iter().any(|d| {
            d.device_id == device_id && pin.matches(&crate::remote_access::workspace_peer(d))
        }) || peer.trusted_public_key.as_deref() != Some(&pin.public_key)
        {
            return Err(ExchangeError::Rejected(
                nekolattice_service::workspace::REVOKED.into(),
            ));
        }
    }
    if let Some(expected) = expected_fingerprint {
        if expected.is_empty() || peer.trusted_public_key_fingerprint.as_deref() != Some(expected) {
            return Err(ExchangeError::Rejected(
                "可信设备身份校验失败：签名指纹不匹配".into(),
            ));
        }
    }
    let address = (endpoint.host.as_str(), REMOTE_ACCESS_PORT)
        .to_socket_addrs()
        .map_err(|error| ExchangeError::Disconnected(format!("无法解析远程设备地址：{error}")))?
        .next()
        .ok_or_else(|| "远程设备没有可连接的地址".to_string())?;
    exchange(address, &state.device_identity, peer, request)
}

pub(super) fn exchange(
    address: std::net::SocketAddr,
    identity: &crate::device_identity::LocalDeviceIdentity,
    peer: TransferPeer,
    request: WorkspaceCall,
) -> Result<RemoteAccessResponse, ExchangeError> {
    let stream =
        TcpStream::connect_timeout(&address, REMOTE_ACCESS_CONNECT_TIMEOUT).map_err(|error| {
            ExchangeError::Disconnected(format!(
                "无法连接远程工作区（目标电脑可能未在设置中开启远程工作区）：{error}"
            ))
        })?;
    stream
        .set_nodelay(true)
        .map_err(|error| error.to_string())?;
    stream
        .set_read_timeout(Some(REMOTE_ACCESS_READ_TIMEOUT))
        .map_err(|error| error.to_string())?;
    stream
        .set_write_timeout(Some(REMOTE_ACCESS_READ_TIMEOUT))
        .map_err(|error| error.to_string())?;
    let mut stream = crate::remote_access::Connection::new(stream);
    let local_identity = identity.public_identity();
    let local_device_identity = identity.clone();
    let mut session = AuthenticatedSession::connect_initiator(
        &mut stream,
        &local_identity,
        move |binding| local_device_identity.sign_session_identity_binding(binding),
        move |identity, binding| verify_peer_matches_transfer_peer(&peer, identity, binding),
    )
    .map_err(|e| stream.classify(e))?;
    session
        .write_payload(&mut stream, MessageKind::AgentCommand, &request)
        .map_err(|e| stream.classify(e))?;
    let response: RemoteAccessResponse = session
        .read_payload_once(&mut stream, MessageKind::AgentResult)
        .map_err(|e| stream.classify(e))?;
    match response {
        RemoteAccessResponse::Error { message } => Err(ExchangeError::Rejected(message)),
        response => Ok(response),
    }
}

pub(super) fn expect_ack(response: RemoteAccessResponse) -> Result<(), String> {
    match response {
        RemoteAccessResponse::Ack => Ok(()),
        _ => Err("远程设备返回了无效的操作确认".to_string()),
    }
}
