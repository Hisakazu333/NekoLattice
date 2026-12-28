import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import { BUNDLE_SCHEMA, CHECKSUM_ALGORITHM, TYPE_CONFIG } from "./contract.mjs";
import {
  assertSafeBundleId,
  deletePath,
  normalizePath,
  requireFlag,
  requireKnownType,
  sha256,
  toArray,
  writeJson
} from "./shared.mjs";

export function exportBundle(flags) {
  const source = requireFlag(flags, "source");
  const output = requireFlag(flags, "output");
  const bundleId = requireFlag(flags, "bundle-id");
  const bundleType = requireKnownType(requireFlag(flags, "type"));
  const displayName = requireFlag(flags, "name");
  const sourceApp = flags["source-app"] ?? "Generic Adapter";
  const containsSecrets = flags["contains-secrets"] === "true";
  const stripFields = toArray(flags["strip-field"]);

  if (!existsSync(source) || !statSync(source).isDirectory()) {
    throw new Error(`--source must be a directory: ${source}`);
  }
  assertSafeBundleId(bundleId);

  const bundleRoot = join(output, bundleId);
  mkdirSync(output, { recursive: true });
  const dest = relative(realpathSync(source), join(realpathSync(output), bundleId));
  if (!isAbsolute(dest) && dest !== ".." && !dest.startsWith(`..${sep}`)) {
    throw new Error("Choose an export directory outside the source folder");
  }
  const entries = listFiles(source);
  if (entries.length === 0) throw new Error("--source must contain at least one file");
  // Reserve a new destination. A repeated command must leave the last export intact.
  mkdirSync(bundleRoot);
  mkdirSync(join(bundleRoot, "files"));

  const payloadFiles = [];
  for (const sourcePath of entries) {
    const sourceRelative = normalizePath(relative(source, sourcePath));
    const destinationRelative = `files/${sourceRelative}`;
    const destination = join(bundleRoot, destinationRelative);
    mkdirSync(destination.slice(0, destination.lastIndexOf(sep)), { recursive: true });
    copySanitizedFile(sourcePath, destination, stripFields);
    const bytes = readFileSync(destination);
    payloadFiles.push({
      path: destinationRelative,
      size: bytes.byteLength,
      sha256: sha256(bytes),
      role: roleForFile(sourceRelative)
    });
  }

  payloadFiles.sort((left, right) => left.path.localeCompare(right.path));
  const manifest = {
    schema: BUNDLE_SCHEMA,
    bundle_id: bundleId,
    bundle_type: bundleType,
    display_name: displayName,
    source_app: sourceApp,
    created_at: new Date().toISOString(),
    sender: {
      device_id: "generic-adapter-sample",
      device_name: "Generic Adapter Host",
      fingerprint: "sha256:sample"
    },
    compatibility: {
      min_nekolink_version: 1,
      required_capabilities: ["bundle_transfer"]
    },
    summary: {
      file_count: payloadFiles.length,
      total_bytes: payloadFiles.reduce((sum, file) => sum + file.size, 0)
    },
    files: payloadFiles
  };
  const checksums = {
    algorithm: CHECKSUM_ALGORITHM,
    files: Object.fromEntries(payloadFiles.map((file) => [file.path, file.sha256]))
  };
  const config = TYPE_CONFIG[bundleType];
  const permissions = {
    requested_scopes: [config.scope],
    writes: [
      {
        target: config.target,
        mode: "manual_import"
      }
    ],
    secrets: {
      contains_secrets: containsSecrets,
      redacted_fields: stripFields
    }
  };

  writeJson(join(bundleRoot, "bundle.json"), manifest);
  writeJson(join(bundleRoot, "checksums.json"), checksums);
  writeJson(join(bundleRoot, "permissions.json"), permissions);

  return {
    bundle_root: bundleRoot,
    bundle_id: bundleId,
    bundle_type: bundleType,
    file_count: payloadFiles.length,
    total_bytes: manifest.summary.total_bytes
  };
}

function listFiles(root) {
  const files = [];
  for (const name of readdirSync(root).sort()) {
    if (name.startsWith(".")) continue;
    const path = join(root, name);
    const metadata = lstatSync(path);
    if (metadata.isSymbolicLink()) throw new Error(`Cannot export a symbolic link: ${path}`);
    if (metadata.isDirectory()) {
      files.push(...listFiles(path));
    } else if (metadata.isFile()) {
      files.push(path);
    }
  }
  return files;
}

function copySanitizedFile(source, destination, stripFields) {
  if (source.endsWith(".json") && stripFields.length > 0) {
    const value = JSON.parse(readFileSync(source, "utf8"));
    for (const field of stripFields) {
      deletePath(value, field);
    }
    writeJson(destination, value);
    return;
  }
  copyFileSync(source, destination);
}

function roleForFile(path) {
  const name = basename(path).toLowerCase();
  if (name.includes("manifest") || name.endsWith(".json")) return "manifest";
  return "payload";
}
