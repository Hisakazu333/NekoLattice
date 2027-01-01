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

function prose(notes) {
  let fence;
  return notes.split(/\r?\n/).filter(line => {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!marker) return !fence;
    if (!fence) fence = marker[1];
    else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined;
    return false;
  }).join("\n");
}

export function checkNotes(tag, notes, directory = "docs/release-notes") {
  if (!notes.startsWith("# NekoLattice " + tag + "\n") ||
      !/^## [^\n]*\p{Script=Han}/mu.test(notes) ||
      !/^## [a-zA-Z]/m.test(notes)) {
    throw new Error("Expected a matching title and Chinese and English sections in " + tag + ".md");
  }

  // Release pages cannot resolve links relative to docs/release-notes.
  for (const [, href] of prose(notes).matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = /(?:^|\/)(v\d+\.\d+\.\d+(?:-[\w.-]+)?)\.md#([^#]+)$/.exec(href);
    if (!target) continue;
    const [, version, anchor] = target;
    const prefix = "https://github.com/Hisakazu333/NekoLattice/blob/" + version + "/docs/release-notes/";
    if (!href.startsWith(prefix + version + ".md#")) {
      throw new Error("Use a tagged release note link: " + href);
    }
    const body = prose(readFileSync(join(directory, version + ".md"), "utf8"));
    const headings = [...body.matchAll(/^#{1,6} +(.+)$/gm)];
    if (!headings.some(([, title]) =>
      title.trim().toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").replaceAll(" ", "-") === decodeURIComponent(anchor))) {
      throw new Error("Missing release note heading: " + href);
    }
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
