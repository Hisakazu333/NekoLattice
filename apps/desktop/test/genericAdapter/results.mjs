import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sampleCli } from "./fixtures.mjs";

test("generic adapter sample classifies mutation retry responses", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-retry-state-"));
  const pendingPath = join(tempRoot, "pending.json");
  const conflictPath = join(tempRoot, "conflict.json");
  const terminalPath = join(tempRoot, "terminal.json");
  writeFileSync(pendingPath, JSON.stringify({
    status: "pending_runtime",
    message: "local bridge action is already queued for the desktop runtime",
    action_results: [{
      request_id: "adapter-import-001",
      action_kind: "bundle.import",
      lifecycle_status: "queued",
      status: "queued",
      message: "local bridge action is queued for the desktop runtime",
      bundle_id: "bundle_received_1",
      bundle_type: "workspace",
      conflict_strategy: "rename"
    }]
  }));
  writeFileSync(conflictPath, JSON.stringify({
    status: "conflict",
    message: "local bridge request_id already belongs to a different payload",
    action_results: [{
      request_id: "adapter-import-001",
      action_kind: "bundle.import",
      lifecycle_status: "queued",
      status: "queued",
      message: "local bridge action is queued for the desktop runtime",
      bundle_id: "bundle_received_1",
      bundle_type: "workspace",
      conflict_strategy: "rename"
    }]
  }));
  writeFileSync(terminalPath, JSON.stringify({
    status: "ok",
    message: "local bridge action result snapshot",
    action_results: [{
      request_id: "adapter-import-001",
      action_kind: "bundle.import",
      lifecycle_status: "succeeded",
      status: "completed",
      message: "local bridge bundle was imported by the desktop runtime",
      bundle_id: "bundle_received_1",
      bundle_type: "workspace",
      conflict_strategy: "rename",
      has_import_receipt: true,
      can_request_rollback: true,
      rollback_file_count: 2
    }]
  }));

  const pending = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "retry-state", "--response", pendingPath, "--action-request-id", "adapter-import-001"],
    { encoding: "utf8" }
  ));
  const conflict = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "retry-state", "--response", conflictPath, "--action-request-id", "adapter-import-001"],
    { encoding: "utf8" }
  ));
  const terminal = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "retry-state", "--response", terminalPath, "--action-request-id", "adapter-import-001"],
    { encoding: "utf8" }
  ));

  assert.equal(pending.state, "pending_retry");
  assert.equal(pending.final, false);
  assert.equal(pending.next_action, "observe_events_or_query_actions_results");
  assert.equal(pending.existing_action.bundle_id, "bundle_received_1");
  assert.equal(conflict.state, "payload_conflict");
  assert.equal(conflict.final, true);
  assert.equal(conflict.next_action, "reuse_original_request_id_payload_or_create_new_user_action");
  assert.equal(terminal.state, "terminal_result");
  assert.equal(terminal.final, true);
  assert.equal(terminal.next_action, "query_receipt_or_request_rollback");

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample derives action state from precise result lookups", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-action-state-"));
  const responsePath = join(tempRoot, "results-response.json");
  writeFileSync(responsePath, JSON.stringify({
    action_results: [
      {
        request_id: "adapter-send-001",
        action_kind: "bundle.send",
        status: "queued",
        lifecycle_status: "queued",
        message: "local bridge action is queued for the desktop runtime",
        bundle_type: "skill",
        target_device_id: "device-a",
        require_trusted_device: true
      },
      {
        request_id: "adapter-import-001",
        action_kind: "bundle.import",
        status: "running",
        lifecycle_status: "running",
        message: "local bridge bundle import is running",
        bundle_id: "bundle_received_import",
        bundle_type: "workspace",
        conflict_strategy: "rename"
      },
      {
        request_id: "adapter-import-conflict-001",
        action_kind: "bundle.import",
        status: "failed",
        lifecycle_status: "conflict",
        reason: "bundle_import_conflict",
        message: "conflict detected"
      },
      {
        request_id: "adapter-rollback-001",
        action_kind: "bundle.rollback",
        status: "completed",
        lifecycle_status: "succeeded",
        reason: null,
        message: "rollback completed",
        bundle_id: "bundle_received_1",
        rolled_back_file_count: 0,
        can_request_rollback: false
      },
      {
        request_id: "adapter-import-completed-001",
        action_kind: "bundle.import",
        status: "completed",
        lifecycle_status: "succeeded",
        reason: null,
        message: "import completed",
        bundle_id: "bundle_imported_1",
        bundle_type: "workspace",
        has_import_receipt: true,
        rollback_file_count: 2,
        can_request_rollback: true
      },
      {
        request_id: "adapter-rollback-failed-001",
        action_kind: "bundle.rollback",
        status: "failed",
        lifecycle_status: "failed",
        reason: "bundle_rollback_blocked",
        message: "rollback blocked",
        rollback_blocking_reason: "destination_missing"
      }
    ]
  }));

  const pending = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "action-state", "--response", responsePath, "--action-request-id", "adapter-send-001"],
    { encoding: "utf8" }
  ));
  const running = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "action-state", "--response", responsePath, "--action-request-id", "adapter-import-001"],
    { encoding: "utf8" }
  ));
  const result = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "action-state", "--response", responsePath, "--action-request-id", "adapter-rollback-001"],
    { encoding: "utf8" }
  ));
  const conflict = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "action-state", "--response", responsePath, "--action-request-id", "adapter-import-conflict-001"],
    { encoding: "utf8" }
  ));
  const importCompleted = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "action-state", "--response", responsePath, "--action-request-id", "adapter-import-completed-001"],
    { encoding: "utf8" }
  ));
  const rollbackFailed = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "action-state", "--response", responsePath, "--action-request-id", "adapter-rollback-failed-001"],
    { encoding: "utf8" }
  ));
  const missing = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "action-state", "--response", responsePath, "--action-request-id", "adapter-missing-001"],
    { encoding: "utf8" }
  ));

  assert.equal(pending.state, "pending");
  assert.equal(pending.final, false);
  assert.equal(pending.bundle_type, "skill");
  assert.equal(pending.target_device_id, "device-a");
  assert.equal(pending.require_trusted_device, true);
  assert.equal(running.state, "running");
  assert.equal(running.final, false);
  assert.equal(running.bundle_id, "bundle_received_import");
  assert.equal(running.bundle_type, "workspace");
  assert.equal(running.conflict_strategy, "rename");
  assert.equal(result.state, "result");
  assert.equal(result.final, true);
  assert.equal(result.lifecycle_status, "succeeded");
  assert.equal(result.bundle_id, "bundle_received_1");
  assert.equal(result.next_action, "query_rollback_status");
  assert.equal(importCompleted.status, "completed");
  assert.equal(importCompleted.lifecycle_status, "succeeded");
  assert.equal(importCompleted.state, "result");
  assert.equal(importCompleted.next_action, "query_receipt_or_request_rollback");
  assert.equal(importCompleted.can_request_rollback, true);
  assert.equal(conflict.state, "result");
  assert.equal(conflict.next_action, "choose_import_conflict_strategy");
  assert.equal(rollbackFailed.next_action, "show_rollback_blocking_reason");
  assert.equal(missing.state, "missing");
  assert.equal(missing.final, false);

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample exposes the bridge receipt and result state contract", () => {
  const contract = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "contract"],
    { encoding: "utf8" }
  ));

  assert.equal(contract.schema, "generic.adapter.contract.v1");
  assert.deepEqual(contract.bridge_actions, ["bundle.send", "bundle.import", "bundle.rollback"]);
  assert.deepEqual(contract.import_plan_states, ["would_import", "would_conflict", "would_skip", "cannot_import"]);
  assert.deepEqual(contract.action_lifecycle_statuses, ["queued", "running", "succeeded", "failed", "conflict", "cancelled"]);
  assert.deepEqual(contract.action_state_states, ["missing", "pending", "running", "result"]);
  assert.deepEqual(contract.receipt_state_states, [
    "missing",
    "ready_to_import",
    "import_conflict",
    "imported_can_rollback",
    "imported_no_rollback",
    "rolled_back",
    "save_only",
    "not_imported"
  ]);
  assert.deepEqual(contract.rollback_blocking_reasons, [
    "destination_missing", "imported_file_missing", "already_rolled_back",
    "imported_file_modified", "imported_file_unverified", "receipt_unverified",
    "no_imported_files", "import_changed"
  ]);
  assert.match(contract.action_result_rule, /Use lifecycle_status/);
  assert.deepEqual(contract.sensitive_bundle_types, ["skill", "session", "workspace", "agent_profile"]);
});

test("generic adapter sample derives receipt state from bundle detail responses", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-receipt-state-"));
  const responsePath = join(tempRoot, "detail-response.json");
  writeFileSync(responsePath, JSON.stringify({
    staged_bundles: [
      {
        bundle_id: "bundle_imported_1",
        bundle_type: "workspace",
        display_name: "Imported workspace",
        staging_status: "imported",
        import_allowed: true,
        can_import_now: false,
        has_import_receipt: true,
        imported_with_strategy: "rename",
        import_skipped_file_count: 1,
        rollback_file_count: 3,
        can_request_rollback: true,
        can_rollback_now: true,
        rollback_blocking_reason: null,
        rolled_back_file_count: 0
      },
      {
        bundle_id: "bundle_rolled_back_1",
        bundle_type: "workspace",
        display_name: "Rolled back workspace",
        staging_status: "rolled_back",
        import_allowed: true,
        can_import_now: false,
        has_import_receipt: true,
        imported_with_strategy: "rename",
        import_skipped_file_count: 0,
        rollback_file_count: 3,
        can_request_rollback: false,
        can_rollback_now: false,
        rollback_blocking_reason: "already_rolled_back",
        rolled_back_file_count: 3
      },
      {
        bundle_id: "bundle_ready_1",
        bundle_type: "skill",
        display_name: "Ready skill",
        staging_status: "saved",
        import_allowed: true,
        can_import_now: true,
        import_blocking_reason: null,
        import_conflict: false,
        import_conflict_count: 0,
        import_conflict_strategies: ["reject", "rename", "skip_conflicts"],
        has_import_receipt: false,
        rollback_file_count: 0,
        can_request_rollback: false,
        can_rollback_now: false,
        rollback_blocking_reason: null,
        rolled_back_file_count: 0,
        import_destination: "/private/local/should-not-leak"
      },
      {
        bundle_id: "bundle_conflict_1",
        bundle_type: "session",
        display_name: "Conflicting session",
        staging_status: "saved",
        import_allowed: true,
        can_import_now: false,
        import_blocking_reason: "destination_exists",
        import_conflict: true,
        import_conflict_count: 2,
        import_conflict_strategies: ["reject", "rename", "skip_conflicts"],
        has_import_receipt: false,
        rollback_file_count: 0,
        can_request_rollback: false,
        can_rollback_now: false,
        rollback_blocking_reason: null,
        rolled_back_file_count: 0
      }
    ]
  }));

  const imported = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "receipt-state", "--response", responsePath, "--bundle-id", "bundle_imported_1"],
    { encoding: "utf8" }
  ));
  const rolledBack = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "receipt-state", "--response", responsePath, "--bundle-id", "bundle_rolled_back_1"],
    { encoding: "utf8" }
  ));
  const missing = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "receipt-state", "--response", responsePath, "--bundle-id", "bundle_missing_1"],
    { encoding: "utf8" }
  ));
  const ready = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "receipt-state", "--response", responsePath, "--bundle-id", "bundle_ready_1"],
    { encoding: "utf8" }
  ));
  const conflict = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "receipt-state", "--response", responsePath, "--bundle-id", "bundle_conflict_1"],
    { encoding: "utf8" }
  ));

  assert.equal(imported.state, "imported_can_rollback");
  assert.equal(imported.can_import, false);
  assert.equal(imported.next_action, "request_rollback_or_finish");
  assert.equal(imported.imported_with_strategy, "rename");
  assert.equal(imported.import_skipped_file_count, 1);
  assert.equal(imported.rollback_file_count, 3);
  assert.equal(rolledBack.state, "rolled_back");
  assert.equal(rolledBack.next_action, "done");
  assert.equal(rolledBack.rollback_blocking_reason, "already_rolled_back");
  assert.equal(rolledBack.rolled_back_file_count, 3);
  assert.equal(missing.state, "missing");
  assert.equal(missing.can_request_rollback, false);
  assert.equal(missing.next_action, "check_bundle_id_permission_or_refresh_detail");
  assert.equal(ready.state, "ready_to_import");
  assert.equal(ready.can_import, true);
  assert.equal(ready.next_action, "request_import");
  assert.equal(JSON.stringify(ready).includes("/private/local/should-not-leak"), false);
  assert.equal(conflict.state, "import_conflict");
  assert.equal(conflict.import_conflict_count, 2);
  assert.deepEqual(conflict.import_conflict_strategies, ["reject", "rename", "skip_conflicts"]);
  assert.equal(conflict.next_action, "choose_import_conflict_strategy");

  rmSync(tempRoot, { recursive: true, force: true });
});
