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
  assert.match(pane, /items=\{policies\} value=\{policy\} disabled=\{busy \|\| !ctx.snapshot\}/);
  assert.match(pane, /onChange=\{\(next\) => void ctx\.updateReceivePolicy\(next\)\}/);
  assert.match(pane, /\["always_ask", t\("每次问我"\)/, "a blocked policy must offer a way back");
  assert.match(pane, /\["auto_accept_trusted", t\("直接收下"\)/);
  assert.match(pane, /\["block_all", t\("一律拒收"\)/);
  assert.match(stylesSource, /\.seg\s*\{[^}]*display: inline-flex/);
});

test("pending actions and bundles carry distinct allow/deny semantics", () => {
  assert.match(decideSource, /respondLocalBridgePendingAction\(action, false\)\}>\{t\("拒绝"\)\}/);
  assert.match(decideSource, /respondLocalBridgePendingAction\(action, true\)\}>\{t\("允许"\)\}/);
  assert.match(decideSource, /bundle\.can_import_now \? "reject" : rename \? "rename" : null/);
  assert.match(decideSource, /importCurrentStagedBundle\(bundle, primary\)/);
  assert.match(decideSource, /importCurrentStagedBundle\(bundle, "skip_conflicts"\)/);
  assert.match(decideSource, /<ConfirmRow[\s\S]*?deleteCurrentStagedBundle\(bundle\)/);
  assert.match(decideSource, /deleteCurrentStagedBundle\(bundle\)/);
  assert.match(bundlesSource, /rollbackCurrentBundle\(bundle\)/);
  assert.match(bundlesSource, /nextAction === "request_rollback"/);
});

test("device page and draft share the bundle editor, retaining both attach and send", () => {
  assert.match(composerSource, /async function createManualBundleForSend\(\)/);
  assert.doesNotMatch(composerSource, /createManualBundleForSend[\s\S]*?applyPickedPaths\(\[bundle/);
  const draft = read("../src/shell/DropPicker.tsx");
  assert.match(bundleSendSource, /const bundle = await composer\.createManualBundleForSend\(\)/);
  assert.match(bundleSendSource, /if \(send && onSend\) onSend\(bundle, confirmedAt\);\s*else composer\.appendBundle\(bundle\)/);
  assert.match(composerSource, /source_app: fields\.sourceApp\.trim\(\)/);
  assert.match(composerSource, /append\(\[item\.staging_path\]\)/);
  assert.match(draft, /<BundleSendCard.*onSend=\{direct \? submit : undefined\}/);
  assert.match(draft, /paths: \[packed\.staging_path\]/);
  assert.match(bundleSendSource, /chooseManualBundleSourceDir/);
  assert.match(bundleSendSource, /资料包/);
  assert.match(sendColumnSource, /composer\.open\(\{ recipient, bundle: emptyBundle\(\) \}\)/);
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
  const approval = readFileSync(new URL("../src/pages/tasks/DecideCards.tsx", import.meta.url), "utf8");
  assert.match(approval, /const \[code, setCode\] = useState\(""\)/);
  assert.match(approval, /request\.scopes/);
  assert.match(approval, /request\.client_id/);
  assert.match(approval, /request\.expires_at_ms/);
  assert.match(bridgeSource, /"decline_local_bridge_authorization"/);
  assert.match(bridgeSource, /invokeCommand<LocalBridgeAuthorizationDto>\("confirm_local_bridge_authorization"/);
  assert.match(accessSource, /runLocalBridgeSelfCheck/);
  assert.match(appCardSource, /revokeLocalBridgeAuthorization/);
  assert.match(accessSource, /pruneLocalBridgeAuthorizations/);
  assert.match(accessSource, /<BridgeAuthCard key=\{asking\.decision_id\}/);
  assert.match(approval, /confirmLocalBridgeAuthorization\(request\.decision_id,/);
});

test("a wrong code stays with its prompt and is cleared when the user edits it", () => {
  // Both access and activity render this card. A toast would outlive the prompt on retry.
  const card = decideSource.slice(decideSource.indexOf("export function BridgeAuthCard"), decideSource.indexOf("const ACTION_LABEL"));
  assert.match(bridgeSource, /message === "授权码不匹配"\) return "code_mismatch"[\s\S]*?setError\(message\)/);
  assert.match(card, /result !== "code_mismatch".*field\.value !== code/);
  assert.match(card, /aria-invalid=\{mismatch \|\| undefined\} aria-describedby=\{mismatch \? errorId : undefined\}/);
  assert.match(card, /mismatch && <span id=\{errorId\}[^>]*role="alert".*授权码不匹配/);
  assert.match(card, /onChange=.*setMismatch\(false\)/);
  assert.match(card, /!mismatch.*test\(normalized\)/);
});
