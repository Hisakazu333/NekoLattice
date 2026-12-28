//! Workspace copy IPC. The renderer supplies a remote relative path, never a local path.
//! An explicit, single-item OS picker decides what may leave or enter this computer.
use super::path_dialog::{choose_paths, PathDialogKind};
use super::remote_access::workspace_exchange;
use super::AppState;
use super::{
    new_transfer_history_record, now_ms, push_transfer_history_record, TransferHistoryRecord,
};
use nekolattice_service::workspace::{
    copy::{CopyControl, CopyJobs, CopyStatus, WorkspaceCopy},
    REVOKED,
};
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
        let peer = state
            .trusted_devices
            .lock()
            .map_err(|e| e.to_string())?
            .iter()
            .find(|d| {
                d.device_id == request.device_id
                    && !request.fingerprint.is_empty()
                    && d.public_key_fingerprint == request.fingerprint
            })
            .map(crate::remote_access::workspace_peer)
            .ok_or(REVOKED)?;
        if request.grant_id.is_empty() {
            return Err(REVOKED.into());
        }
        let job = jobs.start(request.id)?;
        let upload = matches!(request.action, CopyAction::Upload { .. });
        job.describe(
            &peer,
            request.grant_id.clone(),
            request.root_label.clone(),
            upload,
        )?;
        let kind = if upload {
            PathDialogKind::WorkspaceFile
        } else {
            PathDialogKind::WorkspaceDestination
        };
        let picked = choose_paths(kind, Some(&request.title))?;
        let Some(local) = picked.first() else {
            return Ok(None);
        };
        let path = Path::new(local);
        let start = now_ms();
        let mut copy = WorkspaceCopy {
            job: &job,
            root_label: &request.root_label,
            request: |op| {
                workspace_exchange(
                    &state,
                    &peer.device_id,
                    Some(&peer.fingerprint),
                    Some(&peer),
                    nekolattice_protocol::workspace::WorkspaceCall::WorkspaceV2 {
                        grant_id: Some(request.grant_id.clone()),
                        request: op,
                    },
                )
            },
        };
        let result = match request.action {
            CopyAction::Upload { directory } => copy.upload(&directory, path),
            CopyAction::Download {
                path: remote,
                size,
                modified_at_ms,
            } => copy.download(&remote, size, modified_at_ms, path),
        };
        if let Ok(status) = job.status() {
            if !status.name.is_empty() {
                let record = history(&status, &result, local, start);
                if let Err(error) = push_transfer_history_record(&state.transfer_history, record) {
                    eprintln!("NekoLattice: failed to persist transfer history: {error}");
                }
            }
        }
        job.finish(&result);
        result.map(Some)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn workspace_copy_tasks(jobs: State<'_, CopyJobs>) -> Result<Vec<CopyStatus>, String> {
    jobs.list()
}

#[tauri::command]
pub fn control_workspace_copy(jobs: State<'_, CopyJobs>, id: String, action: CopyControl) -> bool {
    jobs.control(&id, action)
}

// One ordinary history row per job, not per connection. Keep workspace access
// out of the normal resend and automatic clipboard paths: neither is consented to.
fn history(
    task: &CopyStatus,
    result: &Result<String, String>,
    local: &str,
    start: u128,
) -> TransferHistoryRecord {
    let outcome = match result {
        Ok(_) => "completed",
        Err(e) if e == "传输已取消" => "cancelled",
        Err(_) => "failed",
    };
    let mut record = new_transfer_history_record(
        format!("workspace-{start}-{}", task.id),
        if task.upload { "send" } else { "receive" },
        outcome,
        task.name.clone(),
        1,
        task.total,
        if matches!(task.phase, "verify" | "publish") {
            task.total
        } else {
            task.bytes
        },
        start,
    );
    record.peer_device_id = Some(task.device_id.clone());
    record.peer_name = Some(task.device_name.clone());
    if result.is_ok() {
        record.security_mode = Some("authenticated_encrypted_session".into());
        if !task.upload {
            record.receive_dir = Some(local.into());
        }
    } else if outcome == "failed" {
        record.error_message = result.as_ref().err().cloned();
    }
    record.updated_at_ms = now_ms();
    record
}
