import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { EN_DICT as en } from "../src/i18n/en.ts";
import { ZH_TW_DICT as zhTW } from "../src/i18n/zhTW.ts";
import { readTicket } from "../src/pages/pair/ticket.ts";
import { guideSettled, onGuideSettled, settleGuide, waitsForGuide } from "../src/context/firstRun.ts";
import { GUIDE_STEPS, canOpen, deliveredSincePairing, guideStep, linkKind, nextStep, stepPassed, stepsDone } from "../src/pages/welcome/guide.ts";
import { FOLDER_COLS, FOLDER_DOTS, FOLDER_ROWS, folderInk, sketchInk } from "../src/ui/pixelFolder.ts";
import { layoutPixelText } from "../src/ui/pixelFont.ts";
import { SWITCH_COLS, SWITCH_ROWS, switchPart } from "../src/ui/pixelSwitch.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const fresh = { folder: false, receiving: false, visible: true, found: false, paired: false, sent: false, got: false };
const open = { ...fresh, folder: true, receiving: true };
const all = { ...open, found: true, paired: true, sent: true, got: true };

test("the guide starts with the folder and advances only on real state", () => {
  assert.equal(guideStep(fresh), "folder");
  assert.equal(guideStep({ ...fresh, folder: true }), "receive");
  assert.equal(guideStep({ ...open, visible: false }), "receive");
  assert.equal(guideStep(open), "find");
  assert.equal(guideStep({ ...open, found: true }), "pair");
  // 配对过之后，关掉收件、删掉文件夹或对方离线都不会把人打回前面的步骤
  assert.equal(guideStep({ ...fresh, paired: true }), "send");
  // 对方先发来也算收到，但还是要自己发一次
  assert.equal(guideStep({ ...fresh, paired: true, got: true }), "send");
  assert.equal(guideStep({ ...fresh, paired: true, sent: true }), "get");
  assert.equal(guideStep({ ...fresh, paired: true, sent: true, got: true }), "done");
});

test("each tick stands for something that is true right now", () => {
  assert.equal(stepsDone(fresh), 0);
  assert.equal(stepsDone(open), 2);
  assert.equal(stepsDone(all), GUIDE_STEPS.length);
  assert.equal(stepPassed("receive", { ...all, receiving: false }), false, "turning receiving off must take its tick away");
  assert.equal(stepPassed("folder", { ...all, folder: false }), false);
  assert.equal(stepPassed("done", { ...all, got: false }), false);
});

test("finished steps can be reopened, later ones cannot, and Next walks back to the live step", () => {
  assert.deepEqual(GUIDE_STEPS.filter((step) => canOpen(step, fresh)), ["folder"]);
  assert.deepEqual(GUIDE_STEPS.filter((step) => canOpen(step, open)), ["folder", "receive", "find"]);
  assert.deepEqual(GUIDE_STEPS.filter((step) => canOpen(step, all)), [...GUIDE_STEPS]);
  // 刚建好文件夹：下一步就是真实进度，不再停在回看里
  assert.equal(nextStep("folder", { ...fresh, folder: true }), null);
  assert.equal(nextStep("folder", open), "receive");
  assert.equal(nextStep("receive", open), null);
  const walk = [];
  for (let step = "folder"; step; step = nextStep(step, all)) walk.push(step);
  assert.deepEqual(walk, ["folder", "receive", "find", "pair", "send"], "the last step and the finale are one scene");
});

test("only deliveries with this peer, after this pairing, in the right direction count", () => {
  const peer = { device_id: "p", paired_at_ms: 100 };
  const row = { direction: "receive", peer_device_id: "p", updated_at_ms: 200, status: "completed" };
  assert.equal(deliveredSincePairing([row], peer, "receive"), true);
  assert.equal(deliveredSincePairing([row], peer, "send"), false);
  assert.equal(deliveredSincePairing([{ ...row, updated_at_ms: 50 }], peer, "receive"), false);
  assert.equal(deliveredSincePairing([{ ...row, peer_device_id: "other" }], peer, "receive"), false);
  assert.equal(deliveredSincePairing([{ ...row, status: "failed" }], peer, "receive"), false);
  assert.equal(deliveredSincePairing([row], null, "receive"), false);
});

test("the stage plays the scene that matches the step", () => {
  const idle = { code: false, online: false, sending: false };
  assert.equal(linkKind("folder", idle), "folder");
  assert.equal(linkKind("receive", idle), "off");
  assert.equal(linkKind("find", idle), "search");
  assert.equal(linkKind("pair", idle), "found");
  assert.equal(linkKind("pair", { ...idle, code: true }), "code");
  assert.equal(linkKind("send", idle), "away");
  assert.equal(linkKind("send", { ...idle, online: true }), "linked");
  assert.equal(linkKind("send", { ...idle, online: true, sending: true }), "send");
  assert.equal(linkKind("get", { ...idle, online: true }), "wait");
  assert.equal(linkKind("get", idle), "away");
  assert.equal(linkKind("get", { ...idle, online: true, closed: true }), "off", "nothing can arrive while receiving is off");
  assert.equal(linkKind("get", { ...idle, online: true, taking: true }), "take");
  assert.equal(linkKind("done", idle), "done");
  // 回看：演的是现在的真实状态
  assert.equal(linkKind("receive", { ...idle, passed: true }), "search");
  assert.equal(linkKind("find", { ...idle, passed: true }), "found");
  assert.equal(linkKind("pair", { ...idle, online: true, passed: true }), "linked");
});

test("the first launch leaves the folder and receiving to the guide until it is settled", (t) => {
  const store = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => { if (previous) Object.defineProperty(globalThis, "localStorage", previous); else delete globalThis.localStorage; });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) } });
  assert.equal(guideSettled(), false);
  assert.equal(waitsForGuide(true, guideSettled()), true);
  // 文件夹早就在的人（升级上来的）照常自动打开收件
  assert.equal(waitsForGuide(false, false), false);
  let told = 0;
  const stop = onGuideSettled(() => { told += 1; });
  settleGuide();
  settleGuide();
  stop();
  assert.equal(told, 1);
  assert.equal(store.get("nekolattice.guide"), "1");
  assert.equal(waitsForGuide(true, guideSettled()), false, "skipping must bring back automatic receiving");
  const app = read("../src/context/AppContext.tsx");
  assert.match(app, /if \(receiveSession\) \{ autoReceiveStarted\.current = true; return; \}/);
  assert.match(app, /if \(waitsForGuide\(noFolderAtLaunch\.current, settled\)\) return;/);
});

test("the folder step creates the real folder and shows where it is", () => {
  const settings = read("../src/context/settings.ts");
  assert.match(settings, /createReceiveDir[\s\S]*?receive_dir_is_default\) await invokeCommand<string>\("use_default_receive_dir"\)/);
  assert.match(read("../src-tauri/src/commands/settings.rs"), /receive_dir_ready: receive_dir\.is_dir\(\)/);
  assert.match(read("../src/pages/WelcomePage.tsx"), /tildePath\(ctx\.receiveDir\)/);
});

test("a first file is accepted in the guide only from the identity that was paired", () => {
  const panels = read("../src/pages/welcome/panels.tsx");
  assert.match(panels, /security_mode === "authenticated_encrypted_session"[\s\S]*?sameFingerprint\(offer\.sender_public_key_fingerprint, peer\.fingerprint\)/);
  assert.match(panels, /\{known\s*\? <button[^>]*disabled=\{busy\} onClick=\{\(\) => void ctx\.respondReceiveOffer\(true\)\}/);
});

test("the pixel folder is a full grid with a sketch and a blink", () => {
  const seen = new Set(FOLDER_DOTS.map((dot) => `${dot.x},${dot.y}`));
  assert.equal(seen.size, FOLDER_DOTS.length);
  assert.ok(FOLDER_DOTS.every((dot) => dot.x >= 0 && dot.x < FOLDER_COLS && dot.y >= 0 && dot.y < FOLDER_ROWS && /^#[0-9A-F]{6}$/.test(dot.color)));
  assert.ok(FOLDER_DOTS.some((dot) => dot.blink !== dot.color));
  // 减少动效时草图是静止的，眼睛一直睁着
  for (const dot of FOLDER_DOTS) {
    assert.equal(sketchInk(dot, dot.x, dot.y, 0, false), sketchInk(dot, dot.x, dot.y, 5000, false));
    assert.equal(folderInk(dot, 0, false), dot.color);
  }
});

test("the big switch slides its knob from left to right", () => {
  const knob = (slide) => {
    const cells = [];
    for (let y = 0; y < SWITCH_ROWS; y++) for (let x = 0; x < SWITCH_COLS; x++) if (switchPart(x, y, slide) === "knob") cells.push(x);
    return [Math.min(...cells), Math.max(...cells)];
  };
  const [left, right] = [knob(0), knob(1)];
  assert.ok(left[1] < SWITCH_COLS / 2 && right[0] >= SWITCH_COLS / 2);
  assert.equal(left[0], SWITCH_COLS - 1 - right[1]);
});

test("every hexadecimal pairing code can be drawn, and all characters differ", () => {
  const shapes = [..."0123456789ABCDEF"].map((char) => JSON.stringify(layoutPixelText(char)?.dots));
  assert.equal(shapes.includes(undefined), false);
  assert.equal(new Set(shapes).size, 16);
  assert.equal(layoutPixelText("3FA-9B2")?.cols, 39);
  // 画不了的字符返回 null，连线台改用普通文字，配对码不能凭空消失
  assert.equal(layoutPixelText("3FA 9B2"), null);
  assert.match(read("../src/pages/link/LinkStage.tsx"), /code && !layoutPixelText\(code\)/);
});

async function withPixelField(check) {
  let resized = () => {};
  class Observer { constructor(run) { this.run = run; } observe(target) { this.target = target; if (target === host) resized = this.run; } disconnect() {} }
  const host = { style: { setProperty() {} }, getBoundingClientRect: () => ({ width: 900, height: 400 }), querySelector: () => null };
  const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
  // 没有样式约束的画布：显示尺寸就是像素尺寸，量自己就会一轮轮翻倍
  const canvas = { parentElement: host, style: {}, width: 300, height: 150, getContext: () => ctx, getBoundingClientRect() { return { width: this.width, height: this.height }; } };
  const media = new EventTarget();
  let reduced = false;
  let pending = null;
  const stubs = {
    window: { devicePixelRatio: 2, matchMedia: (query) => {
      assert.equal(query, "(prefers-reduced-motion: reduce)");
      return media;
    } },
    document: { documentElement: {} },
    getComputedStyle: () => ({ getPropertyValue: () => "#000" }),
    MutationObserver: Observer, ResizeObserver: Observer,
    requestAnimationFrame: (fn) => { pending = fn; return 1; },
    cancelAnimationFrame: () => { pending = null; }
  };
  const before = Object.fromEntries(Object.keys(stubs).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(stubs)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  try {
    const { createPixelField } = await import("../src/ui/pixelField.ts");
    const field = createPixelField(canvas, () => !reduced);
    try {
      check({
        canvas, field, resized,
        changeMotion(value) { reduced = value; media.dispatchEvent(new Event("change")); },
        hasFrame: () => pending !== null,
        frame(now) {
          assert.ok(pending, "expected an animation frame");
          const draw = pending;
          pending = null;
          draw(now);
        }
      });
    } finally {
      field.destroy();
    }
  } finally {
    for (const [key, old] of Object.entries(before)) { if (old) Object.defineProperty(globalThis, key, old); else delete globalThis[key]; }
  }
}

test("the pixel field sizes itself from its frame, never from its own canvas", async () => {
  await withPixelField(({ canvas, resized }) => {
    for (let i = 0; i < 5; i++) resized();
    assert.deepEqual([canvas.width, canvas.height], [1800, 800]);
    assert.equal(canvas.style.position, "absolute");
  });
});

test("live motion changes stop and restart a waiting scene without navigating", async () => {
  await withPixelField(({ field, changeMotion, hasFrame, frame }) => {
    field.set({ mode: "search", pct: 0, code: null, hub: false });
    frame(100);
    assert.ok(hasFrame());
    changeMotion(true);
    frame(200);
    assert.equal(hasFrame(), false);
    changeMotion(false);
    frame(300);
    assert.ok(hasFrame());
    field.destroy();
    changeMotion(true);
    assert.equal(hasFrame(), false, "a removed field must not schedule another frame");
  });
});

test("the folder, the switch and an incoming file keep moving, and stop when motion is reduced", async () => {
  await withPixelField(({ field, changeMotion, hasFrame, frame }) => {
    let now = 100;
    for (const next of [{ mode: "folder", built: false }, { mode: "folder", built: true }, { mode: "off" }, { mode: "wait" }, { mode: "take", pct: 40 }]) {
      field.set({ pct: 0, code: null, hub: false, ...next });
      frame(now += 100);
      frame(now += 100);
      assert.ok(hasFrame(), `${next.mode} should keep playing`);
    }
    changeMotion(true);
    frame(now += 100);
    assert.equal(hasFrame(), false);
  });
});

test("a receive code says who it is and which way it goes", () => {
  const node = "3f9a1c77be20d4456a8810fe92cd37ab6e015d4f88b3a7c2e90f1b64d5a2c831";
  // 字段名和百分号编码跟宿主 connection_ticket.rs 的 to_code 一致
  const rest = "device_id=d9;name=%E5%AE%B6%E9%87%8C%20Mac;kind=desktop;platform=macos;fingerprint=a1b2";
  assert.deepEqual(readTicket(` nekodrop-v1;transport=iroh;node=${node};relay=https:%2F%2Frelay.example%2F;${rest}\n`), { way: "wan", relay: true, deviceId: "d9", name: "家里 Mac", platform: "macos" });
  assert.equal(readTicket(`nekodrop-v1;transport=iroh;node=${node};${rest}`)?.relay, false);
  assert.equal(readTicket(`nekodrop-v1;transport=tcp;host=192.168.1.20;port=45821;${rest}`)?.way, "lan");
  assert.equal(readTicket("192.168.1.20:45821")?.way, "lan");
});

test("text that the host would refuse never lights up the stage", () => {
  for (const bad of ["", "hello", "http://example.com", "192.168.1.20:0", "192.168.1.20:70000", "nekodrop-v2;transport=tcp;host=a;port=1", "nekodrop-v1;transport=tcp;host=;port=45821", "nekodrop-v1;transport=tcp;host=127.0.0.1;port=0", "nekodrop-v1;transport=iroh;node=zz", "nekodrop-v1;transport=iroh", "nekodrop-v1;transport=tcp;host=a;port=1;name=%E5%"]) {
    assert.equal(readTicket(bad), null, bad);
  }
});

test("cross-network codes always carry the relay disclosure", () => {
  const source = read("../src/pages/pair/CodeLink.tsx");
  assert.match(source, /ticket\.way === "wan" && <p[^>]*>.*只转发密文，但看得到 IP 和连接时间/);
});

test("every sentence in the guide and on the pairing page has an English and a Traditional Chinese entry", () => {
  const source = ["WelcomePage.tsx", "PairPage.tsx", "welcome/panels.tsx", "link/LinkStage.tsx", "link/status.ts", "link/panels.tsx", "pair/CodeLink.tsx"].map((file) => read(`../src/pages/${file}`).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")).join("\n");
  const keys = new Set([...source.matchAll(/"([^"\n]*[\u4e00-\u9fff][^"\n]*)"/g)].map((match) => match[1]));
  assert.ok(keys.size > 25);
  for (const key of keys) {
    assert.ok(en[key], `en 缺少：${key}`);
    assert.ok(zhTW[key], `zhTW 缺少：${key}`);
  }
});
