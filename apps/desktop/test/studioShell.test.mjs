import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const appSource = read("../src/App.tsx");
const sidebarSource = read("../src/shell/Sidebar.tsx");
const toolbarSource = read("../src/shell/Toolbar.tsx");
const navSource = read("../src/shell/nav.tsx");
const modelSource = read("../src/shell/model.ts");
const prefsSource = read("../src/prefs/Prefs.tsx");
const tokensSource = read("../src/styles/lattice/tokens.css");
const appCss = read("../src/app.css");
const sendColumnSource = read("../src/pages/device/SendColumn.tsx");
const devicePageSource = read("../src/pages/DevicePage.tsx");
const networkPane = read("../src/prefs/NetworkPane.tsx");
const transferPane = read("../src/prefs/GeneralPanes.tsx");
const prefsParts = read("../src/prefs/parts.tsx");

test("settings panes are all implemented; none is a placeholder", () => {
  const panes = [...navSource.matchAll(/\["([a-z]+)", "[^"]+", "[a-zA-Z]+"\]/g)].map((match) => match[1]);
  assert.deepEqual(panes, ["general", "transfer", "network", "devices", "workspace", "privacy", "storage", "about"]);
  // 独立入口移到侧栏，尚无宿主实现的通知和高级不展示空面板。
  assert.match(appSource, /case "access": return <AccessPage/);
  assert.match(appSource, /case "caps": return <CapsPage/);
  assert.doesNotMatch(navSource, /\["(notify|advanced)",/);
  assert.match(prefsSource, /privacy: \(\) => <PrivacyPane/);
  assert.match(read("../src/prefs/DataPanes.tsx"), /<ConfirmRow[\s\S]*?onYes=\{\(\) => void clear\(\)\}/);
  for (const pane of panes) assert.match(prefsSource, new RegExp(`\\b${pane}: \\(\\) => <`));
  assert.doesNotMatch(prefsSource, /待移植|占位/);
  // 旧的模块注册表与顶栏标签不再存在
  assert.equal(existsSync(new URL("../src/studioModules.ts", import.meta.url)), false);
  assert.equal(existsSync(new URL("../src/components", import.meta.url)), false);
});

test("window follows prototype A: sidebar by place, toolbar, page, settings overlay — no tabs or inspector", () => {
  assert.match(appSource, /<Sidebar shares=\{shares\} \/>/);
  assert.match(appSource, /<Toolbar shares=\{shares\} onSend=\{send\} \/>/);
  assert.match(appSource, /\{nav\.prefsOpen && <Prefs \/>\}/);
  assert.doesNotMatch(appSource, /inspectorOpen|is-inspector-collapsed|from "\.\/components\//);
  const activity = read("../src/pages/ActivityPage.tsx");
  assert.match(activity, /等你决定/);
  assert.match(activity, /正在传/);
  assert.match(activity, /<ReceiveRunCard/);
  assert.match(activity, /<SendRunCard/);
  for (const label of ["这台电脑", "传输", "进行中", "记录", "设备", "在附近 · 未配对", "配对新设备", "共享位置", "远程工作区", "AI 与应用", "算力与工具", "设置"]) {
    assert.match(sidebarSource, new RegExp(`t\\("${label}"\\)`));
  }
  // 待决定的徽标来自真实的来件和配对请求
  assert.match(modelSource, /ctx\.pendingReceiveOffer \? 1 : 0/);
  assert.match(modelSource, /ctx\.pendingPairingRequest \? 1 : 0/);
  // 工具栏：后退、标题、命令面板、发送
  assert.match(toolbarSource, /onClick=\{nav\.back\}/);
  assert.match(toolbarSource, /setPaletteOpen/);
});

test("theme tokens come from the prototype in light and dark", () => {
  assert.match(tokensSource, /--accent: #2A7DF0/);
  assert.match(tokensSource, /--accent: #6FB0FB/);
  assert.match(tokensSource, /--danger: #B3261E/);
  assert.match(tokensSource, /--danger: #FF9A90/);
  assert.match(tokensSource, /--main: #F9F9F9/);
  assert.match(tokensSource, /--main: #131313/);
  // 原型 CSS 自带重置，不再叠 Tailwind preflight
  assert.doesNotMatch(appCss, /@import "tailwindcss"|@tailwind base/);
});

test("surfaces and text stay neutral; blue is left to signals", () => {
  const prototype = read("../../../docs/prototypes/desktop-panel-a.html");
  for (const name of ["sidebar", "main", "toolbar", "card", "text", "text-2", "text-3"]) {
    const values = [...tokensSource.matchAll(new RegExp(`--${name}: #([0-9A-F]{6})\\b`, "g"))].map((match) => match[1]);
    for (const value of values) {
      const [red, green, blue] = [0, 2, 4].map((at) => Number.parseInt(value.slice(at, at + 2), 16));
      assert.ok(Math.max(red, green, blue) - Math.min(red, green, blue) <= 6, `--${name}: #${value} is tinted`);
      assert.ok(prototype.includes(`--${name}: #${value}`), `the prototype should use --${name}: #${value} too`);
    }
  }
  assert.ok([...tokensSource.matchAll(/--main: #/g)].length >= 2, "light and dark each set their own surface");
});

test("device page puts the drop area first, then incoming, route and grants", () => {
  assert.match(sendColumnSource, /className="drop" data-device-drop-id=\{device\.id\}/);
  const heroIdx = devicePageSource.indexOf("<DeviceHero");
  const gridIdx = devicePageSource.indexOf('className="grid2"');
  const sendIdx = devicePageSource.indexOf("<SendColumn");
  const incomingIdx = devicePageSource.indexOf("<IncomingCard");
  const folderIdx = devicePageSource.indexOf("<OpenToYouCard");
  const grantsIdx = devicePageSource.indexOf("<RulesCard");
  assert.ok(heroIdx !== -1 && heroIdx < gridIdx, "hero sits above the two columns");
  assert.ok(gridIdx < sendIdx && sendIdx < incomingIdx, "the drop area precedes incoming transfers");
  assert.ok(incomingIdx < folderIdx && folderIdx < grantsIdx, "show the peer's shared folder and then local rules");
});

test("settings expose receive mode, relay privacy notice, rate presets, text auto-copy and per-device folders", () => {
  assert.match(networkPane, /updateIrohReceiveMode\(next\)/);
  assert.match(prefsParts, /元数据对中继可见/);
  assert.match(networkPane, /crossNote\(cross\)/);
  assert.match(networkPane, /saveSendLimit\(LIMIT_KBPS\[next\]\)/);
  assert.match(transferPane, /setTextSnippetAutoCopy/);
  assert.match(transferPane, /updateOrganizeByDevice\(next\)/);
});
