import { readFileSync } from "node:fs";
import { requireFlag } from "./shared.mjs";

export function nextCursorFromResponse(flags) {
  const responsePath = requireFlag(flags, "response");
  const response = JSON.parse(readFileSync(responsePath, "utf8"));
  const cursorState = response.events_cursor_state ?? "ok";
  if (cursorState === "missing") {
    return {
      after_event_id: null,
      cursor_state: cursorState,
      reset_required: true,
      visible_first_event_id: response.events_visible_first_id ?? null,
      visible_last_event_id: response.events_visible_last_id ?? null,
      visible_event_count: Number(response.events_visible_count ?? 0)
    };
  }
  return {
    after_event_id: response.events_next_after_id ?? null,
    cursor_state: cursorState,
    reset_required: false,
    visible_first_event_id: response.events_visible_first_id ?? null,
    visible_last_event_id: response.events_visible_last_id ?? null,
    visible_event_count: Number(response.events_visible_count ?? 0)
  };
}

export function eventStateFromEventsResponse(flags) {
  const responsePath = requireFlag(flags, "response");
  const actionRequestId = flags["action-request-id"] ?? null;
  const response = JSON.parse(readFileSync(responsePath, "utf8"));
  const events = Array.isArray(response.events) ? response.events : [];
  const actionEvents = events
    .filter((event) => event.kind === "action.updated" && event.payload)
    .map((event) => event.payload)
    .filter((event) => !actionRequestId || event.request_id === actionRequestId);
  const transferEvents = events
    .filter((event) => event.kind === "transfer.updated" && event.payload)
    .map((event) => event.payload);
  const bundleEvents = events
    .filter((event) => event.kind === "bundle.received" && event.payload)
    .map((event) => event.payload);
  const latestAction = actionEvents.at(-1) ?? null;
  const latestActionState = latestAction ? actionEventState(latestAction) : null;
  const nextPoll = nextEventPollDecision(response, latestActionState);
  return {
    cursor: nextCursorFromResponse(flags),
    stream_window: {
      visible_first_event_id: response.events_visible_first_id ?? null,
      visible_last_event_id: response.events_visible_last_id ?? null,
      visible_event_count: Number(response.events_visible_count ?? 0)
    },
    event_count: events.length,
    has_more: Boolean(response.events_has_more),
    should_poll_again: nextPoll.immediate,
    next_poll: nextPoll,
    action_request_id: actionRequestId,
    action_state: latestActionState,
    action_events: actionEvents.map(actionEventState),
    should_query_result: Boolean(latestActionState?.final),
    must_query_results: Boolean(latestActionState?.final),
    transfer_event_count: transferEvents.length,
    bundle_event_count: bundleEvents.length,
    received_bundle_ids: bundleEvents
      .map((event) => event.bundle_id)
      .filter((bundleId) => typeof bundleId === "string")
  };
}

function nextEventPollDecision(response, latestActionState) {
  if (response.events_cursor_state === "missing") {
    return {
      mode: "reset_cursor",
      immediate: true,
      after_event_id: null,
      reason: "cursor_missing"
    };
  }
  if (Boolean(response.events_has_more)) {
    return {
      mode: "drain_page",
      immediate: true,
      after_event_id: response.events_next_after_id ?? null,
      reason: "has_more_events"
    };
  }
  if (latestActionState?.final) {
    return {
      mode: "query_results",
      immediate: false,
      after_event_id: response.events_next_after_id ?? null,
      reason: "terminal_action_event"
    };
  }
  return {
    mode: "wait",
    immediate: false,
    after_event_id: response.events_next_after_id ?? null,
    reason: latestActionState ? "action_not_terminal" : "no_matching_action_event"
  };
}

function actionEventState(event) {
  const lifecycle = event.status ?? "unknown";
  return {
    request_id: event.request_id,
    action_kind: event.action_kind,
    lifecycle_status: lifecycle,
    reason: event.reason ?? null,
    bundle_id: event.bundle_id ?? null,
    bundle_type: event.bundle_type ?? null,
    target_device_id: event.target_device_id ?? null,
    final: ["succeeded", "failed", "conflict", "cancelled"].includes(lifecycle),
    next_action: nextActionForActionEvent(event, lifecycle)
  };
}

function nextActionForActionEvent(event, lifecycle) {
  if (lifecycle === "queued" || lifecycle === "running") {
    return "wait_for_action_update";
  }
  if (lifecycle === "conflict" || event.reason === "bundle_import_conflict") {
    return "query_result_and_choose_import_conflict_strategy";
  }
  if (lifecycle === "failed") {
    return "query_result_and_show_failure_reason";
  }
  if (lifecycle === "cancelled") {
    return "query_result_and_decide_retry";
  }
  return "query_action_result";
}

export function actionStateFromResultsResponse(flags) {
  const responsePath = requireFlag(flags, "response");
  const actionRequestId = requireFlag(flags, "action-request-id");
  const response = JSON.parse(readFileSync(responsePath, "utf8"));
  const result = Array.isArray(response.action_results)
    ? response.action_results.find((item) => item.request_id === actionRequestId)
    : null;
  if (!result) {
    return {
      action_request_id: actionRequestId,
      state: "missing",
      final: false,
      next_action: "check_request_id_permission_or_retry_later"
    };
  }
  const lifecycle = result.lifecycle_status ?? result.status;
  const common = actionResultSummary(actionRequestId, result, lifecycle);
  if (lifecycle === "queued") {
    return {
      ...common,
      state: "pending",
      final: false,
      next_action: "wait_for_action_update"
    };
  }
  if (lifecycle === "running") {
    return {
      ...common,
      state: "running",
      final: false,
      next_action: "wait_for_action_update"
    };
  }
  return {
    ...common,
    state: "result",
    final: true,
    next_action: nextActionForActionResult(result, lifecycle)
  };
}

export function retryStateFromMutationResponse(flags) {
  const responsePath = requireFlag(flags, "response");
  const actionRequestId = requireFlag(flags, "action-request-id");
  const response = JSON.parse(readFileSync(responsePath, "utf8"));
  const result = Array.isArray(response.action_results)
    ? response.action_results.find((item) => item.request_id === actionRequestId)
    : null;
  if (response.status === "conflict") {
    return {
      action_request_id: actionRequestId,
      state: "payload_conflict",
      final: true,
      message: response.message,
      existing_action: result ? actionResultSummary(actionRequestId, result, result.lifecycle_status ?? result.status) : null,
      next_action: "reuse_original_request_id_payload_or_create_new_user_action"
    };
  }
  if (response.status === "pending_runtime") {
    return {
      action_request_id: actionRequestId,
      state: "pending_retry",
      final: false,
      message: response.message,
      existing_action: result ? actionResultSummary(actionRequestId, result, result.lifecycle_status ?? result.status) : null,
      next_action: "observe_events_or_query_actions_results"
    };
  }
  if (response.status === "ok" && result) {
    return {
      action_request_id: actionRequestId,
      state: "terminal_result",
      final: true,
      message: response.message,
      existing_action: actionResultSummary(actionRequestId, result, result.lifecycle_status ?? result.status),
      next_action: nextActionForActionResult(result, result.lifecycle_status ?? result.status)
    };
  }
  return {
    action_request_id: actionRequestId,
    state: "unknown",
    final: false,
    message: response.message ?? null,
    existing_action: null,
    next_action: "query_actions_results"
  };
}

function actionResultSummary(actionRequestId, result, lifecycle) {
  return {
    action_request_id: actionRequestId,
    action_kind: result.action_kind,
    lifecycle_status: lifecycle,
    status: result.status,
    reason: result.reason ?? null,
    message: result.message,
    bundle_id: result.bundle_id ?? null,
    bundle_type: result.bundle_type ?? null,
    target_device_id: result.target_device_id ?? null,
    require_trusted_device: result.require_trusted_device ?? null,
    conflict_strategy: result.conflict_strategy ?? null,
    skipped_file_count: Number(result.skipped_file_count ?? 0),
    has_import_receipt: Boolean(result.has_import_receipt),
    rollback_file_count: Number(result.rollback_file_count ?? 0),
    can_request_rollback: Boolean(result.can_request_rollback),
    rollback_blocking_reason: result.rollback_blocking_reason ?? null,
    rolled_back_file_count: Number(result.rolled_back_file_count ?? 0)
  };
}

function nextActionForActionResult(result, lifecycle) {
  if (lifecycle === "conflict" || result.reason === "bundle_import_conflict") {
    return "choose_import_conflict_strategy";
  }
  if (lifecycle === "failed") {
    if (result.reason === "trusted_target_missing") {
      return "pair_or_select_trusted_device";
    }
    if (result.reason === "bundle_rollback_blocked") {
      return "show_rollback_blocking_reason";
    }
    return "show_failure_reason";
  }
  if (lifecycle === "cancelled") {
    return "retry_or_cancel_flow";
  }
  if (result.action_kind === "bundle.import") {
    return result.can_request_rollback ? "query_receipt_or_request_rollback" : "query_receipt_state";
  }
  if (result.action_kind === "bundle.rollback") {
    return Number(result.rolled_back_file_count ?? 0) > 0 ? "query_after_rollback" : "query_rollback_status";
  }
  if (result.action_kind === "bundle.send") {
    return "observe_receiver_or_transfer_status";
  }
  return "done";
}

export function receiptStateFromDetailResponse(flags) {
  const responsePath = requireFlag(flags, "response");
  const bundleId = requireFlag(flags, "bundle-id");
  const response = JSON.parse(readFileSync(responsePath, "utf8"));
  const bundle = Array.isArray(response.staged_bundles)
    ? response.staged_bundles.find((item) => item.bundle_id === bundleId)
    : null;
  if (!bundle) {
    return {
      bundle_id: bundleId,
      state: "missing",
      can_import: false,
      import_blocking_reason: "not_found",
      can_request_rollback: false,
      rollback_blocking_reason: null,
      next_action: "check_bundle_id_permission_or_refresh_detail"
    };
  }
  const receipt = {
    bundle_id: bundle.bundle_id,
    bundle_type: bundle.bundle_type,
    display_name: bundle.display_name,
    staging_status: bundle.staging_status,
    import_allowed: bundle.import_allowed !== false,
    can_import: Boolean(bundle.can_import_now),
    import_blocking_reason: bundle.import_blocking_reason ?? null,
    import_conflict: Boolean(bundle.import_conflict),
    import_conflict_count: Number(bundle.import_conflict_count ?? 0),
    import_conflict_strategies: Array.isArray(bundle.import_conflict_strategies)
      ? bundle.import_conflict_strategies
      : [],
    has_import_receipt: Boolean(bundle.has_import_receipt),
    imported_with_strategy: bundle.imported_with_strategy ?? null,
    import_skipped_file_count: Number(bundle.import_skipped_file_count ?? 0),
    rollback_file_count: Number(bundle.rollback_file_count ?? 0),
    can_request_rollback: Boolean(bundle.can_request_rollback),
    can_rollback_now: Boolean(bundle.can_rollback_now),
    rollback_blocking_reason: bundle.rollback_blocking_reason ?? null,
    rolled_back_file_count: Number(bundle.rolled_back_file_count ?? 0)
  };
  if (receipt.rolled_back_file_count > 0 || receipt.staging_status === "rolled_back") {
    return {
      ...receipt,
      state: "rolled_back",
      can_import: false,
      can_request_rollback: false,
      next_action: "done"
    };
  }
  if (receipt.has_import_receipt) {
    const state = receipt.can_request_rollback ? "imported_can_rollback" : "imported_no_rollback";
    return {
      ...receipt,
      can_import: false,
      state,
      next_action: receipt.can_request_rollback ? "request_rollback_or_finish" : "finish_import_flow"
    };
  }
  if (bundle.import_allowed === false) {
    return {
      ...receipt,
      state: "save_only",
      can_import: false,
      next_action: "save_only_or_ask_user"
    };
  }
  if (receipt.import_conflict || receipt.import_blocking_reason === "destination_exists" || receipt.import_blocking_reason === "destination_file_exists") {
    return {
      ...receipt,
      state: "import_conflict",
      can_import: false,
      next_action: "choose_import_conflict_strategy"
    };
  }
  if (receipt.can_import) {
    return {
      ...receipt,
      state: "ready_to_import",
      next_action: "request_import"
    };
  }
  return {
    ...receipt,
    state: "not_imported",
    next_action: "wait_for_import_request_or_refresh_detail"
  };
}
