import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { EN_DICT as en } from "../src/i18n/en.ts";
import { ZH_TW_DICT as zhTW } from "../src/i18n/zhTW.ts";
import { createShareStore, gapOf } from "../src/shell/shareProbe.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const sidebar = read("../src/shell/Sidebar.tsx");
const palette = read("../src/shell/Palette.tsx");
const app = read("../src/App.tsx");
const page = read("../src/pages/RemotePage.tsx");
const shares = read("../src/shell/remoteShares.ts");
const command = read("../src-tauri/src/commands/remote_access.rs");
const client = read("../../../crates/nekolattice-service/src/workspace/client/transport.rs");
const runtime = read("../../../crates/nekolattice-service/src/workspace.rs");

const REFUSED = "无法连接远程工作区（目标电脑可能未在设置中开启远程工作区）：Connection refused";
const NO_FOLDER = "目标电脑尚未选择共享文件夹，请在目标电脑的设置中选择";

const granted = root_label => ({ kind: "granted", root_label, grant_id: "v2-A", level: "read", terminal_enabled: false });
/** 模拟 v2 被控端，旧版只返回文件夹名时不得开放。 */
function peer(initial) {
  const state = { answer: initial, asked: 0 };
  const store = createShareStore(async () => {
    state.asked += 1;
    if (state.answer instanceof Error) throw state.answer;
    return typeof state.answer === 'string' ? granted(state.answer) : state.answer;
  });
  return { state, store };
}

test("remote workspace is always in the sidebar and the palette, paired or not", () => {
  assert.match(sidebar, /<div className="side-h">\{t\("共享位置"\)\}<\/div>\n\s+\{item\("remote",/);
  assert.doesNotMatch(sidebar, /shares\.length > 0 &&/);
  assert.match(palette, /add\("共享位置", t\("远程工作区"\)/);
  assert.match(app, /case "remote": return <RemotePage \/>/);
  // 没配对过也有下一步可走
  assert.match(page, /devices\.length === 0/);
  assert.match(page, /nav\.go\("pair"\)/);
});

test("a folder shared after the device came online shows up on the next round", async () => {
  const { state, store } = peer(new Error(REFUSED));
  store.setOnline(["d1"]);
  assert.deepEqual(store.get().d1, { phase: "loading" });
  await store.probeAll();
  assert.equal(store.get().d1.gap, "unreachable");
  state.answer = "项目资料";
  await store.probeAll();
  assert.deepEqual(store.get().d1, { phase: "open", label: "项目资料", level: "read", grantId: "v2-A", terminal: false, lifetime: undefined, end: null });
  // 真的有人定时去问，停在总览页时问得更勤，窗口回到前面马上问
  assert.match(shares, /window\.setTimeout\(\(\) => void round\(\), eager \? EAGER_MS : CALM_MS\)/);
  assert.match(shares, /addEventListener\("focus", wake\)/);
  assert.match(app, /useRemoteShares\(onlineTrusted, nav\.page === "remote"/);
});

test("one dropped connection keeps an open folder; a second one, or a clear no, closes it", async () => {
  const { state, store } = peer("项目资料");
  store.setOnline(["d1"]);
  await store.probe("d1");
  state.answer = new Error(REFUSED);
  await store.probe("d1");
  assert.equal(store.get().d1.phase, "open");
  await store.probe("d1");
  assert.equal(store.get().d1.phase, "none");

  state.answer = "项目资料";
  await store.probe("d1");
  state.answer = new Error(NO_FOLDER);
  await store.probe("d1");
  assert.deepEqual([store.get().d1.phase, store.get().d1.gap], ["none", "folder"]);
});

test("answers from a device that already went offline are dropped, and nobody is asked twice at once", async () => {
  let reply;
  let asked = 0;
  const store = createShareStore(() => { asked += 1; return new Promise((resolve) => { reply = resolve; }); });
  store.setOnline(["d1"]);
  const first = store.probe("d1");
  await store.probe("d1");
  assert.equal(asked, 1);
  store.setOnline([]);
  reply(granted("项目资料"));
  await first;
  assert.deepEqual(store.get(), {});
});

test("listeners only hear about real changes", async () => {
  const { store } = peer("项目资料");
  store.setOnline(["d1"]);
  let heard = 0;
  store.subscribe(() => { heard += 1; });
  await store.probe("d1");
  await store.probe("d1");
  store.setOnline(["d1"]);
  assert.equal(heard, 1);
});

test("refusals are told apart by the host's own wording", () => {
  assert.equal(gapOf(REFUSED), "unreachable");
  assert.equal(gapOf(NO_FOLDER), "folder");
  assert.equal(gapOf("目标电脑未开启远程工作区"), "off");
  assert.equal(gapOf("远程设备的身份密钥与当前可信记录不一致"), "other");
  // 宿主改了措辞，这里要跟着改
  assert.match(command, /workspace_client\(&state\)/);
  assert.match(client, /无法连接远程工作区/);
  assert.match(runtime, /"目标电脑未开启远程工作区"/);
  assert.match(runtime, /尚未选择共享文件夹/);
});

test("every line on the overview exists in English and Traditional Chinese", () => {
  const keys = [...page.matchAll(/"([^"\n]*[\u4e00-\u9fff][^"\n]*)"/g)].map((match) => match[1]);
  assert.ok(keys.length > 10);
  for (const key of [...keys, "共享位置", "远程工作区", "{n} 个能打开"]) {
    assert.ok(en[key], `缺英文：${key}`);
    assert.ok(zhTW[key], `缺繁体：${key}`);
  }
});

test("legacy names, bad grants and pending requests never leak an open folder", async () => {
  for (const answer of ["Legacy", { kind: "workspace_opened", root_label: "Old" },
    { ...granted("Bad"), level: "admin" }, { ...granted("Bad"), grant_id: "" }]) {
    const store = createShareStore(async () => answer);
    store.setOnline(["d1"]);
    await store.probe("d1");
    assert.equal(store.get().d1.phase, "none");
    assert.equal(store.get().d1.label, undefined);
  }
  const { state, store } = peer("Reports");
  store.setOnline(["d1"]);
  await store.probe("d1");
  state.answer = { kind: "locked", pending: { request_id: "pending" }, retry_after_ms: 0 };
  await store.probe("d1");
  assert.deepEqual(store.get().d1, { phase: "locked", pending: state.answer.pending, retryAt: 0 });
});
