import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const hostSettings = read("../src/components/RemoteAccessHostSettings.tsx");
const settingsView = read("../src/components/SettingsView.tsx");
const workspaceView = read("../src/components/RemoteWorkspaceView.tsx");
const tauriSource = read("../src/tauri.ts");
const mainRust = read("../src-tauri/src/main.rs");
const hostCommands = read("../src-tauri/src/commands/remote_access_host.rs");
const controllerCommands = read("../src-tauri/src/commands/remote_access.rs");
const remoteTypes = read("../src-tauri/src/remote_access/types.rs");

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
  assert.match(hostCommands, /choose_paths\(PathDialogKind::SingleFolder\)/);
});

test("controller can no longer choose or see the target's root path", () => {
  assert.doesNotMatch(remoteTypes, /SelectWorkspaceRoot/);
  assert.doesNotMatch(controllerCommands, /remote_access_set_workspace_root/);
  assert.doesNotMatch(tauriSource, /remote_access_set_workspace_root/);
  assert.doesNotMatch(workspaceView, /RemoteWorkspaceRootPicker|root_path|rootPath/);
  assert.equal(existsSync(new URL("../src/components/RemoteWorkspaceRootPicker.tsx", import.meta.url)), false);
  assert.match(workspaceView, /目标电脑需先在设置中开启远程工作区并选择共享文件夹/);
});

test("settings explain the remote access boundary and confirm terminal access", () => {
  assert.match(settingsView, /<RemoteAccessHostSettings \/>/);
  assert.match(hostSettings, /配对本身不会授予远程访问/);
  assert.match(hostSettings, /未选择：远程设备无法访问任何文件/);
  assert.match(hostSettings, /不受共享文件夹限制/);
  // 开启终端前必须确认；总开关关闭时终端开关不可用
  assert.match(hostSettings, /if \(checked && !window\.confirm\(/);
  assert.match(hostSettings, /isDisabled=\{!enabled \|\| pending\}/);
});

test("turning remote access off revokes the terminal and cancelling the picker stays silent", () => {
  // 总开关走 set_enabled：关闭时同时撤销终端授权，重新开启需要再次确认
  assert.match(hostCommands, /config\.set_enabled\(enabled\)/);
  assert.doesNotMatch(hostCommands, /config\.enabled = enabled/);
  // 在系统文件夹选择器里取消时不提示「已更新」
  assert.match(hostSettings, /next\.shared_root !== previous\?\.shared_root \? "共享文件夹已更新" : null/);
});
