//! Desktop decisions for the in-process authorization prompt. The access
//! token never goes in a status snapshot, and a stale decision is harmless.
use super::super::*;

#[tauri::command(async)]
pub fn confirm_local_bridge_authorization(
    state: State<'_, AppState>,
    decision_id: u64,
    authorization_code: String,
) -> Result<LocalBridgeAuthorizationDto, String> {
    let now = now_ms();
    let authorization = confirm_local_bridge_runtime_authorization_at(
        &state.local_bridge_runtime,
        decision_id,
        &authorization_code,
        now,
        |records| save_local_bridge_authorizations(records, now),
    )?;
    Ok(local_bridge_authorization_to_dto(authorization))
}

#[tauri::command(async)]
pub fn decline_local_bridge_authorization(
    state: State<'_, AppState>,
    decision_id: u64,
) -> Result<(), String> {
    decline_authorization_at(&state.local_bridge_runtime, decision_id)
}

const STALE: &str = "授权请求已变更或过期，请重新核对";

pub(crate) fn decline_authorization_at(
    runtime: &LocalBridgeRuntimeState,
    decision_id: u64,
) -> Result<(), String> {
    let mut pending = runtime
        .pending_authorization
        .lock()
        .map_err(|error| error.to_string())?;
    if pending
        .as_ref()
        .is_none_or(|item| item.decision_id != decision_id)
    {
        return Err(STALE.to_string());
    }
    *pending = None;
    Ok(())
}

pub(crate) fn confirm_local_bridge_runtime_authorization_at(
    runtime: &LocalBridgeRuntimeState,
    decision_id: u64,
    authorization_code: &str,
    now_ms: u128,
    persist: impl FnOnce(&[LocalBridgeAuthorizationRecord]) -> Result<(), String>,
) -> Result<LocalBridgeAuthorizationRecord, String> {
    let mut pending_guard = runtime
        .pending_authorization
        .lock()
        .map_err(|error| error.to_string())?;
    let pending = pending_guard
        .as_ref()
        .filter(|item| item.decision_id == decision_id && item.expires_at_ms >= now_ms)
        .ok_or_else(|| STALE.to_string())?;
    let mut authorization =
        confirm_pending_local_bridge_authorization(pending, authorization_code, now_ms)
            .map_err(|_| "授权码不匹配".to_string())?;
    let mut records = runtime
        .authorizations
        .lock()
        .map_err(|error| error.to_string())?;
    // Publishing holds the same locks in the same order. A timestamp alone
    // cannot distinguish two changes in the millisecond of approval.
    if authorization
        .scopes
        .contains(&LocalBridgePermissionScope::WorkspaceChangesRead)
    {
        let events = runtime.events.lock().map_err(|error| error.to_string())?;
        authorization.workspace_after_id = events.iter().rev().find_map(|event| match event {
            LocalBridgeEvent::WorkspaceChanged(change) => Some(change.event_id.clone()),
            _ => None,
        });
    }
    let mut next = records.clone();
    next.push(authorization.clone());
    persist(&next)?;
    *records = next;
    *pending_guard = None;
    Ok(authorization)
}

#[tauri::command(async)]
pub fn get_local_bridge_runtime_status(
    state: State<'_, AppState>,
) -> Result<LocalBridgeRuntimeStatusDto, String> {
    Ok(local_bridge_runtime_status_to_dto(
        local_bridge_runtime::local_bridge_runtime_status(&state.local_bridge_runtime),
    ))
}

#[tauri::command(async)]
pub fn list_local_bridge_authorizations(
    state: State<'_, AppState>,
) -> Result<LocalBridgeAuthorizationListDto, String> {
    let now_ms = now_ms();
    let pruned_count =
        prune_local_bridge_authorizations_and_persist(&state.local_bridge_runtime, now_ms)?;
    Ok(LocalBridgeAuthorizationListDto {
        authorizations: local_bridge_authorizations_to_dtos(list_local_bridge_authorizations_at(
            &state.local_bridge_runtime,
            now_ms,
        )),
        pruned_count,
    })
}

#[tauri::command(async)]
pub fn revoke_local_bridge_authorization(
    state: State<'_, AppState>,
    client_id: String,
    app_kind: Option<String>,
    scope: String,
) -> Result<LocalBridgeAuthorizationRevokeDto, String> {
    let now = now_ms();
    let selected = match scope.as_str() {
        "all" => None,
        _ => Some(parse_local_bridge_permission_scope(&scope)?),
    };
    let revoked = revoke_local_bridge_authorization_at(
        &state.local_bridge_runtime,
        &client_id,
        app_kind.as_deref(),
        selected,
        now,
        &local_bridge_authorizations_file_path()?,
    )?;
    Ok(LocalBridgeAuthorizationRevokeDto {
        revoked,
        authorizations: local_bridge_authorizations_to_dtos(list_local_bridge_authorizations_at(
            &state.local_bridge_runtime,
            now,
        )),
    })
}

pub(crate) fn revoke_local_bridge_authorization_at(
    runtime: &LocalBridgeRuntimeState,
    client_id: &str,
    app_kind: Option<&str>,
    scope: Option<LocalBridgePermissionScope>,
    now_ms: u128,
    authorizations_path: &Path,
) -> Result<bool, String> {
    let mut records = runtime
        .authorizations
        .lock()
        .map_err(|error| error.to_string())?;
    let mut next = records.clone();
    for record in next
        .iter_mut()
        .filter(|record| record.client_id == client_id && record.app_kind.as_deref() == app_kind)
    {
        record
            .scopes
            .retain(|candidate| scope.is_some_and(|scope| *candidate != scope));
    }
    next.retain(|record| !record.scopes.is_empty());
    if next == *records {
        return Ok(false);
    }
    save_local_bridge_authorizations_at(authorizations_path, &next, now_ms)?;
    *records = next;
    super::events::wake_event_polls(runtime);
    Ok(true)
}

#[tauri::command(async)]
pub fn prune_local_bridge_authorizations(
    state: State<'_, AppState>,
) -> Result<LocalBridgeAuthorizationListDto, String> {
    let now_ms = now_ms();
    let pruned_count =
        prune_local_bridge_authorizations_and_persist(&state.local_bridge_runtime, now_ms)?;
    Ok(LocalBridgeAuthorizationListDto {
        authorizations: local_bridge_authorizations_to_dtos(list_local_bridge_authorizations_at(
            &state.local_bridge_runtime,
            now_ms,
        )),
        pruned_count,
    })
}
