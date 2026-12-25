import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canTrySaved, collectPayload, deliverDraft, draftBatches, hasDraft, newDraft, pinRecipient, resolveRecipient, switchTarget, TEXT_LIMIT, textBytes
} from "../src/context/sendDraft.ts";
import { firstReceivedFile, startOfWeek, transferTotals, weeklyTransfers } from "../src/pages/tasks/transferStats.ts";
import { shortcutFor } from "../src/shell/shortcuts.ts";
import { BUNDLE_TYPES, bundleTypeLabel } from "../src/bundleState.ts";
import { LOCALE_OPTIONS, translate } from "../src/i18n/index.ts";

const seen = {
  id: "work", name: "Work", host: "192.0.2.40", port: 45821, trust_state: "Trusted",
  public_key: "original", public_key_fingerprint: "pinned"
};
const record = {
  device_id: "work", device_name: "Work", host: seen.host, port: seen.port,
  public_key: seen.public_key, public_key_fingerprint: seen.public_key_fingerprint, paired_at_ms: 123
};

test("draft keeps path boundaries, trims no content and stages one snippet only on submit", async () => {
  const paths = ["/in/one\ntwo", "/in/other", "/in/one\ntwo"];
  const draft = newDraft({ paths, text: "  說明\n" });
  paths.pop();
  paths[0] = "changed";
  assert.deepEqual(draft.paths, ["/in/one\ntwo", "/in/other"]);
  assert.equal(hasDraft(newDraft()), false);
  assert.equal(hasDraft(newDraft({ text: "note" })), true);
  assert.equal(hasDraft(newDraft({ recipient: { kind: "code", code: "partial" } })), true);
  const staged = [];
  const stage = async text => { staged.push(text); return "/in/snippet"; };
  assert.deepEqual(await collectPayload(draft.paths, draft.text, stage), ["/in/snippet", ...draft.paths]);
  assert.deepEqual(await collectPayload(draft.paths, " \n", stage), draft.paths);
  assert.deepEqual(staged, ["  說明\n"]);
  await assert.rejects(collectPayload([], "retry", async () => { throw new Error("disk full"); }), /disk full/);
});

test("switching tabs preserves both choices but the inactive one can never receive a transfer", () => {
  const device = pinRecipient(seen, [record]);
  const draft = newDraft({ recipient: device, text: "confirm me" });
  Object.assign(draft, switchTarget(draft, "code"));
  assert.equal(resolveRecipient(draft.recipient, [record], [seen], null), null);
  draft.recipient.code = "192.0.2.50:8585";
  Object.assign(draft, switchTarget(draft, "near"));
  assert.equal(draft.recipient, device);
  assert.equal(resolveRecipient(draft.recipient, [], [], "192.0.2.50:8585"), null);
  assert.equal(switchTarget(draft, "code").recipient.code, "192.0.2.50:8585");
});

test("bundle names match the picker in each language, without translating an unknown wire type", () => {
  for (const { id } of LOCALE_OPTIONS) {
    const t = key => translate(id, key);
    for (const [type, label] of BUNDLE_TYPES) {
      assert.equal(bundleTypeLabel(type, t), t(label));
    }
    assert.equal(bundleTypeLabel("future_bundle", t), "future_bundle");
  }
  assert.equal(bundleTypeLabel("workspace", key => translate("zh-CN", key)), "工作区");
  assert.equal(bundleTypeLabel("agent_profile", key => translate("en", key)), "Agent profile");
});

test("each bundle stays at the transfer root and retry skips all delivered or queued items", async () => {
  const draft = newDraft({
    paths: ["/doc", "/pack1", "/folder", "/pack2"],
    bundleNames: { "/pack1": "Source", "/pack2": "Assets" },
    recipient: { kind: "code", code: "192.0.2.1:4111" }, text: "note"
  });
  const expected = [
    { paths: ["/doc", "/folder"], text: "note" },
    { paths: ["/pack1"], text: "" },
    { paths: ["/pack2"], text: "" }
  ];
  assert.deepEqual(draftBatches(draft), expected);
  const responses = ["succeeded", "queued", "cancelled"];
  const seen = [];
  const { outcome, remaining } = await deliverDraft(draft, async batch => {
    seen.push(batch);
    return responses.shift();
  });
  assert.deepEqual(seen, expected);
  assert.equal(outcome, "cancelled");
  assert.deepEqual(remaining, { ...draft, paths: ["/pack2"], text: "", bundleNames: { "/pack2": "Assets" } });
  assert.deepEqual(draftBatches(remaining), expected.slice(2));
  assert.deepEqual(await deliverDraft(remaining, async () => "queued"), { outcome: "queued", remaining: null });
  const failed = await deliverDraft(draft, async () => "failed");
  assert.deepEqual(failed, { outcome: "failed", remaining: { ...draft, paths: ["/doc", "/folder", "/pack1", "/pack2"] } });
  const only = newDraft({ paths: ["/pack1"], bundleNames: draft.bundleNames, text: "note" });
  assert.deepEqual(draftBatches(only), [{ text: "note", paths: [] }, expected[1]]);
});

test("text limit is measured in UTF-8 before sending file attachments", async () => {
  const exact = "🐾".repeat(TEXT_LIMIT / 4);
  assert.equal(textBytes(exact), TEXT_LIMIT);
  assert.deepEqual(await collectPayload([], exact, async () => "/stage/ok"), ["/stage/ok"]);
  let called = false;
  await assert.rejects(collectPayload(["/file"], exact + "a", async () => { called = true; }), /2 MB/);
  assert.equal(called, false);
});

test("a draft follows the pinned device through an address change but never through re-pairing", () => {
  const choice = pinRecipient(seen, [record]);
  assert.ok(choice);
  assert.equal(pinRecipient({ ...seen, trust_state: "Untrusted" }, [record]), null);
  const changed = { ...seen, host: "192.0.2.86" };
  assert.equal(resolveRecipient(choice, [record], [changed], null).device, changed);
  for (const other of [{ id: "other" }, { public_key: "changed" }, { public_key_fingerprint: "other" }]) {
    assert.equal(resolveRecipient(choice, [record], [{ ...seen, ...other }], null), null);
  }
  assert.equal(resolveRecipient(choice, [{ ...record, paired_at_ms: 130 }], [seen], null), null);
  assert.equal(resolveRecipient(choice, [record], [], null), null);
  assert.equal(resolveRecipient(null, [record], [seen], "192.0.2.10:1"), null);
});

test("only a separately selected saved address can be used without discovery", () => {
  const choice = { kind: "saved", trusted: record };
  assert.equal(canTrySaved(record, []), true);
  assert.equal(canTrySaved({ ...record, port: 0 }, []), false);
  assert.equal(canTrySaved(record, [{ ...seen, public_key: "replaced" }]), false);
  assert.equal(resolveRecipient(choice, [record], [], null).device.public_key_fingerprint, "pinned");
  assert.equal(resolveRecipient(choice, [record], [{ ...seen, public_key: "replaced" }], null), null);
  assert.equal(resolveRecipient(choice, [record], [seen], null).device, seen);
  for (const change of [{ host: "changed" }, { paired_at_ms: 150 }, { public_key_fingerprint: "changed" }]) {
    assert.equal(resolveRecipient(choice, [{ ...record, ...change }], [], null), null);
  }
  assert.equal(resolveRecipient(choice, [], [], null), null);
});

test("a receive code must match the validated input exactly and cannot fall back to a nearby peer", () => {
  const calls = [];
  const code = " 192.0.2.41:103 ";
  const recipient = { kind: "code", code, notify: state => calls.push(state) };
  assert.equal(resolveRecipient(recipient, [record], [seen], null), null);
  assert.equal(resolveRecipient(recipient, [record], [seen], code + "1"), null);
  const choice = resolveRecipient(recipient, [record], [seen], code);
  assert.equal(choice.kind, "code");
  assert.equal(choice.code, code.trim());
  assert.deepEqual(calls, []);
  choice.onStart();
  assert.deepEqual(calls, ["going"]);
});

test("week starts at local Monday midnight, including across a calendar year", () => {
  const now = +new Date(2027, 0, 3, 23, 59, 59);
  const from = +new Date(2026, 11, 28, 0, 0, 0);
  assert.equal(startOfWeek(now), from);
  assert.equal(startOfWeek(from), from);
  const make = (direction, at, bytes) => ({ direction, created_at_ms: at, updated_at_ms: at, transferred_bytes: bytes });
  const old = make("send", from - 1, 10);
  assert.deepEqual(weeklyTransfers([old, make("receive", now, 60), make("send", from, 9)], now),
    { received: 1, sent: 1, bytes: 69, lastMs: now });
  assert.deepEqual(weeklyTransfers([old], now), { received: 0, sent: 0, bytes: 0, lastMs: from - 1 });
  assert.equal(weeklyTransfers([], now).lastMs, 0);
});

test("history totals include only delivered data, not cancelled, declined or partial attempts", () => {
  const rows = ["succeeded", "done", "completed", "failed", "declined", "cancelled", "transferring"]
    .map((status, index) => ({ status, total_bytes: 10 * (index + 1), transferred_bytes: 1 }));
  assert.deepEqual(transferTotals(rows), { succeeded: 3, failed: 1, bytes: 60 });
  assert.deepEqual(transferTotals([]), { succeeded: 0, failed: 0, bytes: 0 });
});

test("an explicit Open file action can only target the first completed, locally received path", () => {
  const record = { direction: "receive", status: "completed", received_paths: ["/copy/a", "/copy/b"], source_paths: ["/other"] };
  assert.equal(firstReceivedFile(record), "/copy/a");
  assert.equal(firstReceivedFile({ ...record, direction: "send" }), null);
  assert.equal(firstReceivedFile({ ...record, status: "failed" }), null);
  assert.equal(firstReceivedFile({ ...record, received_paths: [] }), null);
});

test("both desktop modifiers support navigation, excluding IME, repeated and chorded keystrokes", () => {
  for (const key of ["1", "2", "3", "4", "5", "n", "k", "\\", ",", "[", "]"]) {
    assert.equal(shortcutFor({ key, ctrlKey: true }), key);
    assert.equal(shortcutFor({ key, metaKey: true }), key);
  }
  for (const extra of [{ altKey: true }, { shiftKey: true }, { isComposing: true }, { repeat: true }]) {
    assert.equal(shortcutFor({ key: "n", metaKey: true, ...extra }), null);
  }
  assert.equal(shortcutFor({ key: "1" }), null);
  assert.equal(shortcutFor({ key: "6", ctrlKey: true }), null);
});
