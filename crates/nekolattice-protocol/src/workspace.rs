//! AgentCommand/AgentResult for remote workspaces. v2 wraps each operation so a v1
//! host cannot silently ignore the grant id and execute it with its old permissions.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AccessLevel {
    Read,
    ReadWrite,
    ReadWriteDelete,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum WorkspaceCall {
    WorkspaceV2 {
        grant_id: Option<String>,
        request: RemoteAccessRequest,
    },
    #[serde(untagged)]
    Legacy(RemoteAccessRequest),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RequestReceipt {
    pub request_id: String,
    pub expires_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GrantedWorkspace {
    pub grant_id: String,
    pub level: AccessLevel,
    pub expires_at_ms: Option<u64>,
    pub terminal_enabled: bool,
    pub root_label: String,
    pub current_path: String,
}

pub const MAX_FILE_CHUNK_BYTES: u32 = 1024 * 1024;
pub const MAX_FILE_READ_BYTES: u32 = 256 * 1024;

/// 控制端可发起的请求。没有「选择根目录」：共享文件夹只能由被控端用户在本机设置里选择（#296）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum RemoteAccessRequest {
    GetWorkspace,
    RequestAccess {
        level: AccessLevel,
        reason: String,
    },
    CancelRequest {
        request_id: String,
    },
    SaveFile {
        path: String,
        expected_sha256: Option<String>,
        bytes: Vec<u8>,
    },
    ListDirectory {
        path: String,
    },
    ReadFile {
        path: String,
        offset: u64,
        max_bytes: u32,
    },
    WriteFile {
        path: String,
        offset: u64,
        truncate: bool,
        bytes: Vec<u8>,
    },
    CreateDirectory {
        path: String,
    },
    Rename {
        path: String,
        new_path: String,
    },
    Delete {
        path: String,
        recursive: bool,
    },
    StartTerminal {
        session_id: String,
        cwd: String,
    },
    ClaimTerminal {
        request_id: String,
    },
    ResizeTerminal {
        session_id: String,
        cols: u16,
        rows: u16,
    },
    TerminalInput {
        session_id: String,
        bytes: Vec<u8>,
    },
    PollTerminal {
        session_id: String,
        max_chunks: u16,
    },
    CloseTerminal {
        session_id: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DirectoryEntryKind {
    File,
    Directory,
    Symlink,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DirectoryEntry {
    pub name: String,
    pub path: String,
    pub kind: DirectoryEntryKind,
    pub size: u64,
    /// u64 毫秒：u128 在内部标记枚举（`#[serde(tag = ...)]`）里无法反序列化。
    pub modified_unix_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TerminalOutputStream {
    Stdout,
    Stderr,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TerminalOutputChunk {
    pub stream: TerminalOutputStream,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RemoteAccessResponse {
    Granted(GrantedWorkspace),
    Locked {
        pending: Option<RequestReceipt>,
        retry_after_ms: u64,
    },
    Pending(RequestReceipt),
    /// 只返回共享文件夹名称，不把被控端的绝对路径（含用户名等）发给控制端。
    WorkspaceOpened {
        root_label: String,
        current_path: String,
    },
    Directory {
        path: String,
        entries: Vec<DirectoryEntry>,
        truncated: bool,
    },
    FileChunk {
        path: String,
        offset: u64,
        bytes: Vec<u8>,
        eof: bool,
        total_bytes: u64,
    },
    Ack,
    TerminalStarted {
        session_id: String,
        cwd: String,
        shell_label: String,
    },
    TerminalOutput {
        session_id: String,
        chunks: Vec<TerminalOutputChunk>,
        exited: bool,
        exit_code: Option<i32>,
        dropped_bytes: u64,
    },
    Error {
        message: String,
    },
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{from_value, json, to_value};

    // What an old host was able to deserialize. A v2 call sent to a legacy
    // build must fail at the outer tag, even for a command they both know.
    #[derive(Deserialize)]
    #[serde(tag = "op", rename_all = "snake_case")]
    enum Legacy {
        GetWorkspace,
        Delete,
        ListDirectory,
        StartTerminal,
    }

    #[test]
    fn v1_can_probe_but_cannot_silently_downgrade_a_v2_operation() {
        let call = WorkspaceCall::Legacy(RemoteAccessRequest::GetWorkspace);
        let probe = to_value(&call).unwrap();
        assert_eq!(probe, json!({"op":"get_workspace"}));
        assert!(from_value::<Legacy>(probe.clone()).is_ok());
        assert_eq!(from_value::<WorkspaceCall>(probe).unwrap(), call);
        let req = RemoteAccessRequest::Delete {
            path: "notes".into(),
            recursive: false,
        };
        let legacy = to_value(&req).unwrap();
        assert!(from_value::<Legacy>(legacy.clone()).is_ok());
        assert!(matches!(
            from_value::<WorkspaceCall>(legacy),
            Ok(WorkspaceCall::Legacy(_))
        ));
        let v2 = WorkspaceCall::WorkspaceV2 {
            grant_id: Some("approval".into()),
            request: req,
        };
        let value = to_value(&v2).unwrap();
        assert_eq!(value["op"], "workspace_v2");
        assert!(from_value::<Legacy>(value.clone()).is_err());
        assert_eq!(from_value::<WorkspaceCall>(value).unwrap(), v2);
    }

    #[test]
    fn authorization_and_root_selection_are_local_only() {
        for op in [
            "grant",
            "approve_terminal",
            "select_workspace_root",
            "manage",
            "clear_audit",
        ] {
            let inner = json!({"op":op,"root_path":"untrusted"});
            assert!(from_value::<WorkspaceCall>(inner.clone()).is_err());
            assert!(
                from_value::<WorkspaceCall>(json!({"op":"workspace_v2","request":inner})).is_err()
            );
        }
        let unknown = json!({"op":"workspace_v2","request":{"op":"request_access","level":"owner","reason":""}});
        assert!(from_value::<WorkspaceCall>(unknown).is_err());
    }

    #[test]
    fn locked_does_not_name_any_directory_or_expose_other_grants() {
        let msg = RemoteAccessResponse::Locked {
            pending: None,
            retry_after_ms: 23,
        };
        assert_eq!(
            to_value(&msg).unwrap(),
            json!({"kind":"locked","pending":null,"retry_after_ms":23})
        );
        for (level, wire) in [
            (AccessLevel::Read, "read"),
            (AccessLevel::ReadWrite, "read_write"),
            (AccessLevel::ReadWriteDelete, "read_write_delete"),
        ] {
            let msg = RemoteAccessResponse::Granted(GrantedWorkspace {
                level,
                grant_id: "id".into(),
                expires_at_ms: Some(123),
                terminal_enabled: false,
                root_label: "Sketches".into(),
                current_path: ".".into(),
            });
            let value = to_value(&msg).unwrap();
            assert_eq!(value["kind"], "granted");
            assert_eq!(value["level"], wire);
            assert_eq!(from_value::<RemoteAccessResponse>(value).unwrap(), msg);
        }
    }
}
