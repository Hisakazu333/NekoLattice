import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { availableFolder, createHostShareState } from "../src/shell/hostShareState.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const hostSettings = read("../src/prefs/SharePanes.tsx");
const prefsSource = read("../src/prefs/Prefs.tsx");
const workspacePage = read("../src/pages/WorkspacePage.tsx");
const workspaceView = read("../src/pages/workspace/WorkspaceView.tsx");
const workspaceHook = read("../src/pages/workspace/useWorkspace.ts");
const workspaceTypes = read("../src/pages/workspace/types.ts");
const openToYouCard = read("../src/pages/device/OpenToYouCard.tsx");
const tauriSource = read("../src/tauri.ts");
const mainRust = read("../src-tauri/src/main.rs");
const hostCommands = read("../src-tauri/src/commands/remote_access_host.rs");
const controllerCommands = read("../src-tauri/src/commands/remote_access.rs");
const remoteTypes = read("../../../crates/nekolattice-protocol/src/workspace.rs");

test("remote workspace host is opt-in and configured only on the target", () => {
  // 启动时按本机设置启停，不再无条件监听
  assert.match(mainRust, /apply_remote_access_host_config\(&state\)/);
  assert.doesNotMatch(mainRust, /start_remote_access_listener/);
  for (const command of [
    "get_remote_access_host_status",
    "set_remote_access_enabled",
    "select_remote_access_shared_root",
    "clear_remote_access_shared_root",
    "set_remote_access_terminal_enabled"
  ]) {
    assert.match(mainRust, new RegExp(`commands::${command}`));
    assert.match(tauriSource, new RegExp(`"${command}"`));
    assert.match(hostCommands, new RegExp(`pub fn ${command}`));
  }
  // 共享文件夹来自本机系统文件夹选择器
  assert.match(hostCommands, /choose_paths_from\(\s*PathDialogKind::SharedFolder,\s*title\.as_deref\(\),\s*current\.as_deref\(\)\.map\(Path::new\),/);
});

test("controller can no longer choose or see the target's root path", () => {
  assert.doesNotMatch(remoteTypes, /SelectWorkspaceRoot/);
  assert.doesNotMatch(controllerCommands, /remote_access_set_workspace_root/);
  assert.doesNotMatch(tauriSource, /remote_access_set_workspace_root/);
  for (const source of [workspacePage, workspaceView, workspaceHook, workspaceTypes]) {
    assert.doesNotMatch(source, /RemoteWorkspaceRootPicker|root_path|rootPath/);
  }
  assert.equal(existsSync(new URL("../src/components/RemoteWorkspaceRootPicker.tsx", import.meta.url)), false);
  // 控制端只拿到共享文件夹的名称；对方没开放时如实显示「关闭」，离线时说明要等它上线
  assert.match(workspaceTypes, /这里只拿到名称，拿不到对方的绝对路径/);
  assert.match(openToYouCard, /share\.phase === "open"/);
  assert.match(openToYouCard, /share\.gap === "off" \? t\("还没打开共享"\)/);
  assert.match(openToYouCard, /share\.gap === "unreachable" \? t\("还没打开共享，或者被防火墙挡住了"\)/);
  assert.match(openToYouCard, /share\.gap === "folder"[\s\S]*?没有共享文件夹给你/);
  assert.match(workspacePage, /它在局域网里上线后，才能打开共享文件夹/);
});

test("settings explain the remote access boundary and confirm terminal access", () => {
  assert.match(prefsSource, /workspace: \(\) => <WorkspacePane \/>/);
  assert.match(hostSettings, /配对不授予访问权/);
  assert.match(hostSettings, /撤销、解除配对、关闭共享或更换文件夹后，原授权立即失效/);
  assert.match(hostSettings, /未选择：远程设备无法访问任何文件/);
  assert.match(hostSettings, /独立容器，无外网、无本机文件/);
  assert.match(hostSettings, /每次都需要你确认/);
  assert.match(hostCommands, /if enabled && !sandbox::available\(\)/);
  // 开启终端前必须在页内确认（不用 window.confirm）；总开关关闭时终端开关不可用
  assert.doesNotMatch(hostSettings, /window\.confirm/);
  assert.match(hostSettings, /if \(next\).*if \(shared && host\?\.shared_root\) setConfirmRoot\(host\.shared_root\); return;/);
  assert.match(hostSettings, /enabled: true, expectedRoot: confirmRoot/);
  assert.match(hostSettings, /t\("允许已授权设备申请终端？"\)/);
  assert.match(hostSettings, /disabled=\{!on \|\| \(!shared && !host\?\.terminal_enabled\) \|\| working \|\| confirmTerminal\}/);
});

test("a listener alone never implies that a folder is accessible", () => {
  const online = { enabled: true, listening: true, shared_root_label: "Work", shared_root: "/Work", error: null };
  assert.equal(availableFolder(online), "Work");
  assert.equal(availableFolder(null), null);
  for (const change of [{ enabled: false }, { listening: false }, { shared_root_label: null },
    { shared_root: null }, { error: "permission denied" }]) {
    assert.equal(availableFolder({ ...online, ...change }), null);
  }
});

test("a late status read cannot resurrect an old share or replace an in-progress picker", async () => {
  const store = createHostShareState();
  const stale = Promise.withResolvers();
  const picker = Promise.withResolvers();
  const reading = store.refresh(() => stale.promise);
  const writing = store.change(() => picker.promise);
  assert.equal(store.get().busy, true);
  assert.equal(await store.change(() => assert.fail("duplicate command")), null);
  await store.refresh(() => assert.fail("refresh during mutation"));
  picker.resolve({ enabled: false });
  await writing;
  stale.resolve({ enabled: true });
  await reading;
  assert.equal(store.get().host.enabled, false);
  await store.refresh(async () => { throw Error("offline"); });
  assert.equal(store.get().host, null);
  assert.equal(store.get().failed, true);
  await store.refresh(async () => ({ enabled: true }));
  assert.equal(store.get().failed, false);
  await assert.rejects(store.change(async () => { throw Error("rejected"); }), /rejected/);
  assert.equal(store.get().busy, false);
});

test("turning remote access off revokes the terminal and cancelling the picker stays silent", () => {
  // 总开关走 set_enabled：关闭时同时撤销终端授权，重新开启需要再次确认
  assert.match(hostCommands, /config\.set_enabled\(enabled\)/);
  assert.doesNotMatch(hostCommands, /config\.enabled = enabled/);
  // 在系统文件夹选择器里取消时不提示「已更新」
  assert.match(hostSettings, /next\.shared_root !== previous\?\.shared_root \? "共享文件夹已更新" : null/);
});
