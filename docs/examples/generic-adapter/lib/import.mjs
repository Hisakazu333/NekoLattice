import {
  constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync,
  statSync, writeFileSync
} from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { BUNDLE_SCHEMA, CHECKSUM_ALGORITHM } from "./contract.mjs";
import {
  assertSafeBundleId,
  assertSafeBundlePath,
  readJson,
  requireConflictStrategy,
  requireFlag,
  requireKnownType,
  sha256,
  writeJson
} from "./shared.mjs";

export function importBundleIntoAdapterTarget(flags) {
  const bundleRoot = requireFlag(flags, "bundle-root");
  const targetRoot = requireFlag(flags, "target-root");
  const expectedType = requireKnownType(requireFlag(flags, "type"));
  const strategy = requireConflictStrategy(flags["conflict-strategy"] ?? "reject");
  const dryRun = flags["dry-run"] === "true";
  if (!existsSync(bundleRoot) || !statSync(bundleRoot).isDirectory()) {
    throw new Error(`--bundle-root must be a directory: ${bundleRoot}`);
  }

  const manifest = readJson(join(bundleRoot, "bundle.json"));
  const checksums = readJson(join(bundleRoot, "checksums.json"));
  const permissions = existsSync(join(bundleRoot, "permissions.json"))
    ? readJson(join(bundleRoot, "permissions.json"))
    : null;
  validateImportableBundle(manifest, checksums, permissions, expectedType);

  const target = adapterTargetPath(targetRoot, manifest, strategy);
  const files = manifest.files.map((file) => {
    const source = join(bundleRoot, file.path);
    const destination = join(target, file.path.replace(/^files\//, ""));
    if (hasLink(bundleRoot, source) || hasLink(targetRoot, destination)) {
      throw new Error("Import paths must not contain symbolic links");
    }
    const bytes = readFileSync(source);
    if (bytes.byteLength !== file.size) {
      throw new Error(`size mismatch: ${file.path}`);
    }
    if (sha256(bytes) !== file.sha256 || checksums.files[file.path] !== file.sha256) {
      throw new Error(`checksum mismatch: ${file.path}`);
    }
    return {
      manifest_path: file.path,
      destination,
      size: file.size,
      destination_exists: existsSync(destination)
    };
  });
  const conflicts = files.filter((file) => file.destination_exists);
  if (dryRun) {
    return adapterImportPlan(manifest, targetRoot, target, files, conflicts, strategy);
  }

  if ((existsSync(target) || conflicts.length > 0) && strategy === "reject") {
    return {
      bundle_id: manifest.bundle_id,
      bundle_type: manifest.bundle_type,
      display_name: manifest.display_name,
      target_root: targetRoot,
      target_path: target,
      status: "conflict",
      conflict_strategy: strategy,
      imported_file_count: 0,
      skipped_file_count: 0,
      conflict_count: Math.max(conflicts.length, existsSync(target) ? 1 : 0),
      conflicts: conflicts.map((file) => file.manifest_path),
      receipt_path: null
    };
  }

  mkdirSync(target, { recursive: true });
  const imported = [];
  const skipped = [];
  for (const file of files) {
    if (file.destination_exists && strategy === "skip_conflicts") {
      skipped.push(file.manifest_path);
      continue;
    }
    mkdirSync(dirname(file.destination), { recursive: true });
    copyFileSync(join(bundleRoot, file.manifest_path), file.destination, constants.COPYFILE_EXCL);
    imported.push(file.manifest_path);
  }

  const receipt = {
    schema: "generic.adapter.import_receipt.v1",
    bundle_id: manifest.bundle_id,
    bundle_type: manifest.bundle_type,
    display_name: manifest.display_name,
    source_app: manifest.source_app,
    target_path: target,
    conflict_strategy: strategy,
    imported_manifest_paths: imported,
    imported_files: files
      .filter((file) => imported.includes(file.manifest_path))
      .map((file) => ({
        manifest_path: file.manifest_path,
        size: file.size,
        sha256: manifest.files.find((manifestFile) => manifestFile.path === file.manifest_path)?.sha256 ?? null
      })),
    skipped_manifest_paths: skipped,
    imported_at: new Date().toISOString()
  };
  const receiptPath = adapterImportReceiptPath(target, manifest.bundle_id, strategy);
  receipt.receipt_id = basename(receiptPath);
  writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + "\n", {flag: "wx"});
  writeJson(join(target, ".generic-adapter-latest-import-receipt.json"), receipt);
  return {
    bundle_id: manifest.bundle_id,
    bundle_type: manifest.bundle_type,
    display_name: manifest.display_name,
    target_root: targetRoot,
    target_path: target,
    status: "imported",
    conflict_strategy: strategy,
    imported_file_count: imported.length,
    skipped_file_count: skipped.length,
    conflict_count: conflicts.length,
    conflicts: conflicts.map((file) => file.manifest_path),
    receipt_path: receiptPath
  };
}

function adapterImportPlan(manifest, targetRoot, target, files, conflicts, strategy) {
  const skipped = strategy === "skip_conflicts"
    ? conflicts.map((file) => file.manifest_path)
    : [];
  const wouldImport = files
    .map((file) => file.manifest_path)
    .filter((manifestPath) => !skipped.includes(manifestPath));
  const conflictCount = Math.max(conflicts.length, existsSync(target) ? 1 : 0);
  const planState = adapterImportPlanState(strategy, conflictCount, wouldImport.length, skipped.length);
  const nextAction = nextActionForAdapterImportPlan(planState);
  const plan = {
    schema: "generic.adapter.import_plan.v1",
    state: planState,
    next_action: nextAction,
    bundle_id: manifest.bundle_id,
    bundle_type: manifest.bundle_type,
    display_name: manifest.display_name,
    conflict_strategy: strategy,
    target_root: targetRoot,
    target_path: target,
    file_count: files.length,
    would_import_file_count: wouldImport.length,
    would_skip_file_count: skipped.length,
    conflict_count: conflictCount,
    conflicts: conflicts.map((file) => file.manifest_path),
    would_import_paths: wouldImport,
    would_skip_paths: skipped
  };
  return {
    bundle_id: manifest.bundle_id,
    bundle_type: manifest.bundle_type,
    display_name: manifest.display_name,
    target_root: targetRoot,
    target_path: target,
    status: planState,
    dry_run: true,
    conflict_strategy: strategy,
    would_import_file_count: wouldImport.length,
    would_skip_file_count: skipped.length,
    conflict_count: conflictCount,
    conflicts: plan.conflicts,
    receipt_path: null,
    plan
  };
}

function adapterImportPlanState(strategy, conflictCount, wouldImportCount, skippedCount) {
  if (conflictCount === 0) {
    return "would_import";
  }
  if (strategy === "reject") {
    return "would_conflict";
  }
  if (strategy === "skip_conflicts" && wouldImportCount === 0 && skippedCount > 0) {
    return "would_skip";
  }
  if (strategy === "skip_conflicts" || strategy === "rename") {
    return "would_import";
  }
  return "cannot_import";
}

function nextActionForAdapterImportPlan(state) {
  if (state === "would_import" || state === "would_skip") {
    return "confirm_import_then_run_import_target";
  }
  if (state === "would_conflict") {
    return "choose_rename_or_skip_conflicts_or_cancel";
  }
  return "cancel_import";
}

export function rollbackAdapterTargetImport(flags) {
  const receiptPath = requireFlag(flags, "receipt");
  if (!existsSync(receiptPath) || !lstatSync(receiptPath).isFile()) {
    throw new Error(`--receipt must be an import receipt file: ${receiptPath}`);
  }
  const receipt = readJson(receiptPath);
  validateAdapterImportReceipt(receipt);
  const target = receipt.target_path;
  const resolvedTarget = resolve(target);
  if (!pathIsInside(resolve(receiptPath), resolvedTarget)) {
    throw new Error("adapter import receipt must live inside its target_path");
  }
  if (!existsSync(target) || !statSync(target).isDirectory()) {
    return {
      bundle_id: receipt.bundle_id,
      bundle_type: receipt.bundle_type,
      target_path: target,
      status: "blocked",
      reason: "target_missing",
      removed_file_count: 0,
      removed_manifest_paths: [],
      skipped_manifest_paths: receipt.skipped_manifest_paths
    };
  }

  const receiptFiles = adapterReceiptImportedFiles(receipt);
  // A named receipt and its "latest" alias must share the same one-use marker.
  const id = sha256(JSON.stringify(receipt));
  const marker = join(target, `.generic-adapter-undone-${id}`);
  const pending = marker + ".pending";
  if (existsSync(marker) || existsSync(pending)) {
    return {
      bundle_id: receipt.bundle_id, bundle_type: receipt.bundle_type, target_path: target,
      status: "blocked", reason: existsSync(marker) ? "already_rolled_back" : "rollback_interrupted",
      removed_file_count: 0, removed_manifest_paths: [], skipped_manifest_paths: receipt.skipped_manifest_paths
    };
  }
  const removed = [];
  const blocked = [];
  for (const file of receiptFiles) {
    const relativePath = file.manifest_path.replace(/^files\//, "");
    const destination = join(target, relativePath);
    if (!pathIsInside(resolve(destination), resolvedTarget)) {
      blocked.push(file.manifest_path);
      continue;
    }
    if (!existsSync(destination)) {
      blocked.push(file.manifest_path);
      continue;
    }
    if (hasLink(target, destination) || !lstatSync(destination).isFile()) {
      blocked.push(file.manifest_path);
      continue;
    }
    const bytes = readFileSync(destination);
    if (file.size !== null && bytes.byteLength !== file.size) {
      blocked.push(file.manifest_path);
      continue;
    }
    if (file.sha256 === null || sha256(bytes) !== file.sha256) {
      blocked.push(file.manifest_path);
      continue;
    }
  }
  if (blocked.length > 0) {
    return {
      bundle_id: receipt.bundle_id,
      bundle_type: receipt.bundle_type,
      target_path: target,
      status: "blocked",
      reason: "imported_file_missing_changed_or_not_file",
      removed_file_count: 0,
      removed_manifest_paths: [],
      skipped_manifest_paths: receipt.skipped_manifest_paths,
      blocked_manifest_paths: blocked
    };
  }

  writeFileSync(pending, basename(receiptPath), {flag: "wx"});
  for (const file of receiptFiles) {
    const relativePath = file.manifest_path.replace(/^files\//, "");
    const destination = join(target, relativePath);
    if (!pathIsInside(resolve(destination), resolvedTarget) || hasLink(target, destination)
      || sha256(readFileSync(destination)) !== file.sha256) {
      throw new Error(`Rollback stopped. Check the imported file: ${file.manifest_path}`);
    }
    rmSync(destination);
    removed.push(file.manifest_path);
  }
  renameSync(pending, marker);
  const rollbackReceipt = {
    ...receipt,
    rolled_back_at: new Date().toISOString(),
    removed_manifest_paths: removed
  };
  writeJson(join(target, ".generic-adapter-rollback-receipt.json"), rollbackReceipt);
  return {
    bundle_id: receipt.bundle_id,
    bundle_type: receipt.bundle_type,
    target_path: target,
    status: "rolled_back",
    reason: null,
    removed_file_count: removed.length,
    removed_manifest_paths: removed,
    skipped_manifest_paths: receipt.skipped_manifest_paths
  };
}

function validateAdapterImportReceipt(receipt) {
  if (receipt.schema !== "generic.adapter.import_receipt.v1") {
    throw new Error(`unsupported adapter import receipt schema: ${receipt.schema}`);
  }
  assertSafeBundleId(receipt.bundle_id);
  requireKnownType(receipt.bundle_type);
  if (typeof receipt.target_path !== "string" || receipt.target_path.trim() === "") {
    throw new Error("adapter import receipt target_path is required");
  }
  if (!Array.isArray(receipt.imported_manifest_paths) || !Array.isArray(receipt.skipped_manifest_paths)) {
    throw new Error("adapter import receipt must include imported and skipped manifest paths");
  }
  for (const manifestPath of [
    ...receipt.imported_manifest_paths,
    ...receipt.skipped_manifest_paths
  ]) {
    assertSafeBundlePath(manifestPath);
  }
}

function adapterReceiptImportedFiles(receipt) {
  if (Array.isArray(receipt.imported_files)) {
    const paths = new Set(receipt.imported_manifest_paths);
    if (paths.size !== receipt.imported_files.length || paths.size !== receipt.imported_manifest_paths.length) {
      throw new Error("Receipt files do not match the import list");
    }
    return receipt.imported_files.map((file) => {
      if (!paths.delete(file.manifest_path)) throw new Error("Unexpected receipt file");
      assertSafeBundlePath(file.manifest_path);
      return {
        manifest_path: file.manifest_path,
        size: Number.isFinite(file.size) ? Number(file.size) : null,
        sha256: typeof file.sha256 === "string" && /^[a-f0-9]{64}$/.test(file.sha256)
          ? file.sha256
          : null
      };
    });
  }
  return receipt.imported_manifest_paths.map((manifestPath) => ({
    manifest_path: manifestPath,
    size: null,
    sha256: null
  }));
}

function validateImportableBundle(manifest, checksums, permissions, expectedType) {
  if (manifest.schema !== BUNDLE_SCHEMA) {
    throw new Error(`unsupported bundle schema: ${manifest.schema}`);
  }
  if (manifest.bundle_type !== expectedType) {
    throw new Error(`bundle type mismatch: expected ${expectedType}, got ${manifest.bundle_type}`);
  }
  if (!permissions || !Array.isArray(permissions.writes)) {
    throw new Error("permissions.json with writes is required");
  }
  if (permissions?.secrets?.contains_secrets === true) {
    throw new Error("bundle contains secrets and must not be imported automatically");
  }
  if (!checksums || checksums.algorithm !== CHECKSUM_ALGORITHM || !checksums.files) {
    throw new Error("checksums.json must use sha256");
  }
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new Error("bundle must contain files");
  }
  for (const file of manifest.files) {
    assertSafeBundlePath(file.path);
    if (!/^[a-f0-9]{64}$/.test(file.sha256)) {
      throw new Error(`invalid sha256 for ${file.path}`);
    }
    if (checksums.files[file.path] !== file.sha256) {
      throw new Error(`checksums.json mismatch for ${file.path}`);
    }
  }
}

function adapterTargetPath(targetRoot, manifest, strategy) {
  const base = join(targetRoot, manifest.bundle_type, manifest.bundle_id);
  if (strategy !== "rename" || !existsSync(base)) {
    return base;
  }
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base}-${index}`;
    if (!existsSync(candidate)) return candidate;
  }
  throw new Error(`could not choose a renamed target for ${manifest.bundle_id}`);
}

function adapterImportReceiptPath(target, bundleId, strategy) {
  const prefix = `.generic-adapter-import-receipt-${bundleId}-${strategy}-${Date.now()}`;
  let candidate = join(target, `${prefix}.json`);
  for (let index = 2; existsSync(candidate); index += 1) {
    candidate = join(target, `${prefix}-${index}.json`);
  }
  return candidate;
}

function hasLink(root, path) {
  const base = resolve(root);
  let current = resolve(path);
  if (!pathIsInside(current, base)) return true;
  for (;;) {
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return true;
    if (current === base) return false;
    current = dirname(current);
  }
}

function pathIsInside(child, parent) {
  return child === parent || child.startsWith(`${parent}${sep}`);
}
