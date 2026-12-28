import { join } from "node:path";
import { CLIENT, DEFAULT_BRIDGE_SCOPES, FULL_LOOP_BRIDGE_SCOPES } from "./contract.mjs";
import { loadAdapterDescriptor } from "./descriptor.mjs";
import { buildRequest } from "./requests.mjs";
import { workflowResourceContext } from "./resources.mjs";
import { requireConflictStrategy, requireFlag, requireKnownType, toArray } from "./shared.mjs";

export function buildWorkflow(flags) {
  const mode = flags.mode ?? "send";
  const descriptor = flags.descriptor ? loadAdapterDescriptor(flags.descriptor) : null;
  const workflowResource = workflowResourceContext(flags, descriptor);
  const workflowType = workflowResource?.resource.bundle_type ?? requireKnownType(requireFlag(flags, "type"));
  const steps = [];
  const sendRequestId = flags["send-request-id"] ?? "adapter-send-001";
  const importRequestId = flags["import-request-id"] ?? "adapter-import-001";
  const rollbackRequestId = flags["rollback-request-id"] ?? "adapter-rollback-001";
  if (mode === "full-loop") {
    const bundleRoot = flags["bundle-root"] ?? join(requireFlag(flags, "output"), requireFlag(flags, "bundle-id"));
    return {
      client: CLIENT,
      mode,
      resource_plan: workflowResource?.plan ?? null,
      steps: [
        {
          step: "export",
          command: buildExportCommand({ ...flags, type: workflowType }),
          produces: { bundle_root: bundleRoot }
        },
        {
          step: "authorize",
          request: buildRequest("auth", {
            descriptor: flags.descriptor,
            scope: descriptor ? undefined : FULL_LOOP_BRIDGE_SCOPES,
            reason: flags.reason ?? "Send and import user-selected bundles"
          })
        },
        {
          step: "send",
          request: buildRequest("send", {
            "request-id": sendRequestId,
            descriptor: flags.descriptor,
            "bundle-root": bundleRoot,
            "target-device-id": requireFlag(flags, "target-device-id"),
            type: workflowType,
            "require-trusted-device": "true"
          })
        },
        {
          step: "observe_send",
          request: buildRequest("events", {
            "after-event-id": flags["after-event-id"] ?? null,
            limit: flags.limit ?? 20,
            "timeout-ms": flags["timeout-ms"] ?? 15000
          })
        },
        {
          step: "send_action_state",
          request: buildRequest("results", {
            "action-request-id": sendRequestId,
            "after-claimed-at-ms": flags["after-claimed-at-ms"] ?? null,
            limit: flags.limit ?? 20
          })
        },
        {
          step: "inspect_received_bundle",
          request: buildRequest("detail", {
            "staged-bundle-id": requireFlag(flags, "staged-bundle-id")
          })
        },
        {
          step: "import",
          request: buildRequest("import", {
            "request-id": importRequestId,
            descriptor: flags.descriptor,
            "staged-bundle-id": requireFlag(flags, "staged-bundle-id"),
            type: workflowType,
            "conflict-strategy": flags["conflict-strategy"] ?? "reject"
          })
        },
        {
          step: "observe_import",
          request: buildRequest("events", {
            "after-event-id": flags["after-event-id"] ?? null,
            limit: flags.limit ?? 20,
            "timeout-ms": flags["timeout-ms"] ?? 15000
          })
        },
        {
          step: "import_action_state",
          request: buildRequest("results", {
            "action-request-id": importRequestId,
            "after-claimed-at-ms": flags["after-claimed-at-ms"] ?? null,
            limit: flags.limit ?? 20
          })
        },
        {
          step: "query_import_receipt",
          request: buildRequest("detail", {
            "staged-bundle-id": requireFlag(flags, "staged-bundle-id")
          })
        },
        {
          step: "receipt_state",
          command: buildReceiptStateCommand(flags)
        },
        ...(flags["target-root"] ? [
          {
            step: "adapter_import_dry_run",
            command: buildAdapterImportTargetCommand({ ...flags, type: workflowType, "bundle-root": bundleRoot, "dry-run": "true" })
          },
          {
            step: "adapter_import_confirm",
            requires: "user_or_app_confirmation_after_adapter_import_dry_run",
            accepts_plan_states: ["would_import", "would_skip"]
          },
          {
            step: "adapter_import_target",
            command: buildAdapterImportTargetCommand({ ...flags, type: workflowType, "bundle-root": bundleRoot })
          }
        ] : []),
        {
          step: "rollback",
          request: buildRequest("rollback", {
            "request-id": rollbackRequestId,
            "bundle-id": requireFlag(flags, "staged-bundle-id")
          })
        },
        {
          step: "observe_rollback",
          request: buildRequest("events", {
            "after-event-id": flags["after-event-id"] ?? null,
            limit: flags.limit ?? 20,
            "timeout-ms": flags["timeout-ms"] ?? 15000
          })
        },
        {
          step: "rollback_action_state",
          request: buildRequest("results", {
            "action-request-id": rollbackRequestId,
            "after-claimed-at-ms": flags["after-claimed-at-ms"] ?? null,
            limit: flags.limit ?? 20
          })
        },
        {
          step: "query_after_rollback",
          request: buildRequest("detail", {
            "staged-bundle-id": requireFlag(flags, "staged-bundle-id")
          })
        },
        {
          step: "rollback_receipt_state",
          command: buildReceiptStateCommand(flags)
        },
        ...(flags["adapter-receipt"] ? [
          {
            step: "adapter_rollback_target",
            command: buildAdapterRollbackTargetCommand(flags)
          }
        ] : [])
      ],
      notes: [
        "Run export on the sending device.",
        "POST bridge requests on the device that owns that phase.",
        "After each action request, observe action.updated events, then query actions.results with the same action_request_id.",
        "If a local bridge POST times out before a final result, retry the same action kind with the same request_id; do not mint a new request_id for the same user action.",
        "After import or rollback, query bundle.detail and derive receipt state from has_import_receipt, can_request_rollback, rollback_file_count, rolled_back_file_count, and rollback_blocking_reason.",
        "Treat queued as pending, running as in-progress, and succeeded / failed / conflict / cancelled as final results.",
        "Sensitive bundle types require trusted authenticated targets; this sample refuses --require-trusted-device false for skill, session, workspace, and agent_profile.",
        "Keep events_next_after_id between observe calls; reset to null when events_cursor_state is missing.",
        "If resource_plan is present, use it as the app-level mapping from logical resource to runtime action and bridge scope.",
        "NekoLattice rollback only removes files imported into NekoLattice's local import area.",
        "adapter_import_dry_run must return would_import, would_conflict, would_skip, or cannot_import before an app writes data.",
        "adapter_import_confirm is an app-owned confirmation step between dry-run and import-target.",
        "adapter_import_target and adapter_rollback_target are application-owned steps; they require an app-selected target root or adapter receipt and do not run inside NekoLattice."
      ]
    };
  }
  steps.push({
    step: "authorize",
    request: buildRequest("auth", {
      descriptor: flags.descriptor,
      scope: descriptor ? undefined : scopesForWorkflowMode(mode),
      reason: flags.reason ?? "Send and import user-selected bundles"
    })
  });
  if (mode === "send" || mode === "roundtrip") {
    steps.push({
      step: "send",
      request: buildRequest("send", {
        "request-id": sendRequestId,
        descriptor: flags.descriptor,
        "bundle-root": requireFlag(flags, "bundle-root"),
        "target-device-id": requireFlag(flags, "target-device-id"),
        type: workflowType,
        "require-trusted-device": flags["require-trusted-device"]
      })
    });
  }
  steps.push({
    step: "observe",
    request: buildRequest("events", {
      "after-event-id": flags["after-event-id"] ?? null,
      limit: flags.limit ?? 20,
      "timeout-ms": flags["timeout-ms"] ?? 15000
    })
  });
  if (mode === "import" || mode === "roundtrip") {
    steps.push({
      step: "inspect",
      request: buildRequest("detail", {
        "staged-bundle-id": requireFlag(flags, "staged-bundle-id")
      })
    });
    steps.push({
      step: "import",
      request: buildRequest("import", {
        "request-id": importRequestId,
        descriptor: flags.descriptor,
        "staged-bundle-id": requireFlag(flags, "staged-bundle-id"),
        type: workflowType,
        "conflict-strategy": flags["conflict-strategy"] ?? "reject"
      })
    });
    steps.push({
      step: "inspect_after_import",
      request: buildRequest("detail", {
        "staged-bundle-id": requireFlag(flags, "staged-bundle-id")
      })
    });
  }
  if (mode === "rollback") {
    steps.push({
      step: "inspect_before_rollback",
      request: buildRequest("detail", {
        "staged-bundle-id": requireFlag(flags, "bundle-id")
      })
    });
    steps.push({
      step: "rollback",
      request: buildRequest("rollback", {
        "request-id": rollbackRequestId,
        "bundle-id": requireFlag(flags, "bundle-id")
      })
    });
  }
  const resultActionRequestId =
    mode === "rollback"
      ? rollbackRequestId
      : mode === "import" || mode === "roundtrip"
        ? importRequestId
        : mode === "send"
          ? sendRequestId
          : null;
  steps.push({
    step: "results",
    request: buildRequest("results", {
      "action-request-id": resultActionRequestId,
      "after-claimed-at-ms": flags["after-claimed-at-ms"] ?? null,
      limit: flags.limit ?? 20
    })
  });

  return {
    client: CLIENT,
    mode,
    resource_plan: workflowResource?.plan ?? null,
    steps
  };
}

function scopesForWorkflowMode(mode) {
  if (mode === "send") {
    return ["bundle.send", "transfer.status.read"];
  }
  if (mode === "import") {
    return ["bundle.read", "bundle.import.request"];
  }
  if (mode === "rollback") {
    return ["bundle.read", "bundle.import.request"];
  }
  if (mode === "roundtrip") {
    return FULL_LOOP_BRIDGE_SCOPES;
  }
  return DEFAULT_BRIDGE_SCOPES;
}

function buildExportCommand(flags) {
  const command = [
    "node",
    "docs/examples/generic-adapter/generic-adapter.mjs",
    "export",
    "--source",
    requireFlag(flags, "source"),
    "--output",
    requireFlag(flags, "output"),
    "--bundle-id",
    requireFlag(flags, "bundle-id"),
    "--type",
    requireKnownType(requireFlag(flags, "type")),
    "--name",
    requireFlag(flags, "name")
  ];
  if (flags["source-app"]) {
    command.push("--source-app", flags["source-app"]);
  }
  for (const field of toArray(flags["strip-field"])) {
    command.push("--strip-field", field);
  }
  if (flags["contains-secrets"] !== undefined) {
    command.push("--contains-secrets", flags["contains-secrets"]);
  }
  return command;
}

function buildReceiptStateCommand(flags) {
  return [
    "node",
    "docs/examples/generic-adapter/generic-adapter.mjs",
    "receipt-state",
    "--response",
    flags["detail-response"] ?? "bridge-detail-response.json",
    "--bundle-id",
    requireFlag(flags, "staged-bundle-id")
  ];
}

function buildAdapterImportTargetCommand(flags) {
  const command = [
    "node",
    "docs/examples/generic-adapter/generic-adapter.mjs",
    "import-target",
    "--bundle-root",
    requireFlag(flags, "bundle-root"),
    "--target-root",
    requireFlag(flags, "target-root"),
    "--type",
    requireKnownType(requireFlag(flags, "type")),
    "--conflict-strategy",
    requireConflictStrategy(flags["conflict-strategy"] ?? "reject")
  ];
  if (flags["dry-run"] === "true") {
    command.push("--dry-run", "true");
  }
  return command;
}

function buildAdapterRollbackTargetCommand(flags) {
  return [
    "node",
    "docs/examples/generic-adapter/generic-adapter.mjs",
    "rollback-target",
    "--receipt",
    requireFlag(flags, "adapter-receipt")
  ];
}
