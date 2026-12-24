// 生成界面里的「像素光晕」蒙版：一团柔和的光，用 8×8 拜耳抖动画成方形像素点。
// 用法：node scripts/pixel-halo.mjs
// 输出一条 data URI，贴到 tokens.css 和 desktop-panel-a.html 的 --halo（两处必须相同）。
// 只有透明度，没有颜色；颜色由 CSS 的 --halo-ink 决定，深浅色共用一张图。
import { deflateSync } from "node:zlib";

const COLS = 80;
const ROWS = 40;
const CELL = 12; // 图片按 2 倍像素画，显示成 480×240：一格 6px，其中方点 4px、空隙 2px
const DOT = 8;
const ALPHA = [0, 90, 165, 255];
// 几团叠在一起的光：中心、半径（占宽高的比例）、强度。不对称，看着才不像一个标准椭圆
const LIGHTS = [
  { x: .5, y: .5, rx: .2, ry: .34, a: .95 },
  { x: .34, y: .62, rx: .12, ry: .2, a: .38 },
  { x: .66, y: .36, rx: .12, ry: .2, a: .38 },
];

const bayer = (x, y) => {
  let v = 0;
  for (let bit = 0; bit < 3; bit++) {
    const bx = (x >> bit) & 1;
    const by = (y >> bit) & 1;
    v = v * 4 + ((bx ^ by) * 2 + by);
  }
  return (v + .5) / 64;
};

const light = (x, y) => {
  const u = (x + .5) / COLS;
  const v = (y + .5) / ROWS;
  const sum = LIGHTS.reduce((n, l) => n + l.a * Math.exp(-(((u - l.x) / l.rx) ** 2) - ((v - l.y) / l.ry) ** 2), 0);
  // 靠近图片边缘时收到 0，免得露出一条直边
  const edge = Math.min(1, Math.min(u, 1 - u) / .12) * Math.min(1, Math.min(v, 1 - v) / .16);
  return Math.min(1, sum) * edge;
};

const level = (x, y) => {
  const n = light(x, y);
  if (n * .92 <= bayer(x, y)) return 0;
  return n > .72 ? 3 : n > .38 ? 2 : 1;
};

const width = COLS * CELL;
const height = ROWS * CELL;
const stride = width / 4 + 1; // 每像素 2 位，行首 1 字节滤波类型
const raw = Buffer.alloc(stride * height);
const pad = (CELL - DOT) / 2;
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const inDot = [x % CELL, y % CELL].every((n) => n >= pad && n < pad + DOT);
    const index = inDot ? level(Math.floor(x / CELL), Math.floor(y / CELL)) : 0;
    raw[y * stride + 1 + (x >> 2)] |= index << (6 - (x % 4) * 2);
  }
}

const crc = (buf) => {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c >>> 0;
};
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc(body), body.length + 4);
  return out;
};
const head = Buffer.alloc(13);
head.writeUInt32BE(width, 0);
head.writeUInt32BE(height, 4);
head.set([2, 3, 0, 0, 0], 8); // 2 位调色板
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", head),
  chunk("PLTE", Buffer.alloc(ALPHA.length * 3)),
  chunk("tRNS", Buffer.from(ALPHA)),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
process.stdout.write(`data:image/png;base64,${png.toString("base64")}`);
