#!/usr/bin/env node
import { buildAdapterContract } from "./lib/contract.mjs";
import { buildAdapterDescriptor, validateAdapterDescriptorFile } from "./lib/descriptor.mjs";
import { diagnose } from "./lib/diagnose.mjs";
import { exportBundle } from "./lib/export.mjs";
import { importBundleIntoAdapterTarget, rollbackAdapterTargetImport } from "./lib/import.mjs";
import { buildRequest, postRequest } from "./lib/requests.mjs";
import { buildAppManifest, buildResourcePlan, validateAppManifestFile } from "./lib/resources.mjs";
import {
  actionStateFromResultsResponse,
  eventStateFromEventsResponse,
  nextCursorFromResponse,
  receiptStateFromDetailResponse,
  retryStateFromMutationResponse
} from "./lib/results.mjs";
import { buildWorkflow } from "./lib/workflow.mjs";

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "diagnose") {
    const result = await diagnose(args);
    printJson(result);
    if (result.status !== "authorized") process.exitCode = 1;
    return;
  }
  if (command === "export") {
    printJson(exportBundle(parseFlags(args)));
    return;
  }
  if (command === "import-target") {
    printJson(importBundleIntoAdapterTarget(parseFlags(args)));
    return;
  }
  if (command === "rollback-target") {
    printJson(rollbackAdapterTargetImport(parseFlags(args)));
    return;
  }
  if (command === "request") {
    const [kind, ...rest] = args;
    printJson(buildRequest(kind, parseFlags(rest)));
    return;
  }
  if (command === "descriptor") {
    printJson(buildAdapterDescriptor(parseFlags(args)));
    return;
  }
  if (command === "validate-descriptor") {
    printJson(validateAdapterDescriptorFile(parseFlags(args)));
    return;
  }
  if (command === "app-manifest") {
    printJson(buildAppManifest(parseFlags(args)));
    return;
  }
  if (command === "validate-app-manifest") {
    printJson(validateAppManifestFile(parseFlags(args)));
    return;
  }
  if (command === "resource-plan") {
    printJson(buildResourcePlan(parseFlags(args)));
    return;
  }
  if (command === "contract") {
    printJson(buildAdapterContract());
    return;
  }
  if (command === "workflow") {
    printJson(buildWorkflow(parseFlags(args)));
    return;
  }
  if (command === "post") {
    const [kind, ...rest] = args;
    await postRequest(kind, parseFlags(rest));
    return;
  }
  if (command === "cursor") {
    printJson(nextCursorFromResponse(parseFlags(args)));
    return;
  }
  if (command === "event-state") {
    printJson(eventStateFromEventsResponse(parseFlags(args)));
    return;
  }
  if (command === "action-state") {
    printJson(actionStateFromResultsResponse(parseFlags(args)));
    return;
  }
  if (command === "retry-state") {
    printJson(retryStateFromMutationResponse(parseFlags(args)));
    return;
  }
  if (command === "receipt-state") {
    printJson(receiptStateFromDetailResponse(parseFlags(args)));
    return;
  }
  usage();
  process.exit(command ? 1 : 0);
}

function parseFlags(args) {
  const flags = {};
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (!token.startsWith("--")) {
      throw new Error(`unexpected argument: ${token}`);
    }
    const key = token.slice(2);
    const next = args[index + 1];
    const value = !next || next.startsWith("--") ? "true" : args[++index];
    if (flags[key] === undefined) {
      flags[key] = value;
    } else if (Array.isArray(flags[key])) {
      flags[key].push(value);
    } else {
      flags[key] = [flags[key], value];
    }
  }
  return flags;
}

function printJson(value) {
  console.log(JSON.stringify(value, null, 2));
}

function usage() {
  console.log(`Usage:
  node generic-adapter.mjs export --source DIR --output DIR --bundle-id ID --type session --name NAME
  node generic-adapter.mjs import-target --bundle-root DIR --target-root DIR --type session --conflict-strategy reject
  node generic-adapter.mjs import-target --bundle-root DIR --target-root DIR --type session --conflict-strategy reject --dry-run true
  node generic-adapter.mjs rollback-target --receipt PATH
  node generic-adapter.mjs diagnose --port PORT
  node generic-adapter.mjs request auth
  node generic-adapter.mjs request send --bundle-root DIR --target-device-id ID --type workspace
  node generic-adapter.mjs request detail --staged-bundle-id ID
  node generic-adapter.mjs request import --staged-bundle-id ID --type session --conflict-strategy reject
  node generic-adapter.mjs request rollback --bundle-id ID
  node generic-adapter.mjs request events --timeout-ms 15000
  node generic-adapter.mjs request results --action-request-id ACTION_REQUEST_ID
  node generic-adapter.mjs descriptor --type session --type workspace --capability both --conflict-strategy reject
  node generic-adapter.mjs validate-descriptor --descriptor adapter.json
  node generic-adapter.mjs app-manifest --descriptor adapter.json --app-id generic.app --name "Generic App"
  node generic-adapter.mjs validate-app-manifest --manifest app-manifest.json --descriptor adapter.json
  node generic-adapter.mjs resource-plan --manifest app-manifest.json --resource-id workspace.default --action export --bundle-id ID
  node generic-adapter.mjs contract
  node generic-adapter.mjs workflow --mode roundtrip --bundle-root DIR --target-device-id ID --staged-bundle-id ID --type workspace --conflict-strategy rename
  node generic-adapter.mjs workflow --mode full-loop --source DIR --output DIR --bundle-id ID --name NAME --target-device-id ID --staged-bundle-id ID --type workspace --conflict-strategy rename
  node generic-adapter.mjs workflow --mode full-loop --app-manifest app-manifest.json --resource-id workspace.default --source DIR --output DIR --bundle-id ID --name NAME --target-device-id ID --staged-bundle-id ID
  node generic-adapter.mjs workflow --mode rollback --bundle-id ID
  node generic-adapter.mjs cursor --response bridge-events-response.json
  node generic-adapter.mjs event-state --response bridge-events-response.json --action-request-id ACTION_REQUEST_ID
  node generic-adapter.mjs action-state --response bridge-results-response.json --action-request-id ACTION_REQUEST_ID
  node generic-adapter.mjs retry-state --response bridge-mutation-response.json --action-request-id ACTION_REQUEST_ID
  node generic-adapter.mjs receipt-state --response bridge-detail-response.json --bundle-id ID
  node generic-adapter.mjs post send --port 47321 --bundle-root DIR --target-device-id ID --type workspace`);
}
