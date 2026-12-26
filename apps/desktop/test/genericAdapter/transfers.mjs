import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readFileMaybe, readJson, sampleCli } from "./fixtures.mjs";

test("generic adapter sample exports a valid sanitized bundle", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-"));
  const source = join(tempRoot, "source");
  const output = join(tempRoot, "out");
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, "session.json"), JSON.stringify({
    title: "handoff",
    summary: "Continue the task on another device",
    token: "must-not-leak"
  }));
  writeFileSync(join(source, "notes.md"), "next step: run tests\n");

  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "export",
      "--source",
      source,
      "--output",
      output,
      "--bundle-id",
      "bundle_adapter_sample",
      "--type",
      "session",
      "--name",
      "Adapter sample session",
      "--source-app",
      "Generic Adapter",
      "--strip-field",
      "token"
    ],
    { encoding: "utf8" }
  );

  const result = JSON.parse(stdout);
  const bundleRoot = join(output, "bundle_adapter_sample");
  const manifest = readJson(join(bundleRoot, "bundle.json"));
  const checksums = readJson(join(bundleRoot, "checksums.json"));
  const permissions = readJson(join(bundleRoot, "permissions.json"));
  const exportedSession = readJson(join(bundleRoot, "files", "session.json"));

  assert.equal(result.bundle_root, bundleRoot);
  assert.equal(manifest.schema, "nekolink.bundle.v1");
  assert.equal(manifest.bundle_id, "bundle_adapter_sample");
  assert.equal(manifest.bundle_type, "session");
  assert.equal(manifest.display_name, "Adapter sample session");
  assert.equal(manifest.source_app, "Generic Adapter");
  assert.equal(manifest.summary.file_count, 2);
  assert.equal(permissions.secrets.contains_secrets, false);
  assert.deepEqual(permissions.requested_scopes, ["session.import"]);
  assert.equal(exportedSession.token, undefined);

  for (const file of manifest.files) {
    const bytes = readFileSync(join(bundleRoot, file.path));
    assert.equal(bytes.byteLength, file.size);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), file.sha256);
    assert.equal(checksums.files[file.path], file.sha256);
  }

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample imports a checked bundle into an adapter-owned target", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-import-target-"));
  const source = join(tempRoot, "source");
  const output = join(tempRoot, "out");
  const targetRoot = join(tempRoot, "adapter-data");
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, "workspace.json"), JSON.stringify({ name: "demo workspace" }));
  writeFileSync(join(source, "notes.md"), "import me\n");

  execFileSync(
    process.execPath,
    [
      sampleCli,
      "export",
      "--source",
      source,
      "--output",
      output,
      "--bundle-id",
      "bundle_workspace_import",
      "--type",
      "workspace",
      "--name",
      "Workspace import"
    ],
    { encoding: "utf8" }
  );
  const bundleRoot = join(output, "bundle_workspace_import");

  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "import-target",
      "--bundle-root",
      bundleRoot,
      "--target-root",
      targetRoot,
      "--type",
      "workspace"
    ],
    { encoding: "utf8" }
  );
  const imported = JSON.parse(stdout);
  const targetPath = join(targetRoot, "workspace", "bundle_workspace_import");

  assert.equal(imported.status, "imported");
  assert.equal(imported.target_path, targetPath);
  assert.equal(imported.imported_file_count, 2);
  assert.equal(imported.skipped_file_count, 0);
  assert.equal(readFileSync(join(targetPath, "notes.md"), "utf8"), "import me\n");
  const receiptPath = imported.receipt_path;
  assert.equal(readJson(receiptPath).schema, "generic.adapter.import_receipt.v1");

  const conflictStdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "import-target",
      "--bundle-root",
      bundleRoot,
      "--target-root",
      targetRoot,
      "--type",
      "workspace",
      "--conflict-strategy",
      "reject"
    ],
    { encoding: "utf8" }
  );
  const conflict = JSON.parse(conflictStdout);
  assert.equal(conflict.status, "conflict");
  assert.equal(conflict.imported_file_count, 0);
  assert.equal(conflict.receipt_path, null);

  const renameStdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "import-target",
      "--bundle-root",
      bundleRoot,
      "--target-root",
      targetRoot,
      "--type",
      "workspace",
      "--conflict-strategy",
      "rename"
    ],
    { encoding: "utf8" }
  );
  const renamed = JSON.parse(renameStdout);
  assert.equal(renamed.status, "imported");
  assert.equal(renamed.target_path, `${targetPath}-2`);

  writeFileSync(join(targetPath, "notes.md"), "keep existing\n");
  const blockedRollbackStdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "rollback-target",
      "--receipt",
      receiptPath
    ],
    { encoding: "utf8" }
  );
  const blockedRollback = JSON.parse(blockedRollbackStdout);
  assert.equal(blockedRollback.status, "blocked");
  assert.equal(blockedRollback.reason, "imported_file_missing_changed_or_not_file");
  assert.equal(readFileSync(join(targetPath, "notes.md"), "utf8"), "keep existing\n");

  const skipStdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "import-target",
      "--bundle-root",
      bundleRoot,
      "--target-root",
      targetRoot,
      "--type",
      "workspace",
      "--conflict-strategy",
      "skip_conflicts"
    ],
    { encoding: "utf8" }
  );
  const skipped = JSON.parse(skipStdout);
  assert.equal(skipped.status, "imported");
  assert.equal(skipped.skipped_file_count, 2);
  assert.equal(readFileSync(join(targetPath, "notes.md"), "utf8"), "keep existing\n");

  const skipRollbackStdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "rollback-target",
      "--receipt",
      skipped.receipt_path
    ],
    { encoding: "utf8" }
  );
  const skipRollback = JSON.parse(skipRollbackStdout);
  assert.equal(skipRollback.status, "rolled_back");
  assert.equal(skipRollback.removed_file_count, 0);
  assert.equal(readFileSync(join(targetPath, "notes.md"), "utf8"), "keep existing\n");

  const rollbackStdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "rollback-target",
      "--receipt",
      renamed.receipt_path
    ],
    { encoding: "utf8" }
  );
  const rolledBack = JSON.parse(rollbackStdout);
  assert.equal(rolledBack.status, "rolled_back");
  assert.equal(rolledBack.removed_file_count, 2);
  assert.equal(readFileSync(join(targetPath, "notes.md"), "utf8"), "keep existing\n");
  assert.equal(readJson(join(renamed.target_path, ".generic-adapter-rollback-receipt.json")).bundle_id, "bundle_workspace_import");

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample dry-runs adapter-owned imports before writing", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-import-dry-run-"));
  const source = join(tempRoot, "source");
  const output = join(tempRoot, "out");
  const targetRoot = join(tempRoot, "adapter-data");
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, "workspace.json"), JSON.stringify({ name: "demo workspace" }));
  writeFileSync(join(source, "notes.md"), "dry run me\n");

  execFileSync(
    process.execPath,
    [
      sampleCli,
      "export",
      "--source",
      source,
      "--output",
      output,
      "--bundle-id",
      "bundle_workspace_dry_run",
      "--type",
      "workspace",
      "--name",
      "Workspace dry run"
    ],
    { encoding: "utf8" }
  );
  const bundleRoot = join(output, "bundle_workspace_dry_run");
  const targetPath = join(targetRoot, "workspace", "bundle_workspace_dry_run");

  const dryRun = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "import-target",
      "--bundle-root",
      bundleRoot,
      "--target-root",
      targetRoot,
      "--type",
      "workspace",
      "--dry-run",
      "true"
    ],
    { encoding: "utf8" }
  ));
  assert.equal(dryRun.status, "would_import");
  assert.equal(dryRun.dry_run, true);
  assert.equal(dryRun.plan.schema, "generic.adapter.import_plan.v1");
  assert.equal(dryRun.plan.state, "would_import");
  assert.equal(dryRun.plan.next_action, "confirm_import_then_run_import_target");
  assert.equal(dryRun.would_import_file_count, 2);
  assert.deepEqual(dryRun.plan.would_import_paths, ["files/notes.md", "files/workspace.json"]);
  assert.equal(dryRun.receipt_path, null);
  assert.equal(readFileMaybe(join(targetPath, "notes.md")), null);

  execFileSync(
    process.execPath,
    [
      sampleCli,
      "import-target",
      "--bundle-root",
      bundleRoot,
      "--target-root",
      targetRoot,
      "--type",
      "workspace"
    ],
    { encoding: "utf8" }
  );

  const conflictDryRun = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "import-target",
      "--bundle-root",
      bundleRoot,
      "--target-root",
      targetRoot,
      "--type",
      "workspace",
      "--conflict-strategy",
      "reject",
      "--dry-run",
      "true"
    ],
    { encoding: "utf8" }
  ));
  assert.equal(conflictDryRun.status, "would_conflict");
  assert.equal(conflictDryRun.plan.state, "would_conflict");
  assert.equal(conflictDryRun.plan.next_action, "choose_rename_or_skip_conflicts_or_cancel");
  assert.equal(conflictDryRun.conflict_count, 2);
  assert.equal(conflictDryRun.would_import_file_count, 2);

  const skipDryRun = JSON.parse(execFileSync(
    process.execPath,
    [
      sampleCli,
      "import-target",
      "--bundle-root",
      bundleRoot,
      "--target-root",
      targetRoot,
      "--type",
      "workspace",
      "--conflict-strategy",
      "skip_conflicts",
      "--dry-run",
      "true"
    ],
    { encoding: "utf8" }
  ));
  assert.equal(skipDryRun.status, "would_skip");
  assert.equal(skipDryRun.plan.state, "would_skip");
  assert.equal(skipDryRun.plan.next_action, "confirm_import_then_run_import_target");
  assert.equal(skipDryRun.conflict_count, 2);
  assert.equal(skipDryRun.would_import_file_count, 0);
  assert.equal(skipDryRun.would_skip_file_count, 2);

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample rejects rollback receipts outside their target", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-rollback-target-"));
  const target = join(tempRoot, "adapter-data", "workspace", "bundle_workspace_import");
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, "notes.md"), "keep\n");
  const outsideReceipt = join(tempRoot, "receipt.json");
  writeFileSync(outsideReceipt, JSON.stringify({
    schema: "generic.adapter.import_receipt.v1",
    bundle_id: "bundle_workspace_import",
    bundle_type: "workspace",
    display_name: "Workspace import",
    source_app: "Generic Adapter",
    target_path: target,
    conflict_strategy: "reject",
    imported_manifest_paths: ["files/notes.md"],
    imported_files: [{
      manifest_path: "files/notes.md",
      size: 5,
      sha256: createHash("sha256").update("keep\n").digest("hex")
    }],
    skipped_manifest_paths: [],
    imported_at: "2026-06-25T00:00:00.000Z"
  }));

  assert.throws(
    () => execFileSync(
      process.execPath,
      [
        sampleCli,
        "rollback-target",
        "--receipt",
        outsideReceipt
      ],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /adapter import receipt must live inside its target_path/
  );
  assert.equal(readFileSync(join(target, "notes.md"), "utf8"), "keep\n");

  rmSync(tempRoot, { recursive: true, force: true });
});

test("generic adapter sample refuses to import bundles marked as containing secrets", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "nekodrop-generic-adapter-import-secret-"));
  const source = join(tempRoot, "source");
  const output = join(tempRoot, "out");
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, "session.json"), JSON.stringify({ token: "secret" }));
  execFileSync(
    process.execPath,
    [
      sampleCli,
      "export",
      "--source",
      source,
      "--output",
      output,
      "--bundle-id",
      "bundle_secret_session",
      "--type",
      "session",
      "--name",
      "Secret session",
      "--contains-secrets",
      "true"
    ],
    { encoding: "utf8" }
  );

  assert.throws(
    () => execFileSync(
      process.execPath,
      [
        sampleCli,
        "import-target",
        "--bundle-root",
        join(output, "bundle_secret_session"),
        "--target-root",
        join(tempRoot, "adapter-data"),
        "--type",
        "session"
      ],
      { encoding: "utf8", stdio: "pipe" }
    ),
    /bundle contains secrets and must not be imported automatically/
  );

  rmSync(tempRoot, { recursive: true, force: true });
});
