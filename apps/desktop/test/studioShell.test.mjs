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
  const privacy = read("../src/prefs/DataPanes.tsx");
  const clear = read("../src/pages/tasks/ClearHistory.tsx");
  assert.match(privacy, /<ClearHistory disabled=\{saving \|\| !!retention\}/);
  assert.match(privacy, /<ConfirmRow[\s\S]*onYes=\{\(\) => void saveRetention/);
  assert.match(clear, /<SendDialog title=\{t\("清空 \{n\} 条传输记录？"[\s\S]*onClick=\{\(\) => void clear\(\)\}/);
  assert.match(clear, /await ctx\.clearTransferHistory\(ids\)/);
  assert.match(read("../src/pages/HistoryPage.tsx"), /<ClearHistory compact/);
  for (const pane of panes) assert.match(prefsSource, new RegExp(`\\b${pane}: \\(\\) => <`));
  assert.doesNotMatch(prefsSource, /待移植|占位/);
  // 旧的模块注册表与顶栏标签不再存在
  assert.equal(existsSync(new URL("../src/studioModules.ts", import.meta.url)), false);
  assert.equal(existsSync(new URL("../src/components", import.meta.url)), false);
});

test("motion follows the system setting only; the app has no switch of its own", () => {
  assert.doesNotMatch(transferPane, /动态效果/);
  assert.match(navSource, /function motionOn\(\): boolean \{\s*return !window\.matchMedia\?\.\("\(prefers-reduced-motion: reduce\)"\)\.matches;/);
  const css = read("../src/styles/lattice/motion.css");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation: none !important; transition: none !important; \}/);
});

test("prototype A uses the sidebar, toolbar and settings overlay with an optional receive panel", () => {
  assert.match(appSource, /<Sidebar shares=\{shares\} \/>/);
  assert.match(appSource, /<Toolbar shares=\{shares\} onSend=\{send\} \/>/);
  assert.match(appSource, /\{nav\.prefsOpen && <Prefs \/>\}/);
  assert.doesNotMatch(appSource, /inspectorOpen|is-inspector-collapsed|from "\.\/components\//);
  const activity = read("../src/pages/ActivityPage.tsx");
  assert.match(activity, /等你决定/);
  assert.match(activity, /<h2 className="section-title">\{t\("传输"\)\}/);
  assert.match(read("../src/pages/tasks/RunCards.tsx"), /t\(done \? "刚刚送达" : "正在传"\)/);
  assert.match(activity, /<ReceivedRunCard/);
  assert.match(activity, /<ReceiveRunCard/);
  assert.match(activity, /<SendRunCard/);
  for (const label of ["这台电脑", "传输", "进行中", "记录", "设备", "在附近 · 未配对", "配对新设备", "共享位置", "远程工作区", "AI 与应用", "设置"]) {
    assert.match(sidebarSource, new RegExp(`t\\("${label}"\\)`));
  }
  // 规划项不占用主导航，仍能在用户明确搜索时看到说明。
  assert.doesNotMatch(sidebarSource, /item\("caps"|算力与工具/);
  assert.match(read("../src/shell/Palette.tsx"), /t\("算力与工具"\), t\("规划中"\).*go\("caps"\).*onlyQuery: true/);
  assert.match(read("../src/pages/CapsPage.tsx"), /t\("算力与工具"\).*PlannedTag/);
  // 待决定的徽标来自真实的来件和配对请求
  assert.match(modelSource, /ctx\.pendingReceiveOffer \? 1 : 0/);
  assert.match(modelSource, /ctx\.pendingPairingRequest \? 1 : 0/);
  // 工具栏：后退、标题、命令面板、发送
  assert.match(toolbarSource, /onClick=\{nav\.back\}/);
  assert.match(toolbarSource, /setPaletteOpen/);
});

test("window drag works on macOS through Tauri drag regions and the start-dragging permission", () => {
  // WKWebView 不认 -webkit-app-region：侧栏顶行和工具栏必须挂 deep 拖动区，宿主放行 start_dragging
  assert.match(sidebarSource, /className="lights" data-tauri-drag-region="deep"/);
  assert.match(toolbarSource, /className="toolbar" data-tauri-drag-region="deep"/);
  const capabilities = JSON.parse(read("../src-tauri/capabilities/default.json"));
  assert.ok(capabilities.permissions.includes("core:window:allow-start-dragging"));
  // Windows WebView2 仍走 CSS 拖动区，滚动容器与按钮保持 no-drag
  assert.match(read("../src/styles/lattice/shell.css"), /\.lights, \.toolbar \{ -webkit-app-region: drag; \}/);
});

test("Send keeps code and pairing available offline and defers the picker until navigation is approved", () => {
  const palette = read("../src/shell/Palette.tsx");
  const pairPage = read("../src/pages/PairPage.tsx");
  assert.match(toolbarSource, /id="sendBtn" onClick=\{onSend\}/);
  assert.match(appSource, /ctx\.composer\.open\(/);
  assert.match(appSource, /inboxOpen && !nav\.prefsOpen && <InboxPanel/);
  const picker = read("../src/shell/DropPicker.tsx");
  assert.match(picker, /t\("用收件码"\)/);
  assert.match(picker, /composer\.minimize\(\); nav\.go\("pair"\)/);
  assert.match(picker, /composer\.pick\("files"\)/);
  assert.match(read("../src/pages/HistoryPage.tsx"), /setPaletteOpen\(true, t\("发送文件给"\)\)/);
  assert.match(palette, /q === nav\.paletteSeed.*return commands\.filter\(c => c\.sendChoice\)/);
  const routes = [...palette.matchAll(/go\("(pair-code|pair)"\),\s*\{[^}]*sendChoice: true/g)];
  assert.deepEqual(routes.map((match) => match[1]), ["pair-code", "pair"]);
  assert.match(appSource, /case "pair-code": return <PairPage [^>]*startWithCode/);
  assert.match(pairPage, /startWithCode \? "code" : "near"/);
  assert.ok(palette.includes('nav.go(`dev:${d.id}`, () => void pickForDraft(ctx, target))'));
  assert.match(navSource, /leave\(\(\) => \{[\s\S]*?setPage\(dest\);[\s\S]*?onProceed\?\.\(\);/);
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

test("destructive confirmations stay readable in both themes and small labels are at least 12px", () => {
  const shell = read("../src/styles/lattice/shell.css");
  const proto = read("../../../docs/prototypes/desktop-panel-a.html");
  const rule = shell.match(/\.btn--danger-solid \{[^\n]+/)[0];
  assert.match(rule, /color: var\(--on-primary\).+background: var\(--danger\)/);
  assert.ok(proto.includes(rule));
  const values = name => [...tokensSource.matchAll(new RegExp("--" + name + ": #([0-9a-f]{6})", "gi"))].map(match => match[1]);
  function luminance(color) {
    return [0, 2, 4].reduce((sum, index, i) => {
      const v = Number.parseInt(color.slice(index, index + 2), 16) / 255;
      return sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    }, 0);
  }
  for (const [text, background, floor] of [["on-primary", "danger", 4.5], ["text", "main", 7], ["text-2", "card", 7], ["text-3", "main", 4.5]]) {
    const fg = values(text), bg = values(background);
    assert.equal(fg.length, 2);
    assert.equal(bg.length, 2);
    for (let i = 0; i < 2; i++) {
      const [lo, hi] = [fg[i], bg[i]].map(luminance).sort((a, b) => a - b);
      assert.ok((hi + 0.05) / (lo + 0.05) >= floor, text + " on " + background);
    }
  }
  for (const file of ["shell", "groups", "pages", "panels", "overlays", "guide", "inbox"]) {
    const css = read("../src/styles/lattice/" + file + ".css");
    assert.doesNotMatch(css, /font-size:\s*(?:[1-9]|10|11)px/);
  }
});

test("device page puts the drop area first, then incoming, route and grants", () => {
  assert.match(sendColumnSource, /className="drop" data-device-drop-id=\{device\.id\}/);
  const heroIdx = devicePageSource.indexOf("<DeviceHero");
  const gridIdx = devicePageSource.indexOf('className="grid2"');
  const sendIdx = devicePageSource.indexOf("<SendColumn");
  const incomingIdx = devicePageSource.indexOf("<IncomingCard");
  const routeIdx = devicePageSource.indexOf("<RouteCard");
  const folderIdx = devicePageSource.indexOf("<OpenToYouCard");
  const grantsIdx = devicePageSource.indexOf("<RulesCard");
  assert.ok(heroIdx !== -1 && heroIdx < gridIdx, "hero sits above the two columns");
  assert.ok(gridIdx < sendIdx && sendIdx < incomingIdx, "the drop area precedes incoming transfers");
  assert.ok(incomingIdx < routeIdx && routeIdx < folderIdx && folderIdx < grantsIdx, "show the peer's shared folder and then local rules");
});

test("settings expose receive mode, relay privacy notice, rate presets, text auto-copy and per-device folders", () => {
  assert.match(networkPane, /updateIrohReceiveMode\(next\)/);
  assert.match(prefsParts, /元数据对中继可见/);
  assert.match(networkPane, /crossNote\(cross\)/);
  assert.match(networkPane, /saveSendLimit\(LIMIT_KBPS\[next\]\)/);
  assert.match(transferPane, /setTextSnippetAutoCopy/);
  assert.match(transferPane, /updateOrganizeByDevice\(next\)/);
});
