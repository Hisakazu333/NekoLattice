import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sampleCli } from "./fixtures.mjs";

test("generic adapter sample prints and validates an adapter descriptor", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-descriptor-"));
  const descriptorPath = join(tempRoot, "adapter.json");
  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "descriptor",
      "--type",
      "session",
      "--type",
      "workspace"
    ],
    { encoding: "utf8" }
  );
  writeFileSync(descriptorPath, stdout);

  const descriptor = JSON.parse(stdout);
  assert.equal(descriptor.schema, "nekolink.adapter.v1");
  assert.equal(descriptor.client.client_id, "generic.adapter.sample");
  assert.deepEqual(
    descriptor.bridge.requested_scopes,
    ["bundle.read", "bundle.send", "bundle.import.request", "transfer.status.read"]
  );
  assert.deepEqual(
    descriptor.bundle_types.map((entry) => entry.bundle_type),
    ["session", "workspace"]
  );
  assert.equal(descriptor.runtime.invocation, "argv");
  assert.equal(descriptor.runtime.working_directory, "adapter_root");
  assert.deepEqual(
    descriptor.runtime.actions.map((entry) => entry.action),
    ["export_bundle", "import_bundle", "rollback_import"]
  );
  assert.deepEqual(descriptor.transactions, {
    dry_run_required: true,
    receipt_required: true,
    rollback_supported: true,
    rollback_requires_receipt: true,
    conflict_resolution_required: true,
    migration_policy: "manual_only"
  });
  assert.equal(descriptor.runtime.actions[0].command, "generic-adapter");
  assert.deepEqual(
    descriptor.runtime.actions[0].args.slice(0, 3),
    ["export", "--source", "{source_dir}"]
  );
  assert.equal(descriptor.bundle_types[0].sensitive, true);
  assert.equal(descriptor.bundle_types[0].requires_trusted_device, true);

  const validation = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "validate-descriptor", "--descriptor", descriptorPath],
    { encoding: "utf8" }
  ));
  assert.equal(validation.schema, "nekolink.adapter.v1");
  assert.equal(validation.bundle_type_count, 2);
  assert.deepEqual(validation.runtime_actions, ["export_bundle", "import_bundle", "rollback_import"]);
  assert.equal(validation.migration_policy, "manual_only");
  assert.deepEqual(validation.sensitive_bundle_types, ["session", "workspace"]);

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample can declare adapter-managed migrations", () => {
  const descriptor = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "descriptor",
      "--type",
      "workspace",
      "--migration-policy",
      "adapter_managed"
    ],
    { encoding: "utf8" }
  ));

  assert.equal(descriptor.transactions.migration_policy, "adapter_managed");
});

test("generic adapter sample can derive auth scopes from an adapter descriptor", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-descriptor-auth-"));
  const descriptorPath = join(tempRoot, "adapter.json");
  const descriptor = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "descriptor",
      "--type",
      "workspace",
      "--scope",
      "bundle.read",
      "--scope",
      "bundle.import.request",
      "--ttl-seconds",
      "7200"
    ],
    { encoding: "utf8" }
  ));
  writeFileSync(descriptorPath, JSON.stringify(descriptor));

  const auth = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "request", "auth", "--descriptor", descriptorPath],
    { encoding: "utf8" }
  ));
  assert.deepEqual(auth.payload.requested_scopes, ["bundle.read", "bundle.import.request"]);
  assert.equal(auth.payload.ttl_seconds, 7200);

  const workflow = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "workflow",
      "--mode",
      "import",
      "--descriptor",
      descriptorPath,
      "--staged-bundle-id",
      "bundle_received_1",
      "--type",
      "workspace"
    ],
    { encoding: "utf8" }
  ));
  assert.deepEqual(workflow.steps[0].request.payload.requested_scopes, [
    "bundle.read",
    "bundle.import.request"
  ]);

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample gates send and import types by descriptor", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-descriptor-gates-"));
  const descriptorPath = join(tempRoot, "adapter.json");
  const descriptor = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "descriptor", "--type", "workspace"],
    { encoding: "utf8" }
  ));
  writeFileSync(descriptorPath, JSON.stringify(descriptor));

  const send = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "request",
      "send",
      "--descriptor",
      descriptorPath,
      "--bundle-root",
      "/tmp/bundle_workspace",
      "--target-device-id",
      "neko-device-target",
      "--type",
      "workspace"
    ],
    { encoding: "utf8" }
  ));
  assert.equal(send.payload.bundle_type, "workspace");

  assert.throws(
    () => execFileSync(
      process.execPath,
      [
        sampleCli,
        "request",
        "send",
        "--descriptor",
        descriptorPath,
        "--bundle-root",
        "/tmp/bundle_session",
        "--target-device-id",
        "neko-device-target",
        "--type",
        "session"
      ],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /descriptor does not declare bundle type: session/
  );

  assert.throws(
    () => execFileSync(
      process.execPath,
      [
        sampleCli,
        "request",
        "import",
        "--descriptor",
        descriptorPath,
        "--staged-bundle-id",
        "bundle_session",
        "--type",
        "session"
      ],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /descriptor does not declare bundle type: session/
  );

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample gates send and import capabilities by descriptor", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-descriptor-capabilities-"));
  const importOnlyDescriptorPath = join(tempRoot, "import-only.json");
  const exportOnlyDescriptorPath = join(tempRoot, "export-only.json");
  const importOnlyDescriptor = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "descriptor", "--type", "workspace", "--capability", "import"],
    { encoding: "utf8" }
  ));
  const exportOnlyDescriptor = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "descriptor", "--type", "workspace", "--capability", "export"],
    { encoding: "utf8" }
  ));
  writeFileSync(importOnlyDescriptorPath, JSON.stringify(importOnlyDescriptor));
  writeFileSync(exportOnlyDescriptorPath, JSON.stringify(exportOnlyDescriptor));

  assert.equal(importOnlyDescriptor.bundle_types[0].can_export, false);
  assert.equal(importOnlyDescriptor.bundle_types[0].can_import, true);
  assert.equal(exportOnlyDescriptor.bundle_types[0].can_export, true);
  assert.equal(exportOnlyDescriptor.bundle_types[0].can_import, false);

  const allowedImport = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "request",
      "import",
      "--descriptor",
      importOnlyDescriptorPath,
      "--staged-bundle-id",
      "bundle_workspace",
      "--type",
      "workspace"
    ],
    { encoding: "utf8" }
  ));
  assert.equal(allowedImport.payload.expected_bundle_type, "workspace");

  const allowedSend = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "request",
      "send",
      "--descriptor",
      exportOnlyDescriptorPath,
      "--bundle-root",
      "/tmp/bundle_workspace",
      "--target-device-id",
      "neko-device-target",
      "--type",
      "workspace"
    ],
    { encoding: "utf8" }
  ));
  assert.equal(allowedSend.payload.bundle_type, "workspace");

  assert.throws(
    () => execFileSync(
      process.execPath,
      [
        sampleCli,
        "request",
        "send",
        "--descriptor",
        importOnlyDescriptorPath,
        "--bundle-root",
        "/tmp/bundle_workspace",
        "--target-device-id",
        "neko-device-target",
        "--type",
        "workspace"
      ],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /descriptor does not allow exporting workspace/
  );

  assert.throws(
    () => execFileSync(
      process.execPath,
      [
        sampleCli,
        "request",
        "import",
        "--descriptor",
        exportOnlyDescriptorPath,
        "--staged-bundle-id",
        "bundle_workspace",
        "--type",
        "workspace"
      ],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /descriptor does not allow importing workspace/
  );

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample gates import conflict strategies by descriptor", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-descriptor-conflict-"));
  const descriptorPath = join(tempRoot, "adapter.json");
  const descriptor = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "descriptor",
      "--type",
      "workspace",
      "--conflict-strategy",
      "reject"
    ],
    { encoding: "utf8" }
  ));
  writeFileSync(descriptorPath, JSON.stringify(descriptor));

  assert.deepEqual(descriptor.bundle_types[0].conflict_strategies, ["reject"]);

  const allowedImport = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "request",
      "import",
      "--descriptor",
      descriptorPath,
      "--staged-bundle-id",
      "bundle_workspace",
      "--type",
      "workspace"
    ],
    { encoding: "utf8" }
  ));
  assert.equal(allowedImport.payload.conflict_strategy, "reject");

  assert.throws(
    () => execFileSync(
      process.execPath,
      [
        sampleCli,
        "request",
        "import",
        "--descriptor",
        descriptorPath,
        "--staged-bundle-id",
        "bundle_workspace",
        "--type",
        "workspace",
        "--conflict-strategy",
        "rename"
      ],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /descriptor does not allow rename imports for workspace/
  );

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample rejects unsafe adapter descriptors", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-descriptor-invalid-"));
  const descriptorPath = join(tempRoot, "adapter.json");
  const descriptor = JSON.parse(execFileSync(
    process.execPath,
    [sampleCli, "descriptor", "--type", "session"],
    { encoding: "utf8" }
  ));
  descriptor.bundle_types[0].requires_trusted_device = false;
  writeFileSync(descriptorPath, JSON.stringify(descriptor));

  assert.throws(
    () => execFileSync(
      process.execPath,
      [sampleCli, "validate-descriptor", "--descriptor", descriptorPath],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /session descriptor must mark sensitive and require trusted device/
  );

  descriptor.bundle_types[0].requires_trusted_device = true;
  descriptor.security.refuses_untrusted_sensitive_send = false;
  writeFileSync(descriptorPath, JSON.stringify(descriptor));
  assert.throws(
    () => execFileSync(
      process.execPath,
      [sampleCli, "validate-descriptor", "--descriptor", descriptorPath],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /adapter descriptor must refuse untrusted sensitive sends/
  );

  descriptor.security.refuses_untrusted_sensitive_send = true;
  descriptor.runtime.actions[0].command = "/usr/bin/generic-adapter";
  writeFileSync(descriptorPath, JSON.stringify(descriptor));
  assert.throws(
    () => execFileSync(
      process.execPath,
      [sampleCli, "validate-descriptor", "--descriptor", descriptorPath],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /adapter runtime command must be a command name/
  );

  descriptor.runtime.actions[0].command = "sh";
  writeFileSync(descriptorPath, JSON.stringify(descriptor));
  assert.throws(
    () => execFileSync(
      process.execPath,
      [sampleCli, "validate-descriptor", "--descriptor", descriptorPath],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /adapter runtime command must not be a shell/
  );

  descriptor.runtime.actions[0].command = "generic-adapter";
  descriptor.runtime.actions[0].action = "run_shell";
  writeFileSync(descriptorPath, JSON.stringify(descriptor));
  assert.throws(
    () => execFileSync(
      process.execPath,
      [sampleCli, "validate-descriptor", "--descriptor", descriptorPath],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /unsupported adapter runtime action/
  );

  descriptor.runtime.actions[0].action = "export_bundle";
  descriptor.transactions.receipt_required = false;
  writeFileSync(descriptorPath, JSON.stringify(descriptor));
  assert.throws(
    () => execFileSync(
      process.execPath,
      [sampleCli, "validate-descriptor", "--descriptor", descriptorPath],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /transactions.receipt_required must be true/
  );

  descriptor.transactions.receipt_required = true;
  descriptor.transactions.migration_policy = "auto_overwrite";
  writeFileSync(descriptorPath, JSON.stringify(descriptor));
  assert.throws(
    () => execFileSync(
      process.execPath,
      [sampleCli, "validate-descriptor", "--descriptor", descriptorPath],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /unsupported adapter migration_policy/
  );

  rmSync(tempRoot, { recursive: true, force: true });
});
