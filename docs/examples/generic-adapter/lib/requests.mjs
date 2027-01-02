import { CLIENT, DEFAULT_BRIDGE_SCOPES, SENSITIVE_BUNDLE_TYPES } from "./contract.mjs";
import {
  loadAdapterDescriptor,
  requireDescriptorBundleType,
  requireDescriptorConflictStrategy
} from "./descriptor.mjs";
import { normalizePath, requireConflictStrategy, requireFlag, requireKnownType, toArray } from "./shared.mjs";

export function buildRequest(kind, flags) {
  const descriptor = flags.descriptor ? loadAdapterDescriptor(flags.descriptor) : null;
  if (kind === "auth") {
    const requestedScopes = toArray(flags.scope).length > 0
      ? toArray(flags.scope)
      : descriptor?.bridge?.requested_scopes ?? DEFAULT_BRIDGE_SCOPES;
    return {
      kind: "authorization.request",
      payload: {
        request_id: flags["request-id"] ?? `adapter-auth-${Date.now()}`,
        client: CLIENT,
        requested_scopes: requestedScopes,
        reason: flags.reason ?? "Send and import user-selected bundles",
        ttl_seconds: Number(flags["ttl-seconds"] ?? descriptor?.bridge?.default_ttl_seconds ?? 3600)
      }
    };
  }
  if (kind === "send") {
    const bundleType = requireKnownType(requireFlag(flags, "type"));
    requireDescriptorBundleType(descriptor, bundleType, "export");
    return {
      kind: "bundle.send",
      payload: {
        request_id: flags["request-id"] ?? `adapter-send-${Date.now()}`,
        client: CLIENT,
        target_device_id: requireFlag(flags, "target-device-id"),
        bundle_root: normalizePath(requireFlag(flags, "bundle-root")),
        bundle_type: bundleType,
        require_trusted_device: requireTrustedDeviceForType(bundleType, flags["require-trusted-device"])
      }
    };
  }
  if (kind === "import") {
    const bundleType = requireKnownType(requireFlag(flags, "type"));
    const descriptorEntry = requireDescriptorBundleType(descriptor, bundleType, "import");
    const conflictStrategy = requireDescriptorConflictStrategy(
      descriptorEntry,
      requireConflictStrategy(flags["conflict-strategy"] ?? "reject")
    );
    return {
      kind: "bundle.import",
      payload: {
        request_id: flags["request-id"] ?? `adapter-import-${Date.now()}`,
        client: CLIENT,
        staged_bundle_id: requireFlag(flags, "staged-bundle-id"),
        expected_bundle_type: bundleType,
        conflict_strategy: conflictStrategy
      }
    };
  }
  if (kind === "detail") {
    return {
      kind: "bundle.detail",
      payload: {
        request_id: flags["request-id"] ?? `adapter-detail-${Date.now()}`,
        client: CLIENT,
        staged_bundle_id: requireFlag(flags, "staged-bundle-id")
      }
    };
  }
  if (kind === "rollback") {
    return {
      kind: "bundle.rollback",
      payload: {
        request_id: flags["request-id"] ?? `adapter-rollback-${Date.now()}`,
        client: CLIENT,
        bundle_id: requireFlag(flags, "bundle-id")
      }
    };
  }
  if (kind === "events") {
    return {
      kind: "events.poll",
      payload: {
        request_id: flags["request-id"] ?? `adapter-events-${Date.now()}`,
        client: CLIENT,
        after_event_id: flags["after-event-id"] ?? null,
        action_request_id: flags["action-request-id"] ?? null,
        limit: Number(flags.limit ?? 20),
        timeout_ms: flags["timeout-ms"] === undefined ? undefined : Number(flags["timeout-ms"])
      }
    };
  }
  if (kind === "results") {
    return {
      kind: "actions.results",
      payload: {
        request_id: flags["request-id"] ?? `adapter-results-${Date.now()}`,
        client: CLIENT,
        action_request_id: flags["action-request-id"] ?? null,
        after_claimed_at_ms: flags["after-claimed-at-ms"] === undefined || flags["after-claimed-at-ms"] === null
          ? null
          : Number(flags["after-claimed-at-ms"]),
        limit: Number(flags.limit ?? 20)
      }
    };
  }
  throw new Error("request kind must be auth, send, detail, import, rollback, events, or results");
}

export async function postRequest(kind, flags) {
  const port = requireFlag(flags, "port");
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) {
    throw new Error("--port must be a number from 1 to 65535");
  }
  const url = `http://127.0.0.1:${port}/bridge/request`;
  const request = buildRequest(kind, flags);
  const response = await fetch(url, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request)
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`local bridge returned HTTP ${response.status}`);
  }
  console.log(await response.text());
}

function requireTrustedDeviceForType(bundleType, flag) {
  if (SENSITIVE_BUNDLE_TYPES.has(bundleType) && flag === "false") {
    throw new Error(`${bundleType} bundles require --require-trusted-device true`);
  }
  return flag !== "false";
}
