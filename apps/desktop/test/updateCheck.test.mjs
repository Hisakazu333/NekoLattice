import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkForUpdate, PROJECT_URL } from "../src/updateCheck.ts";

test("release navigation uses a stable tag on this project, never a URL supplied by the response", async () => {
  const old = globalThis.fetch;
  let data;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    data = { tag_name: "v1.2.3", html_url: "https://example.invalid/" };
    assert.deepEqual(await checkForUpdate("1.2.2"), {
      tagName: "v1.2.3", url: PROJECT_URL + "/releases/tag/v1.2.3",
    });
    assert.equal(await checkForUpdate("1.2.3"), null);
    for (const flag of ["draft", "prerelease"]) {
      data = { tag_name: "v1.3.0", [flag]: true };
      assert.equal(await checkForUpdate("1.2.3"), null);
    }
    for (const tag_name of ["v1.3.0/extra", "v1.3.0#other", "", null, 12]) {
      data = { tag_name };
      await assert.rejects(checkForUpdate("1.2.3"), /版本标签无效/);
    }
  } finally {
    globalThis.fetch = old;
  }
});

const updateCheck = readFileSync(new URL("../src/updateCheck.ts", import.meta.url), "utf8");
const contextSource = readFileSync(new URL("../src/context/AppContext.tsx", import.meta.url), "utf8");
const updatesSource = readFileSync(new URL("../src/context/updates.ts", import.meta.url), "utf8");
const settingsView = readFileSync(new URL("../src/prefs/AboutPane.tsx", import.meta.url), "utf8");
const privacyPane = readFileSync(new URL("../src/prefs/DataPanes.tsx", import.meta.url), "utf8");
const tauriConf = readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8");
const releaseWorkflow = readFileSync(new URL("../../../.github/workflows/release.yml", import.meta.url), "utf8");

test("update check compares semver correctly", async () => {
  const { isNewerVersion } = await import("../src/updateCheck.ts");
  assert.equal(isNewerVersion("v0.1.2", "0.1.1"), true);
  assert.equal(isNewerVersion("v0.2.0", "0.1.1"), true);
  assert.equal(isNewerVersion("v1.0.0", "0.9.9"), true);
  assert.equal(isNewerVersion("v0.1.1", "0.1.1"), false);
  assert.equal(isNewerVersion("v0.1.0", "0.1.1"), false);
  // 十位补丁号：0.1.10 > 0.1.9（不是字符串比较）
  assert.equal(isNewerVersion("v0.1.10", "0.1.9"), true);
});

test("update check flows end to end", () => {
  // GitHub API 只读 + CSP 显式放行（不放行就白写）
  assert.match(updateCheck, /api\.github\.com\/repos\/Hisakazu333\/NekoLattice\/releases\/latest/);
  assert.match(tauriConf, /connect-src[^"]*https:\/\/api\.github\.com/);
  // 提示不自动下载（自动更新需要签名，后续接 updater）；版本号读宿主，不写死
  assert.match(contextSource, /useUpdateDomain\(desktopRuntime\)/);
  assert.match(contextSource, /updateInfo/);
  assert.match(updatesSource, /checkForUpdate\(version\)/);
  assert.match(updatesSource, /getVersion\(\)/);
  assert.doesNotMatch(updateCheck, /CURRENT_VERSION/);
  // 启动时自动检查可以关掉，关掉后启动不再访问 GitHub
  assert.match(updatesSource, /if \(autoUpdateCheckEnabled\(\)\) void runCheck\(version\)/);
  assert.match(settingsView, /setAutoUpdateCheck/);
  // 设置「关于」有版本行、手动检查与前往下载，并披露会访问 api.github.com
  assert.match(settingsView, /updateInfo/);
  assert.match(settingsView, /checkUpdatesNow/);
  assert.match(settingsView, /前往下载/);
  assert.match(settingsView, /api\.github\.com/);
  assert.match(privacyPane, /api\.github\.com/);
});

test("release workflow builds intel mac too", () => {
  assert.match(releaseWorkflow, /macos-intel:/);
  assert.match(releaseWorkflow, /--target x86_64-apple-darwin/);
  assert.match(releaseWorkflow, /needs: \[macos, macos-intel, windows\]/);
});
