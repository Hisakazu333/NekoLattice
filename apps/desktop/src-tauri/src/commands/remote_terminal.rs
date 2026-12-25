//! Commands for a single, target-approved, isolated PTY.
use super::remote_access::{expect_ack, request_remote_access};
use super::*;
use crate::remote_access::{RemoteAccessRequest, RemoteAccessResponse, TerminalOutputChunk};
use nekolattice_protocol::workspace::RequestReceipt;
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
    let request = RemoteAccessRequest::StartTerminal {
        session_id: String::new(),
        cwd: ".".into(),
    };
    match request_remote_access(&state, &device_id, &grant_id, request)? {
        RemoteAccessResponse::Pending(r) => Ok(r),
        _ => Err("远程设备返回了无效的终端响应".into()),
    }
}

#[tauri::command(async)]
pub fn remote_access_claim_terminal(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    request_id: String,
) -> Result<RemoteAccessResponse, String> {
    let request = RemoteAccessRequest::ClaimTerminal { request_id };
    let response = request_remote_access(&state, &device_id, &grant_id, request)?;
    match response {
        RemoteAccessResponse::Pending(_) | RemoteAccessResponse::TerminalStarted { .. } => {
            Ok(response)
        }
        _ => Err("远程设备返回了无效的终端响应".into()),
    }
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
    expect_ack(request_remote_access(
        &state,
        &device_id,
        &grant_id,
        RemoteAccessRequest::ResizeTerminal {
            session_id,
            cols,
            rows,
        },
    )?)
}

#[tauri::command(async)]
pub fn remote_access_terminal_input(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    session_id: String,
    input: String,
) -> Result<(), String> {
    expect_ack(request_remote_access(
        &state,
        &device_id,
        &grant_id,
        RemoteAccessRequest::TerminalInput {
            session_id,
            bytes: input.into_bytes(),
        },
    )?)
}

#[tauri::command(async)]
pub fn remote_access_poll_terminal(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    session_id: String,
) -> Result<RemoteAccessTerminalOutputDto, String> {
    match request_remote_access(
        &state,
        &device_id,
        &grant_id,
        RemoteAccessRequest::PollTerminal {
            session_id,
            max_chunks: 64,
        },
    )? {
        RemoteAccessResponse::TerminalOutput {
            chunks,
            exited,
            exit_code,
            dropped_bytes,
            ..
        } => Ok(RemoteAccessTerminalOutputDto {
            chunks,
            exited,
            exit_code,
            dropped_bytes,
        }),
        _ => Err("远程设备返回了无效的终端输出".to_string()),
    }
}

#[tauri::command(async)]
pub fn remote_access_close_terminal(
    state: State<'_, AppState>,
    device_id: String,
    grant_id: String,
    session_id: String,
) -> Result<(), String> {
    expect_ack(request_remote_access(
        &state,
        &device_id,
        &grant_id,
        RemoteAccessRequest::CloseTerminal { session_id },
    )?)
}
