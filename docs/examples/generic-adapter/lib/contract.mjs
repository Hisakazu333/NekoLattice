export const BUNDLE_SCHEMA = "nekolink.bundle.v1";
export const CHECKSUM_ALGORITHM = "sha256";
export const CLIENT = {
  client_id: "generic.adapter.sample",
  display_name: "Generic Adapter Sample",
  app_kind: "generic"
};

export const TYPE_CONFIG = {
  skill: { scope: "skill.install", target: "adapter.skill" },
  session: { scope: "session.import", target: "adapter.session" },
  workspace: { scope: "workspace.import", target: "adapter.workspace" },
  agent_profile: { scope: "agent_profile.import", target: "adapter.agent_profile" },
  config_snapshot: { scope: "config.import", target: "adapter.config" }
};
export const SENSITIVE_BUNDLE_TYPES = new Set(["skill", "session", "workspace", "agent_profile"]);
export const ADAPTER_DESCRIPTOR_SCHEMA = "nekolink.adapter.v1";
export const APP_MANIFEST_SCHEMA = "nekolink.adapter.app_manifest.v1";
export const BRIDGE_SCOPE_ALLOWLIST = new Set([
  "bundle.read",
  "bundle.send",
  "bundle.import.request",
  "transfer.status.read"
]);
export const DEFAULT_BRIDGE_SCOPES = ["bundle.read"];
export const FULL_LOOP_BRIDGE_SCOPES = [
  "bundle.read",
  "bundle.send",
  "bundle.import.request",
  "transfer.status.read"
];
export const ADAPTER_RUNTIME_ACTIONS = new Set(["export_bundle", "import_bundle", "rollback_import"]);
export const UNSAFE_RUNTIME_COMMANDS = new Set(["sh", "bash", "zsh", "cmd", "cmd.exe", "powershell", "powershell.exe", "pwsh", "pwsh.exe"]);
export const ADAPTER_MIGRATION_POLICIES = new Set(["manual_only", "adapter_managed"]);
export const APP_RESOURCE_DIRECTIONS = new Set(["export", "import", "both"]);
const IMPORT_PLAN_STATES = ["would_import", "would_conflict", "would_skip", "cannot_import"];
const ACTION_LIFECYCLE_STATUSES = ["queued", "running", "succeeded", "failed", "conflict", "cancelled"];
const ACTION_STATE_STATES = ["missing", "pending", "running", "result"];
const RECEIPT_STATE_STATES = [
  "missing",
  "ready_to_import",
  "import_conflict",
  "imported_can_rollback",
  "imported_no_rollback",
  "rolled_back",
  "save_only",
  "not_imported"
];
const ROLLBACK_BLOCKING_REASONS = [
  "destination_missing", "imported_file_missing", "already_rolled_back",
  "imported_file_modified", "imported_file_unverified", "receipt_unverified",
  "no_imported_files", "import_changed"
];

export function buildAdapterContract() {
  return {
    schema: "generic.adapter.contract.v1",
    bridge_actions: ["bundle.send", "bundle.import", "bundle.rollback"],
    import_plan_states: IMPORT_PLAN_STATES,
    action_lifecycle_statuses: ACTION_LIFECYCLE_STATUSES,
    action_state_states: ACTION_STATE_STATES,
    receipt_state_states: RECEIPT_STATE_STATES,
    rollback_blocking_reasons: ROLLBACK_BLOCKING_REASONS,
    action_result_rule: "Use lifecycle_status for control flow when present; status is the raw bridge result.",
    sensitive_bundle_types: Array.from(SENSITIVE_BUNDLE_TYPES),
    sensitive_bundle_policy: "skill, session, workspace, and agent_profile require a trusted authenticated encrypted target."
  };
}
