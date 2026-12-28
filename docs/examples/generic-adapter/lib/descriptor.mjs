import {
  ADAPTER_DESCRIPTOR_SCHEMA,
  ADAPTER_MIGRATION_POLICIES,
  ADAPTER_RUNTIME_ACTIONS,
  BRIDGE_SCOPE_ALLOWLIST,
  CLIENT,
  FULL_LOOP_BRIDGE_SCOPES,
  SENSITIVE_BUNDLE_TYPES,
  TYPE_CONFIG,
  UNSAFE_RUNTIME_COMMANDS
} from "./contract.mjs";
import {
  readJson,
  requireConflictStrategy,
  requireDescriptorCapability,
  requireFlag,
  requireKnownType,
  toArray
} from "./shared.mjs";

export function buildAdapterDescriptor(flags) {
  const bundleTypes = toArray(flags.type).length > 0
    ? toArray(flags.type).map(requireKnownType)
    : Object.keys(TYPE_CONFIG);
  const uniqueTypes = [...new Set(bundleTypes)];
  const capability = requireDescriptorCapability(flags.capability ?? "both");
  const conflictStrategies = toArray(flags["conflict-strategy"]).length > 0
    ? [...new Set(toArray(flags["conflict-strategy"]).map(requireConflictStrategy))]
    : ["reject", "rename", "skip_conflicts"];
  const bridgeScopes = toArray(flags.scope).length > 0
    ? toArray(flags.scope)
    : FULL_LOOP_BRIDGE_SCOPES;
  const descriptor = {
    schema: ADAPTER_DESCRIPTOR_SCHEMA,
    adapter_id: flags["adapter-id"] ?? CLIENT.client_id,
    display_name: flags.name ?? CLIENT.display_name,
    app_kind: flags["app-kind"] ?? CLIENT.app_kind,
    client: CLIENT,
    bridge: {
      requested_scopes: bridgeScopes,
      default_ttl_seconds: Number(flags["ttl-seconds"] ?? 3600)
    },
    runtime: buildAdapterRuntimeProfile(flags),
    transactions: buildAdapterTransactionPolicy(flags),
    bundle_types: uniqueTypes.map((type) => ({
      bundle_type: type,
      can_export: capability !== "import",
      can_import: capability !== "export",
      permission_scope: TYPE_CONFIG[type].scope,
      write_target: TYPE_CONFIG[type].target,
      sensitive: SENSITIVE_BUNDLE_TYPES.has(type),
      requires_trusted_device: SENSITIVE_BUNDLE_TYPES.has(type),
      conflict_strategies: conflictStrategies
    })),
    security: {
      rejects_contains_secrets: true,
      strips_local_paths: true,
      requires_authenticated_encrypted_session_for_sensitive_bundles: true,
      refuses_untrusted_sensitive_send: true
    }
  };
  validateAdapterDescriptor(descriptor);
  return descriptor;
}

export function validateAdapterDescriptorFile(flags) {
  const descriptorPath = requireFlag(flags, "descriptor");
  const descriptor = loadAdapterDescriptor(descriptorPath);
  return {
    schema: descriptor.schema,
    adapter_id: descriptor.adapter_id,
    bundle_type_count: descriptor.bundle_types.length,
    requested_scopes: descriptor.bridge.requested_scopes,
    runtime_actions: descriptor.runtime.actions.map((entry) => entry.action),
    migration_policy: descriptor.transactions.migration_policy,
    sensitive_bundle_types: descriptor.bundle_types
      .filter((entry) => entry.sensitive)
      .map((entry) => entry.bundle_type)
  };
}

export function loadAdapterDescriptor(descriptorPath) {
  const descriptor = readJson(descriptorPath);
  validateAdapterDescriptor(descriptor);
  return descriptor;
}

function validateAdapterDescriptor(descriptor) {
  if (descriptor.schema !== ADAPTER_DESCRIPTOR_SCHEMA) {
    throw new Error(`unsupported adapter descriptor schema: ${descriptor.schema}`);
  }
  for (const [field, value] of [
    ["adapter_id", descriptor.adapter_id],
    ["display_name", descriptor.display_name],
    ["app_kind", descriptor.app_kind]
  ]) {
    if (typeof value !== "string" || value.trim() === "") {
      throw new Error(`adapter descriptor ${field} is required`);
    }
  }
  validateDescriptorClient(descriptor.client);
  if (!descriptor.bridge || !Array.isArray(descriptor.bridge.requested_scopes)) {
    throw new Error("adapter descriptor bridge.requested_scopes is required");
  }
  for (const scope of descriptor.bridge.requested_scopes) {
    if (!BRIDGE_SCOPE_ALLOWLIST.has(scope)) {
      throw new Error(`unsupported bridge scope in descriptor: ${scope}`);
    }
  }
  if (!Number.isInteger(descriptor.bridge.default_ttl_seconds) || descriptor.bridge.default_ttl_seconds <= 0) {
    throw new Error("adapter descriptor bridge.default_ttl_seconds must be positive");
  }
  validateAdapterRuntimeProfile(descriptor.runtime);
  validateAdapterTransactionPolicy(descriptor.transactions);
  if (!Array.isArray(descriptor.bundle_types) || descriptor.bundle_types.length === 0) {
    throw new Error("adapter descriptor bundle_types is required");
  }
  const seenTypes = new Set();
  for (const entry of descriptor.bundle_types) {
    validateDescriptorBundleType(entry, seenTypes);
  }
  const security = descriptor.security ?? {};
  if (security.rejects_contains_secrets !== true) {
    throw new Error("adapter descriptor must reject contains_secrets bundles");
  }
  if (security.requires_authenticated_encrypted_session_for_sensitive_bundles !== true) {
    throw new Error("adapter descriptor must require authenticated encrypted session for sensitive bundles");
  }
  if (security.refuses_untrusted_sensitive_send !== true) {
    throw new Error("adapter descriptor must refuse untrusted sensitive sends");
  }
  return true;
}

function validateDescriptorClient(client) {
  if (!client || typeof client !== "object") {
    throw new Error("adapter descriptor client is required");
  }
  for (const field of ["client_id", "display_name", "app_kind"]) {
    if (typeof client[field] !== "string" || client[field].trim() === "") {
      throw new Error(`adapter descriptor client.${field} is required`);
    }
  }
}

function validateDescriptorBundleType(entry, seenTypes) {
  const type = requireKnownType(entry.bundle_type);
  if (seenTypes.has(type)) {
    throw new Error(`duplicate adapter descriptor bundle_type: ${type}`);
  }
  seenTypes.add(type);
  if (entry.permission_scope !== TYPE_CONFIG[type].scope) {
    throw new Error(`descriptor permission_scope mismatch for ${type}`);
  }
  if (entry.write_target !== TYPE_CONFIG[type].target) {
    throw new Error(`descriptor write_target mismatch for ${type}`);
  }
  if (entry.can_export !== true && entry.can_import !== true) {
    throw new Error(`descriptor ${type} must support export or import`);
  }
  if (!Array.isArray(entry.conflict_strategies) || entry.conflict_strategies.length === 0) {
    throw new Error(`descriptor ${type} conflict_strategies is required`);
  }
  for (const strategy of entry.conflict_strategies) {
    requireConflictStrategy(strategy);
  }
  if (SENSITIVE_BUNDLE_TYPES.has(type)) {
    if (entry.sensitive !== true || entry.requires_trusted_device !== true) {
      throw new Error(`${type} descriptor must mark sensitive and require trusted device`);
    }
  }
}

function buildAdapterTransactionPolicy(flags) {
  return {
    dry_run_required: true,
    receipt_required: true,
    rollback_supported: true,
    rollback_requires_receipt: true,
    conflict_resolution_required: true,
    migration_policy: flags["migration-policy"] ?? "manual_only"
  };
}

function validateAdapterTransactionPolicy(transactions) {
  if (!transactions || typeof transactions !== "object") {
    throw new Error("adapter descriptor transactions is required");
  }
  for (const field of [
    "dry_run_required",
    "receipt_required",
    "rollback_supported",
    "rollback_requires_receipt",
    "conflict_resolution_required"
  ]) {
    if (transactions[field] !== true) {
      throw new Error(`adapter descriptor transactions.${field} must be true`);
    }
  }
  if (!ADAPTER_MIGRATION_POLICIES.has(transactions.migration_policy)) {
    throw new Error(`unsupported adapter migration_policy: ${transactions.migration_policy}`);
  }
}

function buildAdapterRuntimeProfile(flags) {
  const command = flags["runtime-command"] ?? "generic-adapter";
  const actions = [
    {
      action: "export_bundle",
      command,
      args: [
        "export",
        "--source",
        "{source_dir}",
        "--output",
        "{bundle_output}",
        "--bundle-id",
        "{bundle_id}",
        "--type",
        "{bundle_type}",
        "--name",
        "{display_name}"
      ]
    },
    {
      action: "import_bundle",
      command,
      args: [
        "import-target",
        "--bundle-root",
        "{bundle_root}",
        "--target-root",
        "{target_root}",
        "--type",
        "{bundle_type}",
        "--conflict-strategy",
        "{conflict_strategy}"
      ]
    },
    {
      action: "rollback_import",
      command,
      args: ["rollback-target", "--receipt", "{adapter_receipt}"]
    }
  ];
  return {
    invocation: "argv",
    working_directory: "adapter_root",
    actions
  };
}

function validateAdapterRuntimeProfile(runtime) {
  if (!runtime || typeof runtime !== "object") {
    throw new Error("adapter descriptor runtime is required");
  }
  if (runtime.invocation !== "argv") {
    throw new Error("adapter descriptor runtime.invocation must be argv");
  }
  if (runtime.working_directory !== "adapter_root") {
    throw new Error("adapter descriptor runtime.working_directory must be adapter_root");
  }
  if (!Array.isArray(runtime.actions) || runtime.actions.length === 0) {
    throw new Error("adapter descriptor runtime.actions is required");
  }
  const seenActions = new Set();
  for (const entry of runtime.actions) {
    validateAdapterRuntimeAction(entry, seenActions);
  }
}

function validateAdapterRuntimeAction(entry, seenActions) {
  if (!entry || typeof entry !== "object") {
    throw new Error("adapter descriptor runtime action must be an object");
  }
  if (!ADAPTER_RUNTIME_ACTIONS.has(entry.action)) {
    throw new Error(`unsupported adapter runtime action: ${entry.action}`);
  }
  if (seenActions.has(entry.action)) {
    throw new Error(`duplicate adapter runtime action: ${entry.action}`);
  }
  seenActions.add(entry.action);
  validateRuntimeCommand(entry.command);
  if (!Array.isArray(entry.args)) {
    throw new Error(`adapter runtime ${entry.action} args must be an array`);
  }
  for (const arg of entry.args) {
    if (typeof arg !== "string") {
      throw new Error(`adapter runtime ${entry.action} args must be strings`);
    }
  }
}

function validateRuntimeCommand(command) {
  if (typeof command !== "string" || command.trim() === "") {
    throw new Error("adapter runtime command is required");
  }
  if (command.includes("/") || command.includes("\\") || command.startsWith(".") || command.includes(" ")) {
    throw new Error("adapter runtime command must be a command name, not a path or shell string");
  }
  if (UNSAFE_RUNTIME_COMMANDS.has(command.toLowerCase())) {
    throw new Error("adapter runtime command must not be a shell");
  }
}

export function requireDescriptorBundleType(descriptor, bundleType, capability) {
  if (!descriptor) return null;
  const entry = descriptor.bundle_types.find((item) => item.bundle_type === bundleType);
  if (!entry) {
    throw new Error(`descriptor does not declare bundle type: ${bundleType}`);
  }
  if (capability === "export" && entry.can_export !== true) {
    throw new Error(`descriptor does not allow exporting ${bundleType}`);
  }
  if (capability === "import" && entry.can_import !== true) {
    throw new Error(`descriptor does not allow importing ${bundleType}`);
  }
  return entry;
}

export function requireDescriptorConflictStrategy(entry, strategy) {
  if (!entry) return strategy;
  if (!entry.conflict_strategies.includes(strategy)) {
    throw new Error(`descriptor does not allow ${strategy} imports for ${entry.bundle_type}`);
  }
  return strategy;
}
