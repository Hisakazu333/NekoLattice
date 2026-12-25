use super::super::*;
use super::*;
use nekolattice_protocol::{
    LocalBridgePollEventsRequest, LocalBridgeWorkspaceChangedEvent, WorkspaceChange,
};

pub(crate) const LOCAL_BRIDGE_EVENT_QUEUE_LIMIT: usize = 256;

pub(crate) fn push_local_bridge_runtime_event(
    runtime: &LocalBridgeRuntimeState,
    event: LocalBridgeEvent,
) -> Result<(), String> {
    event.validate().map_err(|error| error.message)?;
    let mut events = runtime.events.lock().map_err(|error| error.to_string())?;
    events.push(event);
    if events.len() > LOCAL_BRIDGE_EVENT_QUEUE_LIMIT {
        let excess = events.len() - LOCAL_BRIDGE_EVENT_QUEUE_LIMIT;
        events.drain(0..excess);
    }
    runtime.events_signal.notify_all();
    Ok(())
}

pub(crate) fn push_local_bridge_transfer_status_event(
    runtime: &LocalBridgeRuntimeState,
    transfer_id: &str,
    status: &TransferStatusState,
) -> Result<(), String> {
    let Some(phase) = local_bridge_transfer_phase_from_status(&status.phase) else {
        return Ok(());
    };
    push_local_bridge_runtime_event(
        runtime,
        LocalBridgeEvent::TransferUpdated(nekolattice_protocol::LocalBridgeTransferUpdatedEvent {
            event_id: format!(
                "transfer:{transfer_id}:{}:{}-{}",
                status.phase,
                status.updated_at_ms,
                next_event_seq()
            ),
            transfer_id: transfer_id.to_string(),
            phase,
            bytes_transferred: status.bytes_transferred.min(status.total_bytes),
            total_bytes: status.total_bytes,
        }),
    )
}

pub(crate) fn push_local_bridge_bundle_received_event(
    runtime: &LocalBridgeRuntimeState,
    transfer_id: &str,
    bundle: &ReceivedBundleReport,
) -> Result<(), String> {
    push_local_bridge_runtime_event(
        runtime,
        LocalBridgeEvent::BundleReceived(nekolattice_protocol::LocalBridgeBundleReceivedEvent {
            event_id: format!("bundle:{transfer_id}:{}", bundle.bundle_id),
            transfer_id: transfer_id.to_string(),
            bundle_id: bundle.bundle_id.clone(),
            bundle_type: bundle.bundle_type,
            display_name: bundle.display_name.clone(),
            source_app: bundle.source_app.clone(),
            file_count: bundle.file_count,
            total_bytes: bundle.total_bytes,
            import_allowed: bundle.import_allowed,
        }),
    )
}

pub(crate) fn set_transfer_status_and_push_bridge_event(
    transfer_status: &Arc<Mutex<Option<TransferStatusState>>>,
    runtime: &LocalBridgeRuntimeState,
    transfer_id: &str,
    status: TransferStatusState,
) {
    set_transfer_status(transfer_status, status.clone());
    let _ = push_local_bridge_transfer_status_event(runtime, transfer_id, &status);
}

pub(crate) fn local_bridge_transfer_phase_from_status(
    phase: &str,
) -> Option<nekolattice_protocol::LocalBridgeTransferPhase> {
    match phase {
        "queued" | "connecting" | "awaiting_approval" | "accepted" | "auto_accepted" => {
            Some(nekolattice_protocol::LocalBridgeTransferPhase::Queued)
        }
        "sending" | "transferring" | "retrying" => {
            Some(nekolattice_protocol::LocalBridgeTransferPhase::Sending)
        }
        "receiving" => Some(nekolattice_protocol::LocalBridgeTransferPhase::Receiving),
        "verifying" => Some(nekolattice_protocol::LocalBridgeTransferPhase::Receiving),
        "completed" => Some(nekolattice_protocol::LocalBridgeTransferPhase::Completed),
        "failed" | "blocked" | "expired" | "declined" => {
            Some(nekolattice_protocol::LocalBridgeTransferPhase::Failed)
        }
        "cancelled" | "closed" => Some(nekolattice_protocol::LocalBridgeTransferPhase::Cancelled),
        _ => None,
    }
}

pub(crate) fn publish_workspace_change(
    runtime: &LocalBridgeRuntimeState,
    change: WorkspaceChange,
) -> Result<(), String> {
    // Do not retain filenames if no local app has permission to see them.
    let at = u128::from(change.changed_at_ms);
    let records = runtime.authorizations.lock().map_err(|e| e.to_string())?;
    if !records.iter().any(|record| {
        record.granted_at_ms <= at
            && local_bridge_authorization_is_active(record, at)
            && record
                .scopes
                .contains(&LocalBridgePermissionScope::WorkspaceChangesRead)
    }) {
        return Ok(());
    }
    push_local_bridge_runtime_event(
        runtime,
        LocalBridgeEvent::WorkspaceChanged(LocalBridgeWorkspaceChangedEvent {
            event_id: format!("workspace:{at}:{}", next_event_seq()),
            change,
        }),
    )
}

// Always lock authorizations before the event queue. Wait with only the
// queue locked so a concurrent revoke or write cannot be lost between
// taking the snapshot and registering the waiter.
pub(super) fn poll_local_bridge_events(
    runtime: &LocalBridgeRuntimeState,
    request: &LocalBridgePollEventsRequest,
    allow_wait: bool,
    started_ms: u128,
) -> Result<(LocalBridgeResponseDto, u128), String> {
    let started = Instant::now();
    let timeout = Duration::from_millis(request.timeout_ms.unwrap_or(0).min(30_000));
    loop {
        let records = runtime.authorizations.lock().map_err(|e| e.to_string())?;
        let events = runtime.events.lock().map_err(|e| e.to_string())?;
        let now = started_ms.saturating_add(started.elapsed().as_millis());
        let response = local_bridge_event_snapshot(request, &records, &events, now)?;
        let remaining = timeout.saturating_sub(started.elapsed());
        if !allow_wait
            || remaining.is_zero()
            || response.status != "ok"
            || !response.events.is_empty()
            || response.events_cursor_state == "missing"
        {
            return Ok((response, now));
        }
        // Wake at expiry even if no producer adds another event.
        let until_expiry = records
            .iter()
            .filter(|r| {
                request
                    .client
                    .as_ref()
                    .is_some_and(|c| local_bridge_authorization_matches_client(r, c))
            })
            .filter_map(|r| r.expires_at_ms)
            .filter(|end| *end >= now)
            .min()
            .map(|end| Duration::from_millis((end - now).min(30_000) as u64 + 1))
            .unwrap_or(remaining);
        drop(records);
        drop(
            runtime
                .events_signal
                .wait_timeout(events, remaining.min(until_expiry))
                .map_err(|e| e.to_string())?,
        );
    }
}

pub(super) fn wake_event_polls(runtime: &LocalBridgeRuntimeState) {
    let _queue = runtime.events.lock().unwrap_or_else(|e| e.into_inner());
    runtime.events_signal.notify_all();
}

/// 同毫秒内两次同 phase 的进度事件会产生重复 event_id，导致长轮询唤醒
/// 条件与游标分页失效；追加单调序号保证唯一。
pub(crate) fn next_event_seq() -> u64 {
    use std::sync::atomic::{AtomicU64, Ordering};
    static SEQ: AtomicU64 = AtomicU64::new(0);
    SEQ.fetch_add(1, Ordering::Relaxed)
}
