import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCopyMonitor } from "../src/context/copyMonitor.ts";
import { copyControls, copyPercent, copyPhase, liveCopy } from "../src/pages/workspace/copy.ts";
import { grantDeadline, clockLeft } from "../src/shell/timeLeft.ts";
import { createShareStore } from "../src/shell/shareProbe.ts";
import { fingerprintDisplay } from "../src/ui/fingerprintFormat.ts";

const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { resolve, reject, promise };
}

const row = { id: "job", phase: "transfer", state: "running", bytes: 300, total: 1000 };

test("returning to activity uses the latest host snapshot even if a pre-picker read arrives late", async (t) => {
  const reads = [];
  const store = createCopyMonitor(() => {
    const value = deferred();
    reads.push(value);
    return value.promise;
  });
  t.after(store.connect());
  const old = reads[0];
  const host = deferred();
  const running = store.start(row.id, () => host.promise);
  assert.equal(store.picking(), true);
  assert.strictEqual(await store.start("duplicate", () => assert.fail("second picker")), null);
  assert.equal(reads.length, 1);
  old.resolve([]);
  await tick();
  assert.equal(reads.length, 2);
  reads[1].resolve([row]);
  await tick();
  assert.deepEqual(store.get(), [row]);
  assert.equal(store.picking(), false);
  let updates = 0;
  const leaveWorkspace = store.subscribe(() => updates++);
  leaveWorkspace();
  store.refresh();
  reads[2].resolve([{ ...row, state: "paused" }]);
  await tick();
  assert.equal(updates, 0);
  assert.equal(store.get()[0].state, "paused");
  store.refresh();
  host.resolve("photo.png");
  assert.equal(await running, "photo.png");
  reads[3].resolve([row]);
  await tick();
  assert.equal(store.get()[0].state, "paused", "stale snapshot never restarts the animation");
  reads[4].resolve([{ ...row, state: "completed" }]);
  await tick();
  assert.equal(store.get()[0].state, "completed");
});

test("picker cancellation, unmount, IPC outage and reconnect leave other workers intact", async (t) => {
  let offline = false;
  const store = createCopyMonitor(async () => {
    if (offline) throw new Error("temporarily offline");
    return [row];
  });
  const stop = store.connect();
  await tick();
  assert.equal(await store.start("second", async () => null), null);
  assert.equal(store.picking(), false);
  assert.equal(await store.start(row.id, () => assert.fail("reused a running id")), null);
  offline = true;
  store.refresh();
  await tick();
  assert.deepEqual(store.get(), [row]);
  stop();
  assert.equal(store.picking(), false);
  await assert.rejects(store.start("new", async () => { throw new Error("cancelled"); }), /cancelled/);
  offline = false;
  t.after(store.connect());
  await tick();
  assert.equal(store.picking(), false);
  assert.deepEqual(store.get(), [row]);
});

test("task actions track host state and never promise cancellation after atomic publication", () => {
  for (const [state, actions] of [
    ["running", ["pause", "cancel"]], ["reconnecting", ["resume", "pause", "cancel"]],
    ["paused", ["resume", "cancel"]], ["cancelling", []], ["completed", ["dismiss"]],
    ["failed", ["dismiss"]], ["cancelled", ["dismiss"]]
  ]) {
    assert.deepEqual(copyControls({ ...row, state }), actions);
    assert.equal(liveCopy({ ...row, state }), !actions.includes("dismiss"));
  }
  assert.deepEqual(copyControls({ ...row, phase: "pick" }), []);
  assert.deepEqual(copyControls({ ...row, phase: "publish" }), []);
  assert.deepEqual(copyControls({ ...row, phase: "publish", state: "reconnecting" }), ["resume"]);
  assert.equal(copyPhase({ ...row, state: "reconnecting" }), "连接断了，正在重试…");
  assert.equal(copyPercent({ ...row, phase: "publish", state: "failed" }), 99);
  assert.equal(copyPercent({ ...row, bytes: 0, total: 0, state: "completed" }), 100);
});

test("deadline follows the grantor's clock and old peers never acquire a made-up lifetime", async () => {
  assert.equal(clockLeft(3600000, 0), "01:00:00");
  assert.equal(clockLeft(59001, 0), "01:00");
  assert.equal(clockLeft(3000, 2999), "00:01");
  assert.equal(clockLeft(2, 100), "00:00");
  const grant = { expires_at_ms: 88000, server_time_ms: 80000 };
  assert.equal(grantDeadline(grant, 250), 8250);
  assert.equal(grantDeadline({ expires_at_ms: 40 }, 20), 40);
  assert.equal(grantDeadline({}), null);
  assert.equal(grantDeadline({ ...grant, expires_at_ms: Number.MAX_SAFE_INTEGER }), 0);
  assert.equal(grantDeadline({ ...grant, server_time_ms: 90000 }), 0);
  assert.equal(grantDeadline({ ...grant, server_time_ms: 0 }), 0);
  const incoming = { kind: "granted", root_label: "Folder", level: "read", grant_id: "g" };
  const shares = createShareStore(async () => incoming);
  shares.setOnline(["a"]);
  await shares.probe("a");
  assert.equal(shares.get().a.end, null);
  assert.equal(shares.get().a.lifetime, undefined);
  incoming.lifetime = "hour";
  await shares.probe("a");
  assert.equal(shares.get().a.phase, "locked");
  Object.assign(incoming, grant);
  await shares.probe("a");
  const {end} = shares.get().a;
  shares.expire(end - 1);
  assert.equal(shares.get().a.phase, "open");
  shares.expire(end);
  assert.equal(shares.get().a.phase, "locked");
});

test("the algorithm is never counted as digest digits and matching short codes do not imply equality", () => {
  const hex = "ab01fc327654dcba".repeat(4);
  const first = fingerprintDisplay("sha256:" + hex);
  const other = fingerprintDisplay("ab01" + "9".repeat(56) + "dcba");
  assert.equal(first.algorithm, "SHA-256");
  assert.equal(first.summary, "AB01…DCBA");
  assert.equal(first.summary, other.summary);
  assert.notDeepEqual(first.blocks, other.blocks);
  assert.deepEqual(first.blocks, Array(4).fill("AB01 FC32 7654 DCBA"));
  assert.deepEqual(fingerprintDisplay(hex), first);
  assert.deepEqual(fingerprintDisplay("v2:unknown").blocks, ["v2:unknown"]);
  const source = readFileSync(new URL("../src/ui/Fingerprint.tsx", import.meta.url), "utf8");
  assert.match(source, /await copyTextToClipboard\(value\)/);
  assert.match(source, /aria-expanded=\{expanded\}/);
  for (const file of ["pages/pair/IncomingPairCard", "pages/workspace/RequestAccess", "prefs/WorkspaceGrants"]) {
    const source = readFileSync(new URL("../src/" + file + ".tsx", import.meta.url), "utf8");
    assert.match(source, /<Fingerprint /);
    assert.doesNotMatch(source, /<Fingerprint[^>]+collapsible/);
  }
});
