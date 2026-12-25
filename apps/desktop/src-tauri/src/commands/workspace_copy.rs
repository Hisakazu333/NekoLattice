//! Workspace copy IPC. The renderer supplies a remote relative path, never a local path.
//! An explicit, single-item OS picker decides what may leave or enter this computer.
use super::path_dialog::{choose_paths, PathDialogKind};
use super::remote_access::request_pinned_remote_access;
use super::AppState;
use crate::remote_access::file_copy::{CopyJobs, CopyStatus, WorkspaceCopy};
use serde::Deserialize;
use std::path::Path;
use tauri::{AppHandle, Manager, State};

#[derive(Deserialize)]
#[serde(tag = "direction", rename_all = "snake_case", deny_unknown_fields)]
pub enum CopyAction {
    Upload {
        directory: String,
    },
    Download {
        path: String,
        size: u64,
        modified_at_ms: Option<u64>,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CopyRequest {
    id: String,
    device_id: String,
    fingerprint: String,
    grant_id: String,
    root_label: String,
    title: String,
    action: CopyAction,
}

#[tauri::command]
pub async fn remote_access_copy_file(
    app: AppHandle,
    request: CopyRequest,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let jobs = app.state::<CopyJobs>();
        let state = app.state::<AppState>();
        let job = jobs.start(request.id)?;
        let kind = match request.action {
            CopyAction::Upload { .. } => PathDialogKind::WorkspaceFile,
            CopyAction::Download { .. } => PathDialogKind::WorkspaceDestination,
        };
        let picked = choose_paths(kind, Some(&request.title))?;
        let Some(local) = picked.first() else {
            return Ok(None);
        };
        let path = Path::new(local);
        let mut copy = WorkspaceCopy {
            job: &job,
            root_label: &request.root_label,
            request: |op| {
                request_pinned_remote_access(
                    &state,
                    &request.device_id,
                    Some(&request.fingerprint),
                    nekolattice_protocol::workspace::WorkspaceCall::WorkspaceV2 {
                        grant_id: Some(request.grant_id.clone()),
                        request: op,
                    },
                )
            },
        };
        match request.action {
            CopyAction::Upload { directory } => copy.upload(&directory, path),
            CopyAction::Download {
                path: remote,
                size,
                modified_at_ms,
            } => copy.download(&remote, size, modified_at_ms, path),
        }
        .map(Some)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn workspace_copy_status(jobs: State<'_, CopyJobs>, id: String) -> Option<CopyStatus> {
    jobs.status(&id)
}

#[tauri::command]
pub fn cancel_workspace_copy(jobs: State<'_, CopyJobs>, id: String) -> bool {
    jobs.cancel(&id)
}
