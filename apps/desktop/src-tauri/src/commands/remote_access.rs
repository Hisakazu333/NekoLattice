//! Thin Tauri command bridge delegating remote workspace operations to the
//! shared `RemoteWorkspaceClient`.

use super::*;
use crate::remote_access::{workspace_client, DirectoryEntryKind, RemoteAccessResponse};
use nekolattice_protocol::workspace::{AccessLevel, RequestReceipt};
use nekolattice_service::workspace::{WorkspaceClientError, WorkspaceStatus};
use serde::Serialize;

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
    workspace_client(&state)
        .get_workspace(&device_id)
        .map(WorkspaceStatus::into_response)
        .map_err(WorkspaceClientError::into_message)
}

#[tauri::command(async)]
pub fn remote_access_request(
    state: State<'_, AppState>,
    device_id: String,
    fingerprint: String,
    level: AccessLevel,
    reason: String,
) -> Result<RequestReceipt, String> {
    workspace_client(&state)
        .request_access(&device_id, &fingerprint, level, reason)
        .map_err(WorkspaceClientError::into_message)
}

#[tauri::command(async)]
pub fn remote_access_cancel_request(
    state: State<'_, AppState>,
    device_id: String,
    request_id: String,
) -> Result<(), String> {
    workspace_client(&state)
        .cancel_request(&device_id, request_id)
        .map_err(WorkspaceClientError::into_message)
}

#[tauri::command(async)]
pub fn remote_access_list_directory(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    path: String,
) -> Result<RemoteAccessDirectoryDto, String> {
    let directory = workspace_client(&state)
        .list_directory(&device_id, &grant_id, path)
        .map_err(WorkspaceClientError::into_message)?;
    Ok(RemoteAccessDirectoryDto {
        path: directory.path,
        entries: directory
            .entries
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
        truncated: directory.truncated,
    })
}

#[tauri::command(async)]
pub fn remote_access_read_file(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    path: String,
) -> Result<RemoteAccessFileDto, String> {
    let file = workspace_client(&state)
        .read_text(&device_id, &grant_id, path)
        .map_err(WorkspaceClientError::into_message)?;
    Ok(RemoteAccessFileDto {
        path: file.path,
        content: file.content,
        version: file.version,
        size: file.size,
    })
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
    workspace_client(&state)
        .write_text(&device_id, &grant_id, path, content, expected_sha256)
        .map_err(WorkspaceClientError::into_message)
}

#[tauri::command(async)]
pub fn remote_access_create_directory(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    path: String,
) -> Result<(), String> {
    workspace_client(&state)
        .create_directory(&device_id, &grant_id, path)
        .map_err(WorkspaceClientError::into_message)
}

#[tauri::command(async)]
pub fn remote_access_rename(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    path: String,
    new_path: String,
) -> Result<(), String> {
    workspace_client(&state)
        .rename(&device_id, &grant_id, path, new_path)
        .map_err(WorkspaceClientError::into_message)
}

#[tauri::command(async)]
pub fn remote_access_delete(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    path: String,
    recursive: bool,
) -> Result<(), String> {
    workspace_client(&state)
        .delete(&device_id, &grant_id, path, recursive)
        .map_err(WorkspaceClientError::into_message)
}
