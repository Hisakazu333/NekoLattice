import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const helpersSource = readFileSync(new URL("../src/context/helpers.ts", import.meta.url), "utf8");
const contextSource = readFileSync(new URL("../src/context/send.ts", import.meta.url), "utf8");
const devicePageSource = readFileSync(new URL("../src/pages/DevicePage.tsx", import.meta.url), "utf8");
const pasteSource = readFileSync(new URL("../src/pages/device/hooks.ts", import.meta.url), "utf8");
const dropZoneSource = readFileSync(new URL("../src/pages/device/SendColumn.tsx", import.meta.url), "utf8");
const runningSource = readFileSync(new URL("../src/pages/tasks/RunCards.tsx", import.meta.url), "utf8");
const tauriSource = readFileSync(new URL("../src/tauri.ts", import.meta.url), "utf8");
const mainSource = readFileSync(new URL("../src-tauri/src/main.rs", import.meta.url), "utf8");
const sendCommandsSource = readFileSync(new URL("../src-tauri/src/commands/send.rs", import.meta.url), "utf8");

test("helpers expose send queue primitives", () => {
  assert.match(helpersSource, /export interface QueuedSend/);
  assert.match(helpersSource, /export function enqueueSend/);
  assert.match(helpersSource, /export function dequeueSend/);
  assert.match(helpersSource, /export function queuedSendLabel/);
  // 队列上限存在且为 20
  const cap = helpersSource.match(/MAX_SEND_QUEUE = (\d+)/);
  assert.ok(cap, "MAX_SEND_QUEUE should be defined");
  assert.equal(Number(cap[1]), 20);
});

test("queuedSendLabel summarizes paths", async () => {
  const { queuedSendLabel } = await import("../src/context/helpers.ts");
  assert.equal(queuedSendLabel("/tmp/a.txt"), "a.txt");
  assert.equal(queuedSendLabel("/tmp/a.txt\n/tmp/b.txt"), "a.txt 等 2 项");
  assert.equal(queuedSendLabel(""), "空传输");
  // Windows 分隔符也能取末段
  assert.equal(queuedSendLabel("C:\\Users\\me\\笔记.md"), "笔记.md");
});

test("enqueue caps at 20 and dequeue returns head and rest", async () => {
  const { enqueueSend, dequeueSend } = await import("../src/context/helpers.ts");
  const entry = (id) => ({
    id,
    kind: "device",
    target: "device-1",
    pathsText: "/tmp/a.txt",
    label: "a.txt",
    enqueuedAtMs: 1
  });
  let queue = [];
  for (let i = 0; i < 30; i++) queue = enqueueSend(queue, entry(`q-${i}`));
  assert.equal(queue.length, 20);
  const { head, rest } = dequeueSend(queue);
  assert.equal(head.id, "q-0");
  assert.equal(rest.length, 19);
  const empty = dequeueSend([]);
  assert.equal(empty.head, null);
});

test("context wires queue lifecycle", () => {
  // 忙线入队 + 空闲出队 + 可取消/清空
  assert.match(contextSource, /enqueueSend\(current, entry\)/);
  assert.match(contextSource, /dequeueSend\(sendQueue\)/);
  assert.match(contextSource, /function cancelQueuedSend/);
  assert.match(contextSource, /function clearSendQueue/);
  // 文本快送走 stage_text_snippet
  assert.match(contextSource, /"stage_text_snippet"/);
  assert.match(contextSource, /sendCurrentTransfer\(destination: Destination, paths: string\[\], text: string, confirmedAt = Date\.now\(\)\)/);
  assert.match(contextSource, /collectPayload\(paths, text, value =>\s*invokeCommand<string>\("stage_text_snippet", \{ text: value \}\)/);
});

test("paste prepares a snippet for the selected device and waits for manual confirmation", () => {
  // 原型投递区写着「或按 ⌘V 粘贴文字」：设备页真的接管粘贴
  assert.match(devicePageSource, /usePasteText\(device\)/);
  assert.match(dropZoneSource, /t\("或按 \{key\} 粘贴文字"\)/);
  assert.match(dropZoneSource, /keyLabel\("V"\)/);
  assert.match(pasteSource, /addEventListener\("paste", onPaste\)/);
  assert.match(pasteSource, /removeEventListener\("paste", onPaste\)/);
  // 只在设备在线、焦点不在输入框、设置和命令面板都没开时接管
  assert.match(pasteSource, /enabled = device === "self" \|\| Boolean\(device\?\.nearby\)/);
  assert.match(pasteSource, /if \(!enabled\) return;/);
  assert.match(pasteSource, /if \(current !== "self" && !recipient\) return;/);
  assert.match(pasteSource, /clipboardData\?\.files\.length/);
  assert.match(pasteSource, /shell\.prefsOpen \|\| shell\.paletteOpen/);
  assert.match(pasteSource, /event\.target\.closest\(EDITABLE\)/);
  assert.match(pasteSource, /if \(!text\.trim\(\)\) return;/);
  // 存成文字片段后走真实发送（忙线时由发送队列接住）
  assert.match(pasteSource, /pinRecipient\(target, app\.trustedDevices\)/);
  assert.match(pasteSource, /app\.composer\.open\(\{ recipient, text \}\)/);
  assert.doesNotMatch(pasteSource, /stage_text_snippet|sendDroppedPathsTo|sendCurrentTransfer/);
  const draft = readFileSync(new URL("../src/shell/DropPicker.tsx", import.meta.url), "utf8");
  assert.match(draft, /ctx\.sendCurrentTransfer\(destination, batch\.paths, batch\.text, confirmedAt\)/);
  assert.match(draft, /disabled=\{!valid\} onClick=\{\(\) => void submit\(\)\}/);
  assert.match(contextSource, /dispatchSend\("device", device\.id, payload/);
});

test("queue state is visible and cancellable", () => {
  assert.match(runningSource, /queued\.map\(\(entry\)/);
  assert.match(runningSource, /ctx\.cancelQueuedSend\(entry\.id\)/);
  assert.match(runningSource, /ctx\.clearSendQueue\(\)/);
  assert.match(runningSource, /t\("排队等发"\)/);
  assert.match(dropZoneSource, /entry\.target === device\.id && !entry\.inFlight/);
  assert.match(dropZoneSource, /ctx\.cancelQueuedSend\(entry\.id\)/);
});

test("rust side registers text snippet staging", () => {
  assert.match(mainSource, /commands::stage_text_snippet/);
  assert.match(sendCommandsSource, /pub fn stage_text_snippet/);
  assert.match(sendCommandsSource, /MAX_TEXT_SNIPPET_BYTES/);
  assert.match(tauriSource, /"stage_text_snippet"/);
});
