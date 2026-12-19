import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const decideSource = read("../src/pages/tasks/DecideCards.tsx");
const bundlesSource = read("../src/prefs/BundlesGroup.tsx");
const sidebarSource = read("../src/shell/Sidebar.tsx");
const transferPaneSource = read("../src/prefs/GeneralPanes.tsx");
const bundleSendSource = read("../src/pages/device/BundleSend.tsx");
const sendColumnSource = read("../src/pages/device/SendColumn.tsx");
const accessSource = read("../src/pages/AccessPage.tsx");
const appCardSource = read("../src/pages/access/AppCard.tsx");
const composerSource = read("../src/context/composer.ts");
const bridgeSource = read("../src/context/bridge.ts");
const stylesSource = read("../src/styles/lattice/pages.css");
const helpersSource = read("../src/context/helpers.ts");

test("receive policy offers every supported policy in the transfer pane", async () => {
  const { normalizeReceivePolicy } = await import("../src/context/helpers.ts");
  const pane = transferPaneSource.match(/export function TransferPane[\s\S]*?\n}\n/)?.[0];
  assert.ok(pane, "the transfer pane should exist");
  const policies = new Set([...pane.matchAll(/"(always_ask|auto_accept_trusted|block_all)"/g)].map((match) => match[1]));
  assert.deepEqual([...policies].sort(), ["always_ask", "auto_accept_trusted", "block_all"]);
  for (const policy of policies) assert.equal(normalizeReceivePolicy(policy), policy);
  assert.match(pane, /ctx\.updateReceivePolicy\(next === "auto" \? "auto_accept_trusted" : "always_ask"\)/);
  assert.match(pane, /ctx\.updateReceivePolicy\(next \? "block_all" : "always_ask"\)/);
  assert.match(pane, /t\("恢复收件"\)/, "a blocked policy must offer a way back");
  assert.match(stylesSource, /\.seg\s*\{[^}]*display: inline-flex/);
});

test("pending actions and bundles carry distinct allow/deny semantics", () => {
  assert.match(decideSource, /respondLocalBridgePendingAction\(action, false\)\}>\{t\("拒绝"\)\}/);
  assert.match(decideSource, /respondLocalBridgePendingAction\(action, true\)\}>\{t\("允许"\)\}/);
  assert.match(decideSource, /importCurrentStagedBundle\(bundle, strategy\)/);
  assert.match(decideSource, /deleteCurrentStagedBundle\(bundle\)/);
  assert.match(bundlesSource, /rollbackCurrentBundle\(bundle\)/);
  assert.match(bundlesSource, /nextAction === "request_rollback"/);
});

test("device page owns manual bundle creation instead of a separate bundle page", () => {
  assert.match(composerSource, /async function createManualBundleForSend\(\)/);
  assert.doesNotMatch(composerSource, /createManualBundleForSend[\s\S]*?applyPickedPaths\(\[bundle/);
  assert.match(bundleSendSource, /const bundle = await ctx\.createManualBundleForSend\(\)/);
  assert.match(bundleSendSource, /ctx\.sendDroppedPathsTo\(target, \[bundle\.staging_path\]\)/);
  assert.match(bundleSendSource, /chooseManualBundleSourceDir/);
  assert.match(bundleSendSource, /资料包/);
  assert.match(sendColumnSource, /<BundleSendCard/);
  assert.match(sendColumnSource, /打包成资料包发送…/);
});

test("bundle and integration are not top-level navigation destinations", () => {
  const modeBlock = helpersSource.match(/type ComposerMode =[\s\S]+?;/);
  assert.ok(modeBlock, "ComposerMode should exist");
  assert.doesNotMatch(modeBlock[0], /"bundles"/);
  assert.doesNotMatch(modeBlock[0], /"integrations"/);
  const destinations = [...sidebarSource.matchAll(/item\(\s*"([^"]+)"/g)].map((match) => match[1]);
  assert.ok(destinations.includes("access"), "AI 与应用 should be a sidebar destination");
  assert.ok(!destinations.includes("bundles"));
  assert.ok(!destinations.includes("integrations"));
});

test("local bridge surface stays wired through the context", () => {
  assert.match(bridgeSource, /const \[localBridgeStatus, setLocalBridgeStatus\]/);
  assert.match(bridgeSource, /invokeCommand<LocalBridgeRuntimeStatusDto>\("get_local_bridge_runtime_status"/);
  assert.match(bridgeSource, /invokeCommand<LocalBridgeAuthorizationListDto>\("list_local_bridge_authorizations"/);
  assert.match(bridgeSource, /"revoke_local_bridge_authorization"/);
  assert.match(bridgeSource, /invokeCommand<LocalBridgeAuthorizationListDto>\("prune_local_bridge_authorizations"/);
  assert.match(bridgeSource, /const \[localBridgeAuthorizationCode, setLocalBridgeAuthorizationCode\]/);
  assert.match(bridgeSource, /invokeCommand<LocalBridgeAuthorizationDto>\("confirm_local_bridge_authorization"/);
  assert.match(accessSource, /runLocalBridgeSelfCheck/);
  assert.match(appCardSource, /revokeLocalBridgeAuthorization/);
  assert.match(accessSource, /pruneLocalBridgeAuthorizations/);
  assert.match(accessSource, /confirmLocalBridgeAuthorization/);
});
