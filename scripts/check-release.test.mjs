import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkInstallers, checkNotes, checkVersions } from "./check-release.mjs";

const tag = "v0.2.0";
const version = "0.2.0";
const args = [
  tag, { version, productName: "NekoLattice" }, { version },
  { packages: { "apps/desktop": { version } } },
  [{ name: "nekolattice-desktop", version }, { name: "nekolattice-core", version }]
];
const files = ["NekoLattice_0.2.0_aarch64.dmg", "NekoLattice_0.2.0_x64.dmg", "NekoLattice_0.2.0_x64-setup.exe"];

test("release inputs must agree with the Git tag including inherited Cargo versions", () => {
  assert.deepEqual(checkVersions(...args), files);
  assert.throws(() => checkVersions(tag, { version, productName: "NekoDrop" }, ...args.slice(2)), /product name/);
  assert.throws(() => checkVersions("v0.2.1", ...args.slice(1)), /tauri.conf.json/);
  assert.throws(() => checkVersions("v0.2.0/other", ...args.slice(1)), /release tag/);
  for (const select of [a => a[1], a => a[2], a => a[3].packages["apps/desktop"], a => a[4][0], a => a[4][1]]) {
    const copy = structuredClone(args);
    select(copy).version = "0.1.1";
    assert.throws(() => checkVersions(...copy), /expected 0.2.0, found 0.1.1/);
  }
});

test("an old title or a placeholder cannot substitute for bilingual release notes", () => {
  const notes = "# NekoLattice v0.2.0\n\n## 升级\n\n安装。\n\n## Upgrade\n\nInstall.";
  checkNotes(tag, notes);
  assert.throws(() => checkNotes("v0.2.1", notes), /title/);
  assert.throws(() => checkNotes(tag, ""), /title/);
  assert.throws(() => checkNotes(tag, "# NekoLattice v0.2.0\n\nNotes pending."), /sections/);
  assert.throws(() => checkNotes(tag, notes.slice(0, notes.indexOf("## Upgrade"))), /sections/);
  assert.throws(() => checkNotes(tag, notes.replace("## 升级", "## Update")), /sections/);
});

test("upgrade links use tags and point to existing headings", t => {
  const dir = mkdtempSync(join(tmpdir(), "nekolattice-notes-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const prefix = "https://github.com/Hisakazu333/NekoLattice/blob/v0.2.0/docs/release-notes/";
  const zh = "v0.2.0.md#从-nekodrop-升级";
  const en = "v0.2.0.md#upgrading-from-nekodrop";
  const check = links => checkNotes("v0.2.1",
    "# NekoLattice v0.2.1\n## 中文\n## English\n" + links, dir);
  const links = "[升级](" + prefix + zh + ") [Upgrade](" + prefix + en + ")";
  assert.throws(() => check("[升级](" + zh + ")"), /tagged/);
  assert.throws(() => check(links), /ENOENT/);
  const file = join(dir, "v0.2.0.md");
  writeFileSync(file, "## 从 NekoDrop 升级\n");
  assert.throws(() => check(links), /Missing release note heading/);
  writeFileSync(file, "## 从 NekoDrop 升级\n## Upgrading from NekoDrop\n");
  check(links + "\n```md\n[example](" + en + ")\n```");
});

test("require all three nonempty installers and reject leftover files before checksumming", t => {
  const dir = mkdtempSync(join(tmpdir(), "nekolattice-release-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const write = (name, data) => writeFileSync(join(dir, name), data);
  for (const name of files) write(name, "artifact");
  checkInstallers(dir, files);
  for (const name of files) {
    rmSync(join(dir, name));
    assert.throws(() => checkInstallers(dir, files), /Missing installer/);
    write(name, "");
    assert.throws(() => checkInstallers(dir, files), /empty installer/);
    write(name, "artifact");
  }
  write("NekoLattice_0.1.1_x64-setup.exe", "old");
  assert.throws(() => checkInstallers(dir, files), /Unexpected release files/);
});
