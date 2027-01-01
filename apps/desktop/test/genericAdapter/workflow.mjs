import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sampleCli } from "./fixtures.mjs";

test("generic adapter sample prints a generic roundtrip workflow", () => {
  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "workflow",
      "--mode",
      "roundtrip",
      "--bundle-root",
      "/tmp/bundle_adapter_sample",
      "--target-device-id",
      "neko-device-target",
      "--staged-bundle-id",
      "bundle_received_1",
      "--type",
      "workspace",
      "--conflict-strategy",
      "skip_conflicts"
    ],
    { encoding: "utf8" }
  );

  const workflow = JSON.parse(stdout);

  assert.equal(workflow.client.client_id, "generic.adapter.sample");
  assert.deepEqual(workflow.steps.map((step) => step.step), [
    "authorize",
    "send",
    "observe",
    "inspect",
    "import",
    "inspect_after_import",
    "results"
  ]);
  assert.deepEqual(workflow.steps[0].request.payload.requested_scopes, [
    "bundle.read",
    "bundle.send",
    "bundle.import.request",
    "transfer.status.read"
  ]);
  assert.equal(workflow.steps[1].request.kind, "bundle.send");
  assert.equal(workflow.steps[3].request.kind, "bundle.detail");
  assert.equal(workflow.steps[4].request.kind, "bundle.import");
  assert.equal(workflow.steps[4].request.payload.conflict_strategy, "skip_conflicts");
  assert.equal(workflow.steps[5].request.kind, "bundle.detail");
  assert.equal(workflow.steps[6].request.kind, "actions.results");
  assert.equal(workflow.steps[6].request.payload.action_request_id, "adapter-import-001");
});

test("generic adapter sample prints a full export send import rollback loop", () => {
  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "workflow",
      "--mode",
      "full-loop",
      "--source",
      "/tmp/adapter-source",
      "--output",
      "target/adapter-out",
      "--bundle-id",
      "bundle_full_loop",
      "--name",
      "Full loop workspace",
      "--target-device-id",
      "neko-device-target",
      "--staged-bundle-id",
      "bundle_full_loop",
      "--type",
      "workspace",
      "--conflict-strategy",
      "rename",
      "--strip-field",
      "auth.token"
    ],
    { encoding: "utf8" }
  );

  const workflow = JSON.parse(stdout);

  assert.equal(workflow.mode, "full-loop");
  assert.deepEqual(workflow.steps.map((step) => step.step), [
    "export",
    "authorize",
    "send",
    "observe_send",
    "send_action_state",
    "inspect_received_bundle",
    "import",
    "observe_import",
    "import_action_state",
    "query_import_receipt",
    "receipt_state",
    "rollback",
    "observe_rollback",
    "rollback_action_state",
    "query_after_rollback",
    "rollback_receipt_state"
  ]);
  assert.equal(workflow.steps[0].command.at(-2), "--strip-field");
  assert.equal(workflow.steps[0].command.at(-1), "auth.token");
  assert.equal(workflow.steps[2].request.kind, "bundle.send");
  assert.equal(workflow.steps[0].produces.bundle_root, join("target", "adapter-out", "bundle_full_loop"));
  assert.equal(workflow.steps[2].request.payload.bundle_root, "target/adapter-out/bundle_full_loop");
  assert.equal(workflow.steps[2].request.payload.request_id, "adapter-send-001");
  assert.equal(workflow.steps[2].request.payload.require_trusted_device, true);
  assert.equal(workflow.steps[4].request.payload.action_request_id, "adapter-send-001");
  assert.equal(workflow.steps[6].request.payload.request_id, "adapter-import-001");
  assert.equal(workflow.steps[6].request.payload.conflict_strategy, "rename");
  assert.equal(workflow.steps[8].request.payload.action_request_id, "adapter-import-001");
  assert.equal(workflow.steps[9].request.kind, "bundle.detail");
  assert.equal(workflow.steps[10].command.at(2), "receipt-state");
  assert.equal(workflow.steps[11].request.kind, "bundle.rollback");
  assert.equal(workflow.steps[11].request.payload.request_id, "adapter-rollback-001");
  assert.equal(workflow.steps[13].request.payload.action_request_id, "adapter-rollback-001");
  assert.equal(workflow.steps[14].request.kind, "bundle.detail");
  assert.equal(workflow.steps[15].command.at(2), "receipt-state");
  assert.match(workflow.notes.join("\n"), /NekoLattice rollback only removes files imported into NekoLattice/);
  assert.match(workflow.notes.join("\n"), /Sensitive bundle types require trusted authenticated targets/);
  assert.match(workflow.notes.join("\n"), /retry the same action kind with the same request_id/);
});

test("generic adapter sample keeps action request ids stable for retry and result lookup", () => {
  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "workflow",
      "--mode",
      "full-loop",
      "--source",
      "/tmp/source",
      "--output",
      "/tmp/out",
      "--bundle-id",
      "bundle_workspace_demo",
      "--name",
      "Workspace demo",
      "--target-device-id",
      "device-a",
      "--staged-bundle-id",
      "bundle_workspace_demo",
      "--type",
      "workspace",
      "--send-request-id",
      "stable-send-request",
      "--import-request-id",
      "stable-import-request",
      "--rollback-request-id",
      "stable-rollback-request"
    ],
    { encoding: "utf8" }
  );

  const workflow = JSON.parse(stdout);
  const byStep = Object.fromEntries(workflow.steps.map((step) => [step.step, step]));

  assert.equal(byStep.send.request.payload.request_id, "stable-send-request");
  assert.equal(byStep.send_action_state.request.payload.action_request_id, "stable-send-request");
  assert.equal(byStep.import.request.payload.request_id, "stable-import-request");
  assert.equal(byStep.import_action_state.request.payload.action_request_id, "stable-import-request");
  assert.equal(byStep.rollback.request.payload.request_id, "stable-rollback-request");
  assert.equal(byStep.rollback_action_state.request.payload.action_request_id, "stable-rollback-request");
});

test("generic adapter sample workflow can derive bundle type from an app manifest resource", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-resource-workflow-"));
  const manifestPath = join(tempRoot, "app-manifest.json");
  const manifest = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "app-manifest",
      "--type",
      "workspace",
      "--resource-id",
      "workspace.hand-off"
    ],
    { encoding: "utf8" }
  ));
  writeFileSync(manifestPath, JSON.stringify(manifest));

  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "workflow",
      "--mode",
      "full-loop",
      "--app-manifest",
      manifestPath,
      "--resource-id",
      "workspace.hand-off",
      "--source",
      "/tmp/source",
      "--output",
      "/tmp/out",
      "--bundle-id",
      "bundle_workspace_demo",
      "--name",
      "Workspace demo",
      "--target-device-id",
      "device-a",
      "--staged-bundle-id",
      "bundle_workspace_demo"
    ],
    { encoding: "utf8" }
  );

  const workflow = JSON.parse(stdout);
  const exportTypeIndex = workflow.steps[0].command.indexOf("--type");
  assert.equal(workflow.resource_plan.resource_id, "workspace.hand-off");
  assert.equal(workflow.resource_plan.bundle_type, "workspace");
  assert.equal(workflow.resource_plan.runtime_action, "export_bundle");
  assert.notEqual(exportTypeIndex, -1);
  assert.equal(workflow.steps[0].command[exportTypeIndex + 1], "workspace");
  assert.equal(workflow.steps[2].request.payload.bundle_type, "workspace");
  assert.equal(workflow.steps[6].request.payload.expected_bundle_type, "workspace");
  assert.match(workflow.notes.join("\n"), /resource_plan is present/);

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample full loop can include app-owned import and rollback commands", () => {
  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "workflow",
      "--mode",
      "full-loop",
      "--source",
      "/tmp/source",
      "--output",
      "/tmp/out",
      "--bundle-id",
      "bundle_workspace_demo",
      "--name",
      "Workspace demo",
      "--target-device-id",
      "device-a",
      "--staged-bundle-id",
      "bundle_workspace_demo",
      "--type",
      "workspace",
      "--conflict-strategy",
      "rename",
      "--target-root",
      "/tmp/adapter-target",
      "--adapter-receipt",
      "/tmp/adapter-target/workspace/bundle_workspace_demo/.generic-adapter-latest-import-receipt.json"
    ],
    { encoding: "utf8" }
  );

  const workflow = JSON.parse(stdout);
  const byStep = Object.fromEntries(workflow.steps.map((step) => [step.step, step]));
  assert.deepEqual(byStep.adapter_import_dry_run.command.slice(0, 4), [
    "node",
    "docs/examples/generic-adapter/generic-adapter.mjs",
    "import-target",
    "--bundle-root"
  ]);
  assert.equal(byStep.adapter_import_dry_run.command.at(-2), "--dry-run");
  assert.equal(byStep.adapter_import_dry_run.command.at(-1), "true");
  assert.equal(byStep.adapter_import_confirm.requires, "user_or_app_confirmation_after_adapter_import_dry_run");
  assert.deepEqual(byStep.adapter_import_confirm.accepts_plan_states, ["would_import", "would_skip"]);
  assert.deepEqual(byStep.adapter_import_target.command.slice(0, 4), [
    "node",
    "docs/examples/generic-adapter/generic-adapter.mjs",
    "import-target",
    "--bundle-root"
  ]);
  assert.equal(byStep.adapter_import_target.command.at(-1), "rename");
  assert.deepEqual(byStep.adapter_rollback_target.command.slice(0, 4), [
    "node",
    "docs/examples/generic-adapter/generic-adapter.mjs",
    "rollback-target",
    "--receipt"
  ]);
  assert.match(workflow.notes.join("\n"), /application-owned steps/);
});

test("generic adapter sample does not add app-owned target steps without explicit app paths", () => {
  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "workflow",
      "--mode",
      "full-loop",
      "--source",
      "/tmp/source",
      "--output",
      "/tmp/out",
      "--bundle-id",
      "bundle_workspace_demo",
      "--name",
      "Workspace demo",
      "--target-device-id",
      "device-a",
      "--staged-bundle-id",
      "bundle_workspace_demo",
      "--type",
      "workspace"
    ],
    { encoding: "utf8" }
  );

  const workflow = JSON.parse(stdout);
  assert.equal(workflow.steps.some((step) => step.step === "adapter_import_dry_run"), false);
  assert.equal(workflow.steps.some((step) => step.step === "adapter_import_confirm"), false);
  assert.equal(workflow.steps.some((step) => step.step === "adapter_import_target"), false);
  assert.equal(workflow.steps.some((step) => step.step === "adapter_rollback_target"), false);
});

test("generic adapter sample rejects workflows that do not match resource direction", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-resource-direction-"));
  const manifestPath = join(tempRoot, "app-manifest.json");
  const manifest = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "app-manifest",
      "--type",
      "workspace",
      "--resource-id",
      "workspace.import-only",
      "--direction",
      "import"
    ],
    { encoding: "utf8" }
  ));
  writeFileSync(manifestPath, JSON.stringify(manifest));

  assert.throws(
    () => execFileSync(
      process.execPath,
      [
        sampleCli,
        "workflow",
        "--mode",
        "send",
        "--app-manifest",
        manifestPath,
        "--resource-id",
        "workspace.import-only",
        "--bundle-root",
        "/tmp/bundle",
        "--target-device-id",
        "device-a"
      ],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /workspace.import-only does not support send workflow/
  );

  rmSync(tempRoot, { recursive: true, force: true });
});
