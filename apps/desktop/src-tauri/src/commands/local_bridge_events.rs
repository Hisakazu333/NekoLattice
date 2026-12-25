//! Filter first, then calculate the cursor, counts and page. Nothing in the
//! response should disclose that a hidden workspace change took place.
use nekolattice_protocol::{
    LocalBridgeClientIdentity, LocalBridgeEvent, LocalBridgePermissionScope as Scope,
    LocalBridgePollEventsRequest,
};

use super::local_bridge_responses::LocalBridgeEventPage;
use super::{
    local_bridge_authorization_is_active, local_bridge_authorization_matches_client,
    local_bridge_events_response, local_bridge_pending_confirmation_response,
    LocalBridgeAuthorizationRecord, LocalBridgeResponseDto,
};

// A missing marker has already fallen out of the FIFO, along with all
// earlier events. The event ID is opaque and does not encode our ordering.
fn first_new_event(events: &[LocalBridgeEvent], after: Option<&str>) -> usize {
    let Some(id) = after else { return 0 };
    events
        .iter()
        .rposition(|e| local_bridge_event_id(e) == id)
        .map_or(0, |index| index + 1)
}

#[derive(Default)]
struct EventAccess {
    bundles: bool,
    transfers: bool,
    send: bool,
    import: bool,
    workspace_windows: Vec<(usize, u128)>,
}

impl EventAccess {
    fn for_poll(
        request: &LocalBridgePollEventsRequest,
        records: &[LocalBridgeAuthorizationRecord],
        events: &[LocalBridgeEvent],
        now_ms: u128,
    ) -> Option<Self> {
        let client = request.client.as_ref()?;
        let mut access = Self::default();
        for record in records.iter().filter(|r| {
            local_bridge_authorization_matches_client(r, client)
                && local_bridge_authorization_is_active(r, now_ms)
        }) {
            for scope in &record.scopes {
                match scope {
                    Scope::BundleRead => access.bundles = true,
                    Scope::TransferStatusRead => access.transfers = true,
                    Scope::BundleSend => access.send = true,
                    Scope::BundleImportRequest => access.import = true,
                    Scope::WorkspaceChangesRead if request.include_workspace_changes => {
                        let first = first_new_event(events, record.workspace_after_id.as_deref());
                        access.workspace_windows.push((first, record.granted_at_ms));
                    }
                    Scope::DeviceRead | Scope::WorkspaceChangesRead => {}
                }
            }
        }
        (access.bundles
            || access.transfers
            || access.send
            || access.import
            || !access.workspace_windows.is_empty())
        .then_some(access)
    }

    fn allows(
        &self,
        index: usize,
        event: &LocalBridgeEvent,
        client: &LocalBridgeClientIdentity,
        action_request_id: Option<&str>,
    ) -> bool {
        if let Some(id) = action_request_id {
            if !matches!(event, LocalBridgeEvent::ActionUpdated(action) if action.request_id == id)
            {
                return false;
            }
        }
        match event {
            LocalBridgeEvent::BundleReceived(_) => self.bundles,
            LocalBridgeEvent::TransferUpdated(_) => self.transfers,
            LocalBridgeEvent::WorkspaceChanged(event) => {
                self.workspace_windows.iter().any(|&(first, since)| {
                    index >= first && u128::from(event.change.changed_at_ms) >= since
                })
            }
            LocalBridgeEvent::BundleSendPreflight(event) => {
                self.send
                    && event.client_id == client.client_id
                    && event.client_app_kind == client.app_kind
            }
            LocalBridgeEvent::ActionUpdated(event) => {
                let allowed = match event.action_kind.as_str() {
                    "bundle.send" => self.send,
                    "bundle.import" | "bundle.rollback" => self.import,
                    _ => false,
                };
                allowed
                    && event.client_id == client.client_id
                    && event.client_app_kind == client.app_kind
            }
        }
    }
}

pub(super) fn local_bridge_event_snapshot(
    request: &LocalBridgePollEventsRequest,
    records: &[LocalBridgeAuthorizationRecord],
    events: &[LocalBridgeEvent],
    now_ms: u128,
) -> Result<LocalBridgeResponseDto, String> {
    let (Some(access), Some(client)) = (
        EventAccess::for_poll(request, records, events, now_ms),
        request.client.as_ref(),
    ) else {
        return Ok(local_bridge_pending_confirmation_response(
            request.request_id.clone(),
            request.client.clone(),
        ));
    };
    let after_event_id = request.after_event_id.as_deref();
    let limit = request.limit.unwrap_or(50);
    let mut after_cursor = after_event_id.is_none();
    let mut cursor_found = after_event_id.is_none();
    let mut output = Vec::new();
    let mut last_event_id = None;
    let mut next_after_event_id = None;
    let mut has_more = false;
    let mut visible_first_event_id = None;
    let mut visible_last_event_id = None;
    let mut visible_event_count = 0;
    for (index, event) in events.iter().enumerate() {
        let is_allowed = access.allows(index, event, client, request.action_request_id.as_deref());
        if is_allowed {
            let event_id = local_bridge_event_id(event).to_string();
            visible_first_event_id.get_or_insert_with(|| event_id.clone());
            visible_last_event_id = Some(event_id);
            visible_event_count += 1;
        }
        if !after_cursor {
            after_cursor =
                is_allowed && local_bridge_event_id(event) == after_event_id.unwrap_or_default();
            if after_cursor {
                cursor_found = true;
            }
            continue;
        }
        if !is_allowed {
            continue;
        }
        let event_id = local_bridge_event_id(event).to_string();
        if output.len() >= limit {
            has_more = true;
            continue;
        }
        output.push(serde_json::to_value(event).map_err(|error| error.to_string())?);
        last_event_id = Some(event_id.clone());
        next_after_event_id = Some(event_id);
    }
    let cursor_state = if visible_event_count == 0 {
        "empty"
    } else if cursor_found {
        "ok"
    } else {
        "missing"
    };
    let page = LocalBridgeEventPage {
        events: output,
        last_event_id,
        next_after_event_id,
        has_more,
        cursor_state,
        visible_first_event_id,
        visible_last_event_id,
        visible_event_count,
    };
    Ok(local_bridge_events_response(
        request.request_id.clone(),
        request.client.clone(),
        page,
    ))
}

fn local_bridge_event_id(event: &LocalBridgeEvent) -> &str {
    match event {
        LocalBridgeEvent::BundleReceived(event) => &event.event_id,
        LocalBridgeEvent::BundleSendPreflight(event) => &event.event_id,
        LocalBridgeEvent::ActionUpdated(event) => &event.event_id,
        LocalBridgeEvent::TransferUpdated(event) => &event.event_id,
        LocalBridgeEvent::WorkspaceChanged(event) => &event.event_id,
    }
}
