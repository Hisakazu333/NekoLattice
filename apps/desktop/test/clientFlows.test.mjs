import assert from "node:assert/strict";
import { test } from "node:test";
import { activeGrants } from "../src/pages/access/grants.ts";
import { shortDir, tildePath } from "../src/pages/device/paths.ts";
import { deliveredSincePairing } from "../src/pages/welcome/guide.ts";
import { checkRemoteCopy, copyFileName } from "../src/pages/workspace/saveCheck.ts";
import { matchesTrustedDevice } from "../src/shell/peerIdentity.ts";
import { readTicket } from "../src/pages/pair/ticket.ts";
import {
  loadSendQueue, MAX_SEND_QUEUE, retryableSendError, SEND_QUEUE_STORAGE_KEY
} from "../src/context/helpers.ts";

test("a folder in the home directory is shown as ~, never as the account name", () => {
  for (const home of ["/Users/me", "/home/me", "C:\\Users\\me"]) {
    assert.equal(shortDir(`${home}/NekoLattice`), "~/NekoLattice");
    assert.equal(tildePath(`${home}/NekoLattice/Studio`), "~/NekoLattice/Studio");
  }
  assert.equal(shortDir("~/NekoLattice"), "~/NekoLattice");
  assert.equal(shortDir("/Users/me/NekoLattice/Studio"), "NekoLattice/Studio");
  assert.equal(shortDir("/Volumes/disk/收件"), "disk/收件");
  assert.equal(shortDir(""), "");
});

test("all three saved identity fields and a live trusted status are required", () => {
  const saved = {device_id: "a", public_key: "key", public_key_fingerprint: "fp"};
  const seen = {id:"a", public_key: "key", public_key_fingerprint: "fp", trust_state:"Trusted"};
  assert.ok(matchesTrustedDevice(seen, saved));
  for (const changed of [
    { id: "b" }, { public_key: null }, { public_key: "different" },
    { public_key_fingerprint: "changed" }, { trust_state: "Untrusted" },
  ]) assert.equal(matchesTrustedDevice({ ...seen, ...changed }, saved), false);
  assert.equal(matchesTrustedDevice({id:"a", trust_state:"Trusted"}, {device_id:"a"}), false);
});

test("guide completion follows only successful sends to the selected peer since pairing", () => {
  const peer = { device_id: "a", paired_at_ms: 20 };
  const sent = { direction: "send", status: "completed", peer_device_id: "a", updated_at_ms: 21 };
  const others = [
    { ...sent, status: "failed" }, { ...sent, status: "cancelled" }, { ...sent, peer_device_id: "b" },
    { ...sent, direction: "receive" }, { ...sent, updated_at_ms: 19 }
  ];
  assert.equal(deliveredSincePairing(others, peer, "send"), false);
  assert.equal(deliveredSincePairing([sent], null, "send"), false);
  assert.equal(deliveredSincePairing([...others, sent], peer, "send"), true);
  assert.equal(deliveredSincePairing([sent], peer, "receive"), false, "a send never counts as the first received file");
});

test("receive code rejects ambiguous fields, malformed ports and oversized input before preflight", () => {
  const prefix = "nekodrop-v1;transport=tcp;host=192.168.1.3;port=";
  for (const suffix of ["+12", "3e3", "0x100", "12.0", "2;transport=iroh", "2;name=%00", "2;name=" + "a".repeat(17000)]) {
    assert.equal(readTicket(prefix + suffix), null);
  }
  assert.equal(readTicket(prefix + "45821;name=A%3BB")?.name, "A;B");
});

test("a stale version, including a second concurrent edit after explicit review, is never approved", async () => {
  const original = { path: "draft.md", content: "initial" };
  const changed = { ...original, content: "other" };
  const newer = { ...original, content: "another change" };
  const list = () => assert.fail("a present file needs no listing");
  const check = (file, reviewed) => checkRemoteCopy(original, false, list, async () => file, reviewed);
  assert.equal(await check(original), null);
  assert.deepEqual(await check(changed), changed);
  assert.equal(await check(changed, changed), null);
  assert.deepEqual(await check(newer, changed), newer);
  await assert.rejects(check({ ...original, path: "moved.md" }), /路径已变/);
  await assert.rejects(check(changed, { ...changed, path: "other.md" }), /路径已变/);
});

test("missing files can only be re-created after a complete, current listing of the same folder", async () => {
  const file = { path: "docs/file.txt", content: "before" };
  const list = { path: "docs", truncated: false, entries: [] };
  const check = (directory, reviewed) => checkRemoteCopy(file, true, async () => directory, async () => {
    throw new Error("cannot read");
  }, reviewed);
  assert.equal(await check(list), null);
  await assert.rejects(check({ ...list, truncated: true }), /cannot read/);
  await assert.rejects(check({ ...list, entries: [file] }), /cannot read/);
  await assert.rejects(check({ ...list, path: "other" }), /路径已变/);
  await assert.rejects(check(list, file), /路径已变/);
});

test("permissions merge per app identity and scope, with expired grants excluded", () => {
  const grant = { client_id: "client", app_kind: "tool", scopes: ["read"], expires_at_ms: 120, last_used_at_ms: 11 };
  const [first, second] = activeGrants([
    grant, { ...grant, scopes: ["read", "write"], expires_at_ms: 200, last_used_at_ms: 14 },
    { ...grant, scopes: ["hidden"], expires_at_ms: 99 },
    { ...grant, scopes: ["read"], expires_at_ms: null },
    { ...grant, app_kind: "another" }
  ], 100);
  assert.deepEqual(first.scopes, ["read", "write"]);
  assert.equal(first.expireByScope.get("read"), null);
  assert.equal(first.expireByScope.get("write"), 200);
  assert.equal(first.last_used_at_ms, 14);
  assert.equal(second.expireByScope.get("read"), 120);
  assert.deepEqual(grant.scopes, ["read"]);
});

test("restoring the queue keeps pins, newline paths and pause state, never a stale in-flight bit", () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const valid = {id:"a", kind:"device", target:"peer", pathsText:"/a", label:"a", enqueuedAtMs:1};
  const record = { ...valid, paths:["/a\nb"], fingerprint:"selected", inFlight:true, paused:true };
  const rows = [null, { ...valid, fingerprint: "" }, { ...valid, paths: [null] }, record, record,
    ...Array.from({length: MAX_SEND_QUEUE + 1}, (_, i) => ({ ...valid, id: "q-" + i }))];
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true, value: { getItem: key => key === SEND_QUEUE_STORAGE_KEY ? JSON.stringify(rows) : null }
  });
  try {
    const result = loadSendQueue();
    assert.equal(result.length, MAX_SEND_QUEUE);
    assert.equal(new Set(result.map(item => item.id)).size, result.length);
    assert.deepEqual(result[0].paths, ["/a\nb"]);
    assert.equal(result[0].fingerprint, "selected");
    assert.equal(result[0].paused, true);
    assert.equal(result[0].inFlight, undefined);
    assert.equal(result[1].pathsText, "/a");
  } finally {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else delete globalThis.localStorage;
  }
});

test("connection retries exclude explicit refusals, cancellation and verification failures", () => {
  for (const error of ["connection reset", "timed out", "对方连接已中断。"]) assert.ok(retryableSendError(error));
  for (const error of ["对方拒绝了这次传输", "用户取消", "checksum failed", "receiver declined: timeout", "身份验证失败: connection reset"]) {
    assert.equal(retryableSendError(error), false, error);
  }
});

test("save a copy stays in the current directory and skips case and normalization collisions", () => {
  const entries = ["CAFE\u0301 (2).MD", "Café (3).md"].map(name => ({ name }));
  assert.equal(copyFileName("folder/Café.md", entries), "Café (4).md");
  assert.equal(copyFileName("folder/.profile", []), ".profile (2)");
  assert.equal(copyFileName("folder/photo.crop.png", []), "photo.crop (2).png");
  assert.equal(copyFileName("LICENSE", []), "LICENSE (2)");
});
