//! Isolated remote terminal methods on `RemoteWorkspaceClient`.

use nekolattice_protocol::workspace::{RemoteAccessRequest, RemoteAccessResponse, RequestReceipt};

use super::{
    expect_ack, RemoteTerminalOutput, RemoteWorkspaceClient, TerminalClaim, WorkspaceClientError,
    WorkspaceClientErrorKind, WorkspaceClientIdentity, WorkspacePeerDirectory,
};

impl<I, D> RemoteWorkspaceClient<I, D>
where
    I: WorkspaceClientIdentity,
    D: WorkspacePeerDirectory,
{
    pub fn start_terminal(
        &self,
        device_id: &str,
        grant_id: &str,
    ) -> Result<RequestReceipt, WorkspaceClientError> {
        let request = RemoteAccessRequest::StartTerminal {
            session_id: String::new(),
            cwd: ".".into(),
        };
        match self.call_granted(device_id, grant_id, request)? {
            RemoteAccessResponse::Pending(receipt) => Ok(receipt),
            _ => Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::InvalidResponse,
                "远程设备返回了无效的终端响应",
            )),
        }
    }

    pub fn claim_terminal(
        &self,
        device_id: &str,
        grant_id: &str,
        request_id: String,
    ) -> Result<TerminalClaim, WorkspaceClientError> {
        match self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::ClaimTerminal { request_id },
        )? {
            RemoteAccessResponse::Pending(receipt) => Ok(TerminalClaim::Pending(receipt)),
            RemoteAccessResponse::TerminalStarted {
                session_id,
                cwd,
                shell_label,
            } => Ok(TerminalClaim::Started {
                session_id,
                cwd,
                shell_label,
            }),
            _ => Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::InvalidResponse,
                "远程设备返回了无效的终端响应",
            )),
        }
    }

    pub fn resize_terminal(
        &self,
        device_id: &str,
        grant_id: &str,
        session_id: String,
        cols: u16,
        rows: u16,
    ) -> Result<(), WorkspaceClientError> {
        expect_ack(self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::ResizeTerminal {
                session_id,
                cols,
                rows,
            },
        )?)
    }

    pub fn terminal_input(
        &self,
        device_id: &str,
        grant_id: &str,
        session_id: String,
        bytes: Vec<u8>,
    ) -> Result<(), WorkspaceClientError> {
        expect_ack(self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::TerminalInput { session_id, bytes },
        )?)
    }

    pub fn poll_terminal(
        &self,
        device_id: &str,
        grant_id: &str,
        session_id: String,
        max_chunks: u16,
    ) -> Result<RemoteTerminalOutput, WorkspaceClientError> {
        match self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::PollTerminal {
                session_id,
                max_chunks,
            },
        )? {
            RemoteAccessResponse::TerminalOutput {
                chunks,
                exited,
                exit_code,
                dropped_bytes,
                ..
            } => Ok(RemoteTerminalOutput {
                chunks,
                exited,
                exit_code,
                dropped_bytes,
            }),
            _ => Err(WorkspaceClientError::new(
                WorkspaceClientErrorKind::InvalidResponse,
                "远程设备返回了无效的终端输出",
            )),
        }
    }

    pub fn close_terminal(
        &self,
        device_id: &str,
        grant_id: &str,
        session_id: String,
    ) -> Result<(), WorkspaceClientError> {
        expect_ack(self.call_granted(
            device_id,
            grant_id,
            RemoteAccessRequest::CloseTerminal { session_id },
        )?)
    }
}
