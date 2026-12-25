import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const navSource = read("../src/shell/nav.tsx");
const viewSource = read("../src/pages/workspace/WorkspaceView.tsx");
const hookSource = read("../src/pages/workspace/useWorkspace.ts");
const previewSource = read("../src/pages/workspace/WsPreview.tsx");
const toolsSource = read("../src/pages/workspace/WsTools.tsx");

test("a failed save keeps the edits and shows why next to the save button", () => {
  const save = hookSource.match(/const save = useCallback\(async \(reviewed\?: RemoteTextFile\) => \{[\s\S]*?\n {2}\}, \[/)?.[0];
  assert.ok(save, "save should exist");
  const failure = save.match(/catch \(cause\) \{[\s\S]*?\} finally/)?.[0];
  assert.ok(failure);
  // 失败时不碰编辑器内容，只记下原因
  assert.match(failure, /setSaveError\(errText\(cause\)\)/);
  assert.doesNotMatch(failure, /putDraft|putFile|resetFile/);
  assert.match(previewSource, /ws\.saveError && \([\s\S]*?t\("没能保存"\)[\s\S]*?t\("修改还在，可以再保存一次"\)/);
  assert.match(previewSource, /ws\.saveError \? t\("再保存一次"\) : t\("保存"\)/);
});

test("going offline makes the editor read-only and keeps the draft until it is back", () => {
  assert.match(viewSource, /online: device\.online/);
  assert.match(previewSource, /readOnly=\{!ws\.online \|\| !ws\.writable \|\| !!ws\.confirm \|\| \(ws\.busy && !ws\.saving\)\}/);
  assert.match(previewSource, /disabled=\{!ws\.dirty \|\| ws\.busy \|\| !ws\.online \|\| !!ws\.confirm\}/);
  assert.match(toolsSource, /disabled=\{!ws\.dir \|\| ws\.busy \|\| !ws\.online/);
  // 离线时不发远程请求：保存、改动、换目录、换文件、焦点刷新都先看在线
  assert.match(hookSource, /content === current\.content \|\| !onlineRef\.current\) return;/);
  assert.match(hookSource, /const mutate = useCallback\(async[\s\S]*?if \(!onlineRef\.current\) return;/);
  assert.match(hookSource, /const navigate = useCallback\(\(path: string\) => \{\n\s+if \(!onlineRef\.current\) return;/);
  assert.match(hookSource, /if \(!onlineRef\.current \|\| \(entry\.path === selRef\.current && fileRef\.current\)\) return;/);
  assert.match(hookSource, /if \(!onlineRef\.current \|\| mutating\.current \|\| pathRef\.current === null/);
  // 重新上线把当前目录再列一遍，选中和修改都保留
  assert.match(hookSource, /if \(!online\) \{[\s\S]*?\} else if \(!was\) \{[\s\S]*?if \(pathRef\.current === null\) setAttempt[\s\S]*?else void openDir\(pathRef\.current\);/);
  assert.match(viewSource, /\{name\} 离线了。没保存的修改还在，它重新上线后可以接着保存。/);
});

test("refreshing a folder never drops unsaved edits, even if the file is gone on the other side", () => {
  assert.match(hookSource, /const keep = !changed && selRef\.current !== null && \(listed \|\| hasUnsaved\(\) \|\| writing\.current\);/);
  assert.match(hookSource, /const missing = !dir\?\.truncated && !listed && file !== null && selPath === file\.path;/);
  assert.match(previewSource, /ws\.missing && ws\.dirty/);
  assert.match(previewSource, /保存会按原来的位置重新建一个/);
});

test("leaving the workspace with unsaved edits asks first", () => {
  // 导航层：换页面、后退都先过当前页面挂的守卫
  assert.match(navSource, /export type LeaveGuard = \(proceed: \(\) => void\) => boolean;/);
  assert.match(navSource, /const go = useCallback\(\(target: PageId, onProceed\?: \(\) => void\) => \{[\s\S]*?leave\(\(\) => \{[\s\S]*?setPage\(dest\);[\s\S]*?onProceed\?\.\(\);/);
  assert.match(navSource, /const back = useCallback\(\(\) => \{[\s\S]*?leave\(\(\) => \{/);
  assert.match(navSource, /const forward = useCallback\(\(\) => \{[\s\S]*?leave\(\(\) => \{/);
  assert.match(navSource, /if \(!guard\) \{ proceed\(\); return; \}/);
  assert.match(navSource, /guard\(\(\) => \{\s+if \(guardRef\.current !== guard\) return;\s+guardRef\.current = null;\s+proceed\(\);\s+\}\);/);
  // 工作区挂上守卫，卸载时摘掉；守卫有修改时拦下并在预览栏确认
  assert.match(viewSource, /setLeaveGuard\(guard\);\n\s+return \(\) => setLeaveGuard\(null\);/);
  const guard = hookSource.match(/const guard = useCallback\(\(proceed: \(\) => void\) => \{[\s\S]*?\}, \[hasUnsaved, toast\]\);/)?.[0];
  assert.ok(guard);
  assert.match(guard, /if \(hasUnsaved\(\)\) \{\n\s+setConfirm\(\{ kind: "discard", proceed \}\);\n\s+return true;/);
  assert.match(guard, /proceed\(\);\n\s+return false;/);
  // 换文件、换目录、断开也走同一个确认
  assert.match(hookSource, /guard\(\(\) => \{ void openDir\(path\); \}\)/);
  assert.match(hookSource, /guard\(\(\) => \{\s+dirReq\.current\+\+;\s+setListing\(false\);\s+void selectFile\(entry\);\s+\}\)/);
  assert.match(viewSource, /const leave = \(\) => ws\.guard\(/);
});

test("closing the window with unsaved edits asks first", () => {
  const capabilities = JSON.parse(read("../src-tauri/capabilities/default.json"));
  // 关闭拦截没被拦下时要 destroy 窗口
  assert.ok(capabilities.permissions.includes("core:window:allow-destroy"));
  assert.match(viewSource, /win\.onCloseRequested\(\(event\) => \{\n\s+if \(!guardClose\(\)\) return;\n\s+event\.preventDefault\(\);\n\s+guard\(\(\) => \{ void win\.destroy\(\); \}\);/);
  // 页面卸载时摘掉监听，晚到的注册也会立即摘掉
  assert.match(viewSource, /\.then\(\(stop\) => \{ if \(disposed\) stop\(\); else unlisten = stop; \}\)\.catch\(/);
  assert.match(hookSource, /const hasUnsaved = useCallback\(/);
  assert.match(hookSource, /const guardClose = useCallback\(\(\) => hasUnsaved\(\) \|\| writing\.current \|\| mutating\.current/);
  assert.match(hookSource, /if \(writing\.current \|\| mutating\.current\) \{[\s\S]*?return true;/);
});
