import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readJson, sampleCli } from "./fixtures.mjs";

function example(t) {
  const dir = mkdtempSync(join(tmpdir(), "nekolattice-adapter-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "source");
  const output = join(dir, "exports");
  const target = join(dir, "target");
  mkdirSync(source);
  writeFileSync(join(source, "notes.md"), "notes");
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [sampleCli, ...args], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
  }));
  const pack = () => run("export", "--source", source, "--output", output, "--bundle-id", "notes",
    "--name", "Notes", "--type", "workspace");
  const unpack = (root) => run("import-target", "--bundle-root", root, "--target-root", target, "--type", "workspace");
  return { run, pack, unpack, output };
}

test("adapter export does not replace an existing copy or its local notes", (t) => {
  const { pack } = example(t);
  const { bundle_root: root } = pack();
  const notes = join(root, "local.md");
  writeFileSync(notes, "keep");
  assert.throws(pack, /already exists|EEXIST/);
  assert.equal(readFileSync(notes, "utf8"), "keep");
  assert.equal(readFileSync(join(root, "files", "notes.md"), "utf8"), "notes");
});

test("a legacy adapter receipt cannot remove files without original checksums", (t) => {
  const { pack, unpack, run } = example(t);
  const imported = unpack(pack().bundle_root);
  const receipt = readJson(imported.receipt_path);
  delete receipt.imported_files;
  writeFileSync(imported.receipt_path, JSON.stringify(receipt));
  const file = join(imported.target_path, "notes.md");
  writeFileSync(file, "edited");
  const result = run("rollback-target", "--receipt", imported.receipt_path);
  assert.equal(result.status, "blocked");
  assert.equal(result.removed_file_count, 0);
  assert.equal(readFileSync(file, "utf8"), "edited");
});

test("an adapter receipt is consumed once even if the same contents reappear", (t) => {
  const { pack, unpack, run } = example(t);
  const imported = unpack(pack().bundle_root);
  const file = join(imported.target_path, "notes.md");
  assert.equal(run("rollback-target", "--receipt", imported.receipt_path).removed_file_count, 1);
  assert(!existsSync(file));
  writeFileSync(file, "notes");
  for (const path of [imported.receipt_path, join(imported.target_path, ".generic-adapter-latest-import-receipt.json")]) {
    const again = run("rollback-target", "--receipt", path);
    assert.equal(again.status, "blocked");
    assert.equal(again.reason, "already_rolled_back");
  }
  assert.equal(readFileSync(file, "utf8"), "notes");
});
