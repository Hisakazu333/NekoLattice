import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { createSnippetObserver, isTextSnippet } from "../src/context/receivedText.ts";
import { matchesTransfer, securityText } from "../src/pages/tasks/historySearch.ts";
import { translate } from "../src/i18n/index.ts";
const snippet = (id, ts) => ({
  id, status: "completed", direction: "receive", file_count: 1, root_name: "Notes.TXT",
  received_paths: ["/incoming/Notes.TXT"], total_bytes: 12, peer_name: "Laptop", updated_at_ms: ts
});
const contextSource = readFileSync(new URL("../src/context/AppContext.tsx", import.meta.url), "utf8");
const historySource = readFileSync(new URL("../src/pages/HistoryPage.tsx", import.meta.url), "utf8");
const settingsSource = readFileSync(new URL("../src/prefs/GeneralPanes.tsx", import.meta.url), "utf8");

test("history search filters by name peer and status", () => {
  // 有记录时提供搜索，过滤覆盖名称/对方/状态
  assert.match(historySource, /history-search/);
  assert.match(historySource, /matchesTransfer\(query, item, peerLabel\(ctx, item\), t\)/);
  const item = { ...snippet("new", 3), security_mode: "authenticated_encrypted_session" };
  for (const query of ["nOtes", "LapTOP", "桌面", "已校验", "verified", "notes encrypted", "  "]) {
    assert.ok(matchesTransfer(query, item, "桌面", text => translate("en", text)), query);
  }
  assert.equal(matchesTransfer("offline", item, "桌面", text => text), false);
  assert.equal(securityText(null), "");
  assert.equal(securityText("legacy_plain"), "未加密");
  assert.equal(securityText("encrypted_session"), "已加密");
  assert.equal(securityText("authenticated_encrypted_session"), "已认证加密");
  // 空结果区分"无记录"与"无匹配"
  assert.match(historySource, /没有匹配/);
});

test("auto copy preference defaults on and persists", async () => {
  const { readTextSnippetAutoCopy, writeTextSnippetAutoCopy, TEXT_SNIPPET_AUTO_COPY_STORAGE_KEY } =
    await import("../src/context/helpers.ts");
  // node 环境无 localStorage：模拟一个
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
  // 默认开
  assert.equal(readTextSnippetAutoCopy(), true);
  // 写关读回
  writeTextSnippetAutoCopy(false);
  assert.equal(store.get(TEXT_SNIPPET_AUTO_COPY_STORAGE_KEY), "0");
  assert.equal(readTextSnippetAutoCopy(), false);
  writeTextSnippetAutoCopy(true);
  assert.equal(readTextSnippetAutoCopy(), true);
  delete globalThis.localStorage;
});

test("context auto-copies fresh received snippets once", () => {
  // 首次运行标记既有历史，避免启动复制旧文本
  const observer = createSnippetObserver();
  const old = snippet("old", 1);
  const fresh = snippet("fresh", 3);
  assert.equal(observer.observe(null, true), null);
  assert.equal(observer.observe([old], true), null);
  const rows = [fresh, snippet("second", 2), old];
  const task = observer.observe(rows, true);
  assert.equal(task.target.id, "fresh");
  assert.equal(observer.observe(rows, true), null);
  assert.ok(task.current());
  assert.equal(observer.observe([snippet("while-off", 4), ...rows], false), null);
  assert.equal(task.current(), false);
  assert.equal(observer.observe([snippet("while-off", 4), ...rows], true), null);
  assert.match(contextSource, /snippetObserver.observe\(history, autoCopyTextSnippets\)/);
  // 新记录 → read_received_text + 剪贴板 + toast
  assert.match(contextSource, /read_received_text/);
  assert.match(contextSource, /文本已自动复制/);
  // 设置开关接入
  assert.match(settingsSource, /autoCopyTextSnippets/);
  assert.match(settingsSource, /on=\{ctx.autoCopyTextSnippets\}/);
  assert.match(settingsSource, /onChange=\{ctx.setTextSnippetAutoCopy\}/);
});

test("new notes and pre-rename text files can both be copied and searched by their actual filenames", () => {
  for (const name of ["NekoLattice 文本 063616.txt", "NekoDrop 文本 063616.txt"]) {
    const item = { ...snippet(name, 1), root_name: name, received_paths: [`/incoming/${name}`] };
    assert.ok(isTextSnippet(item));
    assert.ok(matchesTransfer(name, item, "Laptop", text => text));
  }
});

test("auto copy ignores mixed batches, failures and delayed old reads", () => {
  const item = snippet("a", 1);
  for (const change of [{ status: "failed" }, { direction: "send" }, { file_count: 2 }, { received_paths: [] },
    { received_paths: ["doc.txt", "image.webp"] }, { received_paths: ["doc.txt.exe"] }, { total_bytes: 2097153 }]) {
    assert.equal(isTextSnippet({ ...item, ...change }), false);
  }
  const observer = createSnippetObserver();
  observer.observe([], true);
  const first = observer.observe([item], true);
  const next = observer.observe([item, snippet("b", 2)], true);
  assert.equal(first.current(), false);
  assert.equal(next.current(), true);
  observer.observe([], true);
  assert.equal(next.current(), false);
});
