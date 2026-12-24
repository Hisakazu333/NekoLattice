import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LOCALE_OPTIONS, translate } from "../src/i18n/index.ts";

test("the remote workspace offline hint is localized and says what to do on the other computer", () => {
  const source = readFileSync(new URL("../src/pages/RemotePage.tsx", import.meta.url), "utf8");
  const key = "不在线。要在同一个局域网里，并且打开收件";
  assert.ok(source.includes(`t("${key}")`), "expected the offline workspace hint to use the translator");
  assert.equal(translate("zh-CN", key), "不在线。要在同一个局域网里，并且打开收件");
  assert.equal(translate("zh-TW", key), "不在線上。要在同一個區域網路裡，並且開啟收件");
  assert.equal(translate("en", key), "Offline. It must be on the same network with receiving on");
  // 每种语言都是自己的一句，没有退回英文
  const hints = LOCALE_OPTIONS.map(({ id }) => translate(id, key));
  assert.equal(new Set(hints).size, LOCALE_OPTIONS.length);
});

test("an offline device names itself in the workspace, with unsaved changes kept", () => {
  const source = readFileSync(new URL("../src/pages/workspace/WorkspaceView.tsx", import.meta.url), "utf8");
  const key = source.match(/t\("(\{name\} 离线了。没保存的修改还在[^"]+)", \{ name: device\.name \}\)/)?.[1]
    ?? source.match(/"(\{name\} 离线了。没保存的修改还在[^"]+)"/)?.[1];
  assert.ok(key, "expected the workspace to say the edits are kept");
  assert.equal(translate("en", key, { name: "Mac mini" }), "Mac mini went offline. Your unsaved changes are still here. Save them when it's back.");
  assert.match(translate("ja", key, { name: "Mac mini" }), /^Mac mini が/);
});
