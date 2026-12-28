import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sampleCli } from "./fixtures.mjs";

test("generic adapter sample derives the next event cursor", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-cursor-"));
  const responsePath = join(tempRoot, "events-response.json");
  writeFileSync(responsePath, JSON.stringify({
    events_next_after_id: "bridge-event-42",
    events_cursor_state: "ok",
    events_visible_first_id: "bridge-event-1",
    events_visible_last_id: "bridge-event-42",
    events_visible_count: 42
  }));

  const stdout = execFileSync(
    process.execPath,
    [sampleCli, "cursor", "--response", responsePath],
    { encoding: "utf8" }
  );

  const cursor = JSON.parse(stdout);
  assert.equal(cursor.after_event_id, "bridge-event-42");
  assert.equal(cursor.cursor_state, "ok");
  assert.equal(cursor.reset_required, false);
  assert.equal(cursor.visible_first_event_id, "bridge-event-1");
  assert.equal(cursor.visible_last_event_id, "bridge-event-42");
  assert.equal(cursor.visible_event_count, 42);

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample summarizes event poll responses for a watch loop", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-event-state-"));
  const responsePath = join(tempRoot, "events-response.json");
  writeFileSync(responsePath, JSON.stringify({
    events_next_after_id: "bridge-event-45",
    events_cursor_state: "ok",
    events_has_more: true,
    events_visible_first_id: "bridge-event-40",
    events_visible_last_id: "bridge-event-45",
    events_visible_count: 6,
    events: [
      {
        kind: "action.updated",
        payload: {
          request_id: "adapter-import-001",
          action_kind: "bundle.import",
          status: "running",
          reason: null,
          bundle_id: "bundle_workspace_demo",
          bundle_type: "workspace"
        }
      },
      {
        kind: "action.updated",
        payload: {
          request_id: "adapter-import-001",
          action_kind: "bundle.import",
          status: "conflict",
          reason: "bundle_import_conflict",
          bundle_id: "bundle_workspace_demo",
          bundle_type: "workspace"
        }
      },
      {
        kind: "bundle.received",
        payload: {
          bundle_id: "bundle_workspace_demo"
        }
      },
      {
        kind: "transfer.updated",
        payload: {
          transfer_id: "transfer-1",
          phase: "completed"
        }
      }
    ]
  }));

  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "event-state",
      "--response",
      responsePath,
      "--action-request-id",
      "adapter-import-001"
    ],
    { encoding: "utf8" }
  );
  const state = JSON.parse(stdout);

  assert.equal(state.cursor.after_event_id, "bridge-event-45");
  assert.equal(state.stream_window.visible_first_event_id, "bridge-event-40");
  assert.equal(state.stream_window.visible_last_event_id, "bridge-event-45");
  assert.equal(state.stream_window.visible_event_count, 6);
  assert.equal(state.has_more, true);
  assert.equal(state.should_poll_again, true);
  assert.equal(state.should_query_result, true);
  assert.equal(state.must_query_results, true);
  assert.deepEqual(state.next_poll, {
    mode: "drain_page",
    immediate: true,
    after_event_id: "bridge-event-45",
    reason: "has_more_events"
  });
  assert.equal(state.action_events.length, 2);
  assert.equal(state.action_state.lifecycle_status, "conflict");
  assert.equal(state.action_state.final, true);
  assert.equal(state.action_state.next_action, "query_result_and_choose_import_conflict_strategy");
  assert.deepEqual(state.received_bundle_ids, ["bundle_workspace_demo"]);
  assert.equal(state.transfer_event_count, 1);

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample event state asks for result lookup after terminal action", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-event-terminal-"));
  const responsePath = join(tempRoot, "events-response.json");
  writeFileSync(responsePath, JSON.stringify({
    events_next_after_id: "bridge-event-46",
    events_cursor_state: "ok",
    events_has_more: false,
    events: [
      {
        kind: "action.updated",
        payload: {
          request_id: "adapter-send-001",
          action_kind: "bundle.send",
          status: "succeeded",
          reason: null,
          target_device_id: "device-a"
        }
      }
    ]
  }));

  const state = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "event-state",
      "--response",
      responsePath,
      "--action-request-id",
      "adapter-send-001"
    ],
    { encoding: "utf8" }
  ));

  assert.equal(state.should_poll_again, false);
  assert.equal(state.must_query_results, true);
  assert.deepEqual(state.next_poll, {
    mode: "query_results",
    immediate: false,
    after_event_id: "bridge-event-46",
    reason: "terminal_action_event"
  });

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample event state resets missing cursors", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-event-missing-"));
  const responsePath = join(tempRoot, "events-response.json");
  writeFileSync(responsePath, JSON.stringify({
    events_next_after_id: null,
    events_cursor_state: "missing",
    events_has_more: false,
    events: []
  }));

  const state = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "event-state", "--response", responsePath],
    { encoding: "utf8" }
  ));

  assert.equal(state.should_poll_again, true);
  assert.equal(state.must_query_results, false);
  assert.deepEqual(state.next_poll, {
    mode: "reset_cursor",
    immediate: true,
    after_event_id: null,
    reason: "cursor_missing"
  });

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample resets missing event cursors", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-cursor-missing-"));
  const responsePath = join(tempRoot, "events-response.json");
  writeFileSync(responsePath, JSON.stringify({
    events_next_after_id: null,
    events_cursor_state: "missing",
    events_visible_first_id: "bridge-event-100",
    events_visible_last_id: "bridge-event-120",
    events_visible_count: 21
  }));

  const stdout = execFileSync(
    process.execPath,
    [sampleCli, "cursor", "--response", responsePath],
    { encoding: "utf8" }
  );

  const cursor = JSON.parse(stdout);
  assert.equal(cursor.after_event_id, null);
  assert.equal(cursor.cursor_state, "missing");
  assert.equal(cursor.reset_required, true);
  assert.equal(cursor.visible_first_event_id, "bridge-event-100");
  assert.equal(cursor.visible_last_event_id, "bridge-event-120");
  assert.equal(cursor.visible_event_count, 21);

  rmSync(tempRoot, { recursive: true, force: true });
});
