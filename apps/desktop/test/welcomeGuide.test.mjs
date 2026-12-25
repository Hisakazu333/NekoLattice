import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { EN_DICT as en } from "../src/i18n/en.ts";
import { ZH_TW_DICT as zhTW } from "../src/i18n/zhTW.ts";
import { readTicket } from "../src/pages/pair/ticket.ts";
import { guideStep, linkKind, stepsDone } from "../src/pages/welcome/guide.ts";
import { layoutPixelText } from "../src/ui/pixelFont.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const fresh = { receiving: false, visible: true, found: false, paired: false, sent: false };

test("the guide advances only on real state", () => {
  assert.equal(guideStep(fresh), "receive");
  assert.equal(guideStep({ ...fresh, receiving: true, visible: false }), "receive");
  assert.equal(guideStep({ ...fresh, receiving: true }), "find");
  assert.equal(guideStep({ ...fresh, receiving: true, found: true }), "pair");
  // 配对过之后，关掉收件或对方离线都不会把人打回前面的步骤
  assert.equal(guideStep({ ...fresh, paired: true }), "send");
  assert.equal(guideStep({ ...fresh, paired: true, sent: true }), "done");
  assert.deepEqual(["receive", "find", "pair", "send", "done"].map(stepsDone), [0, 1, 2, 3, 4]);
});

test("the stage plays the scene that matches the step", () => {
  const idle = { code: false, online: false, sending: false };
  assert.equal(linkKind("receive", idle), "off");
  assert.equal(linkKind("find", idle), "search");
  assert.equal(linkKind("pair", idle), "found");
  assert.equal(linkKind("pair", { ...idle, code: true }), "code");
  assert.equal(linkKind("send", idle), "away");
  assert.equal(linkKind("send", { ...idle, online: true }), "linked");
  assert.equal(linkKind("send", { ...idle, online: true, sending: true }), "send");
  assert.equal(linkKind("done", idle), "done");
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
  const source = ["WelcomePage.tsx", "PairPage.tsx", "link/LinkStage.tsx", "link/panels.tsx", "pair/CodeLink.tsx"].map((file) => read(`../src/pages/${file}`).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")).join("\n");
  const keys = new Set([...source.matchAll(/"([^"\n]*[\u4e00-\u9fff][^"\n]*)"/g)].map((match) => match[1]));
  assert.ok(keys.size > 25);
  for (const key of keys) {
    assert.ok(en[key], `en 缺少：${key}`);
    assert.ok(zhTW[key], `zhTW 缺少：${key}`);
  }
});
