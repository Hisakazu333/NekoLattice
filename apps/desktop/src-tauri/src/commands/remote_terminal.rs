//! Commands for a single, target-approved, isolated PTY, bridged through the
//! shared `RemoteWorkspaceClient`.
use super::*;
use crate::remote_access::{workspace_client, RemoteAccessResponse, TerminalOutputChunk};
use nekolattice_protocol::workspace::RequestReceipt;
use nekolattice_service::workspace::{TerminalClaim, WorkspaceClientError};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct RemoteAccessTerminalOutputDto {
    pub chunks: Vec<TerminalOutputChunk>,
    pub exited: bool,
    pub exit_code: Option<i32>,
    pub dropped_bytes: u64,
}

#[tauri::command(async)]
pub fn remote_access_start_terminal(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
) -> Result<RequestReceipt, String> {
    workspace_client(&state)
        .start_terminal(&device_id, &grant_id)
        .map_err(WorkspaceClientError::into_message)
}

#[tauri::command(async)]
pub fn remote_access_claim_terminal(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    request_id: String,
) -> Result<RemoteAccessResponse, String> {
    workspace_client(&state)
        .claim_terminal(&device_id, &grant_id, request_id)
        .map(TerminalClaim::into_response)
        .map_err(WorkspaceClientError::into_message)
}

#[tauri::command(async)]
pub fn remote_access_resize_terminal(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    workspace_client(&state)
        .resize_terminal(&device_id, &grant_id, session_id, cols, rows)
        .map_err(WorkspaceClientError::into_message)
}

#[tauri::command(async)]
pub fn remote_access_terminal_input(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    session_id: String,
    input: String,
) -> Result<(), String> {
    workspace_client(&state)
        .terminal_input(&device_id, &grant_id, session_id, input.into_bytes())
        .map_err(WorkspaceClientError::into_message)
}

#[tauri::command(async)]
pub fn remote_access_poll_terminal(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    session_id: String,
) -> Result<RemoteAccessTerminalOutputDto, String> {
    let output = workspace_client(&state)
        .poll_terminal(&device_id, &grant_id, session_id, 64)
        .map_err(WorkspaceClientError::into_message)?;
    Ok(RemoteAccessTerminalOutputDto {
        chunks: output.chunks,
        exited: output.exited,
        exit_code: output.exit_code,
        dropped_bytes: output.dropped_bytes,
    })
}

#[tauri::command(async)]
pub fn remote_access_close_terminal(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    session_id: String,
) -> Result<(), String> {
    workspace_client(&state)
        .close_terminal(&device_id, &grant_id, session_id)
        .map_err(WorkspaceClientError::into_message)
}
