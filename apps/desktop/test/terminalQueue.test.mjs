import assert from "node:assert/strict";
import { test } from "node:test";
import { terminalQueue } from "../src/pages/workspace/terminalQueue.ts";

const flush = () => new Promise(resolve => setImmediate(resolve));

test("PTY keys and Ctrl-C preserve wire order across batches and resizes", async () => {
  const delivered = [];
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  const queue = terminalQueue(async action => { delivered.push(action); await waiting; }, assert.fail);
  queue.push({ input: "a" });
  queue.push({ input: "你" });
  queue.push({ input: "好" });
  queue.push({ cols: 80, rows: 25 });
  queue.push({ cols: 99, rows: 30 });
  queue.push({ input: "\x03" });
  assert.deepEqual(delivered, [{ input: "a" }]);
  release();
  await flush();
  assert.deepEqual(delivered, [
    { input: "a" }, { input: "你好" }, { cols: 99, rows: 30 }, { input: "\x03" }
  ]);
});

test("closing or replacing a PTY drops queued keys and ignores its late error", async () => {
  const writes = [];
  const errors = [];
  const first = terminalQueue(async action => { writes.push(action.input); throw Error("disconnected"); }, e => errors.push(e));
  first.push({ input: "one" });
  first.push({ input: "stale" });
  first.close();
  first.push({ input: "two" });
  const other = terminalQueue(async action => { writes.push(action.input); }, assert.fail);
  other.push({ input: "new" });
  await flush();
  assert.deepEqual(writes, ["one", "new"]);
  assert.deepEqual(errors, []);
});

test("the terminal measures UTF-8 bytes and never forwards half an oversized paste", async () => {
  const writes = [];
  const errors = [];
  const queue = terminalQueue(async a => { writes.push(Buffer.byteLength(a.input)); }, e => errors.push(e.message));
  queue.push({ input: "a" });
  queue.push({ input: "猫".repeat(21845) });
  queue.push({ input: "!" });
  queue.push({ input: "b" });
  await flush();
  assert.deepEqual(writes, [1, 65536, 1]);
  queue.push({ input: "🐈".repeat(16385) });
  queue.push({ input: "\r" });
  assert.deepEqual(errors, ["终端输入超过 64 KiB"]);
  assert.deepEqual(writes, [1, 65536, 1]);
});
