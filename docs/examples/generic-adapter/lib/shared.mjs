import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { sep } from "node:path";
import { TYPE_CONFIG } from "./contract.mjs";

export function looksLikePath(value) {
  return (
    value.startsWith("/") ||
    value.startsWith("~") ||
    /^[A-Za-z]:[\\/]/.test(value) ||
    value.includes("/") ||
    value.includes("\\")
  );
}

export function deletePath(value, path) {
  const parts = path.split(".").filter(Boolean);
  let cursor = value;
  for (const part of parts.slice(0, -1)) {
    if (!cursor || typeof cursor !== "object") return;
    cursor = cursor[part];
  }
  if (cursor && typeof cursor === "object") {
    delete cursor[parts.at(-1)];
  }
}

export function requireFlag(flags, name) {
  const value = flags[name];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`--${name} is required`);
  }
  return value;
}

export function requireKnownType(type) {
  if (!TYPE_CONFIG[type]) {
    throw new Error(`unsupported bundle type: ${type}`);
  }
  return type;
}

export function requireConflictStrategy(strategy) {
  if (["reject", "rename", "skip_conflicts"].includes(strategy)) return strategy;
  throw new Error("--conflict-strategy must be reject, rename, or skip_conflicts");
}

export function requireDescriptorCapability(capability) {
  if (["export", "import", "both"].includes(capability)) return capability;
  throw new Error("--capability must be export, import, or both");
}

export function assertSafeBundleId(bundleId) {
  if (!/^[A-Za-z0-9._-]+$/.test(bundleId) || bundleId.endsWith(".") || bundleId.includes("..")) {
    throw new Error(`unsafe bundle id: ${bundleId}`);
  }
}

export function assertSafeBundlePath(path) {
  if (typeof path !== "string" || !path.startsWith("files/")) {
    throw new Error(`bundle file path must be under files/: ${path}`);
  }
  if (/[\\:\x00]/.test(path) || path.startsWith("files/.generic-adapter-")
    || path.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error(`unsafe bundle file path: ${path}`);
  }
}

export function normalizePath(path) {
  return path.split(sep).join("/");
}

export function toArray(value) {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}
