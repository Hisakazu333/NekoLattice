import assert from "node:assert/strict";
import { test } from "node:test";
import { canDownload, copyAction, copyPercent } from "../src/pages/workspace/copy.ts";

const file = { path: "src/new.bin", name: "new.bin", size: 370000, modified_at_ms: 42, is_file: true, is_symlink: false, is_directory: false };

test("the workspace picker receives only a remote selection, never a local source or target", () => {
  assert.deepEqual(copyAction("src"), { direction: "upload", directory: "src" });
  assert.deepEqual(copyAction("src", file), { direction: "download", path: file.path, size: file.size, modified_at_ms: 42 });
});

test("an unsaved draft, a stale menu, a special file or a changed listing cannot download the old selection", () => {
  assert.equal(canDownload([file], file, null), true);
  assert.equal(canDownload([file], file, "other"), true);
  assert.equal(canDownload([file], file, file.path), false);
  assert.equal(canDownload([], file, null), false);
  for (const patch of [{ size: -1 }, { size: 2 ** 54 }, { is_symlink: true }, { is_directory: true }, { is_file: false }]) {
    const invalid = { ...file, ...patch };
    assert.equal(canDownload([invalid], invalid, null), false);
  }
  for (const patch of [{ size: 1 }, { modified_at_ms: 43 }, { is_file: false }, { name: "other" }, { path: "dst/new.bin" }]) {
    assert.equal(canDownload([{ ...file, ...patch }], file, null), false);
  }
});

test("the progress bar waits for verification before reporting completion", () => {
  const percent = (phase, bytes, total = 10) => copyPercent({ phase, bytes, total, name: "a" });
  assert.equal(percent("pick", 0), null);
  assert.equal(percent("transfer", 0, 0), null);
  assert.deepEqual([percent("transfer", 3), percent("transfer", 10), percent("verify", 2), percent("verify", 10), percent("publish", 10)], [15, 50, 60, 99, 99]);
  assert.equal(copyPercent({ phase: "publish", state: "completed", bytes: 10, total: 10, name: "a" }), 100);
  assert.equal(copyPercent({ phase: "publish", state: "completed", bytes: 0, total: 0, name: "empty" }), 100);
});
