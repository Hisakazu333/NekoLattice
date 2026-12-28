// Validate local release inputs or the three downloaded CI artifacts.
// Run from the repository root. No GitHub credentials or network required.
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function checkVersions(tag, tauri, desktop, lock, packages) {
  if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(tag)) {
    throw new Error("Expected a release tag such as v0.2.0");
  }
  const version = tag.slice(1);
  if (tauri.productName !== "NekoLattice") {
    throw new Error("tauri.conf.json: expected product name NekoLattice");
  }
  const versions = [
    ["tauri.conf.json", tauri.version],
    ["apps/desktop/package.json", desktop.version],
    ["package-lock.json (apps/desktop)", lock.packages["apps/desktop"]?.version],
    ...packages.map(pkg => [pkg.name, pkg.version])
  ];
  if (!packages.some(pkg => pkg.name === "nekolattice-desktop")) {
    throw new Error("Missing nekolattice-desktop in Cargo workspace");
  }
  for (const [source, value] of versions) {
    if (value !== version) throw new Error(source + ": expected " + version + ", found " + value);
  }
  return ["aarch64.dmg", "x64.dmg", "x64-setup.exe"].map(
    suffix => [tauri.productName, version, suffix].join("_")
  );
}

export function checkNotes(tag, notes) {
  if (!notes.startsWith("# NekoLattice " + tag + "\n") ||
      !/^## [^\n]*\p{Script=Han}/mu.test(notes) ||
      !/^## [a-zA-Z]/m.test(notes)) {
    throw new Error("Expected a matching title and Chinese and English sections in " + tag + ".md");
  }
}

export function checkInstallers(directory, expected) {
  const actual = new Set(readdirSync(directory));
  for (const name of expected) {
    if (!actual.delete(name)) throw new Error("Missing installer: " + name);
    const file = lstatSync(join(directory, name));
    if (!file.isFile() || file.size === 0) throw new Error("Invalid or empty installer: " + name);
  }
  if (actual.size) throw new Error("Unexpected release files: " + [...actual].join(", "));
}

function main(tag, directory) {
  const json = path => JSON.parse(readFileSync(path, "utf8"));
  // Cargo resolves version.workspace, which a regex against a single manifest misses.
  const { packages } = JSON.parse(execFileSync("cargo", [
    "metadata", "--offline", "--locked", "--no-deps", "--format-version", "1"
  ], { encoding: "utf8" }));
  const names = checkVersions(tag, json("apps/desktop/src-tauri/tauri.conf.json"),
    json("apps/desktop/package.json"), json("package-lock.json"), packages);
  checkNotes(tag, readFileSync("docs/release-notes/" + tag + ".md", "utf8").replaceAll("\r\n", "\n"));
  if (directory) checkInstallers(directory, names);
  console.log("Verified " + tag + (directory ? " and installers in " + directory : " release inputs"));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2], process.argv[3]);
}
