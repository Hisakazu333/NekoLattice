/* 连线台的像素场：一张画布，格子和光晕、进度条同一套（4px 方点、2px 空隙），亮暗用拜耳抖动。
   文件夹那一幕的点阵在 ui/pixelFolder.ts。只有「正在等」「正在传」会一直动，其余状态动完就停，画布不再重画；减少动效时直接画最后的样子。 */
import { FOLDER_COLS, FOLDER_DOTS, FOLDER_ROWS, folderInk, sketchInk, type FolderDot } from "./pixelFolder.ts";
import { PIXEL_KEY, layoutPixelText } from "./pixelFont.ts";
import { SWITCH_COLS, SWITCH_ROWS, switchPart } from "./pixelSwitch.ts";

/** key：等对方的收件码；dial：正在连对方。别的和引导页的步骤一一对应（pages/welcome/guide.ts） */
export type FieldMode = "folder" | "wait" | "take" | "off" | "search" | "found" | "code" | "linked" | "away" | "send" | "done" | "key" | "dial";
/** hub：线要经过中继，中间画一个节点；built：文件夹建好了没有；cheers：值得庆祝的事做成了几件，多一件就放一次烟花 */
export interface FieldState { mode: FieldMode; pct: number; code: string | null; hub: boolean; built?: boolean; cheers?: number }
export interface PixelFieldHandle { set: (next: FieldState) => void; measure: () => void; destroy: () => void }

interface Spot { x: number; y: number }
type From = "l" | "m" | "r";
interface Ring { from: From; born: number; life: number; reach: number }
/** 飞行中的像素：path 收 0–1 的进度，返回所在格子 */
interface Spark { born: number; life: number; color: string; big?: boolean; path: (p: number) => Spot }
interface GlyphDot { from: Spot; to: Spot; delay: number; folder?: FolderDot }

const CELL = 6;
const DOT = 4;
const FRAME_MS = 1000 / 30;
const FLY_MS = 620;
const HUB = 7;
/** 收件打开的那一下：开关滑过去再散开，一共多久 */
const FLIP_MS = 1000;
const LOOPING: ReadonlySet<FieldMode> = new Set(["folder", "off", "search", "found", "code", "send", "wait", "take", "key", "dial"]);
/** 每种状态下：左边的光、右边的光、中间的线 */
const TARGET: Record<FieldMode, readonly [number, number, number]> = {
  folder: [0, 0, 0], wait: [.5, .95, 1], take: [.3, .95, 1],
  off: [0, 0, 0], search: [.95, 0, 0], found: [.95, .85, 1], code: [.7, .7, 0],
  linked: [.95, .95, 1], away: [.95, 0, 0], send: [.95, .3, 1], done: [1, 1, 1],
  key: [.8, 0, 0], dial: [.95, .4, 1]
};

const BAYER = Array.from({ length: 64 }, (_, i) => {
  let v = 0;
  for (let bit = 0; bit < 3; bit++) {
    const x = ((i % 8) >> bit) & 1;
    const y = ((i >> 3) >> bit) & 1;
    v = v * 4 + ((x ^ y) * 2 + y);
  }
  return (v + .5) / 64;
});
const easeOut = (p: number) => 1 - (1 - p) ** 3;
const mix = (a: number, b: number, p: number) => a + (b - a) * p;

export function createPixelField(canvas: HTMLCanvasElement, motionOn: () => boolean): PixelFieldHandle {
  const ctx = canvas.getContext("2d");
  // 尺寸只跟外框走，画布脱离排版：按画布自己量的话，改一次像素尺寸就会把自己撑大一轮，直到内存耗尽
  const host = canvas.parentElement ?? canvas;
  canvas.style.position = "absolute";
  let cols = 0;
  let rows = 0;
  let l: Spot = { x: 0, y: 0 };
  let r: Spot = { x: 0, y: 0 };
  let m: Spot = { x: 0, y: 0 };
  let toL = new Float32Array(0);
  let toR = new Float32Array(0);
  let toM = new Float32Array(0);
  let ink: Record<string, string> = {};
  let state: FieldState | null = null;
  /** 左光、右光、线、中继、中间的光（文件夹背后） */
  let glow = [0, 0, 0, 0, 0];
  /** 文件夹占住的格子，光晕绕开它 */
  let taken: Uint8Array | null = null;
  let fill = 0;
  let rings: Ring[] = [];
  let sparks: Spark[] = [];
  let glyph: GlyphDot[] = [];
  let glyphAt = 0;
  let flipAt = -Infinity;
  let nextRing = 0;
  let nextPacket = 0;
  let raf = 0;
  let last = 0;

  const readInk = () => {
    const css = getComputedStyle(canvas);
    const pick = (name: string) => css.getPropertyValue(name).trim();
    ink = { a: pick("--px-1"), b: pick("--px-2"), c: pick("--px-3"), line: pick("--accent"), track: pick("--px-1"), text: pick("--text"), violet: pick("--c-violet"), amber: pick("--c-amber"), edge: pick("--switch-edge"), on: pick("--on"), knob: pick("--on-knob") };
  };

  const measure = () => {
    const box = host.getBoundingClientRect();
    if (!ctx || !box.width) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(box.width * ratio);
    canvas.height = Math.round(box.height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    cols = Math.ceil(box.width / CELL);
    rows = Math.ceil(box.height / CELL);
    const spot = (key: string): Spot => {
      // 用排版位置，不用 getBoundingClientRect：设备弹出来的动画还在播时，后者量到的是歪的
      const el = host.querySelector<HTMLElement>(`[data-anchor="${key}"]`);
      if (!el) return { x: key === "self" ? cols * .2 : cols * .8, y: rows / 2 };
      let left = el.offsetWidth / 2;
      let top = el.offsetHeight / 2;
      for (let at: Element | null = el; at instanceof HTMLElement && at !== host; at = at.offsetParent) { left += at.offsetLeft; top += at.offsetTop; }
      return { x: left / CELL, y: top / CELL };
    };
    l = spot("self");
    r = spot("peer");
    m = { x: Math.round((l.x + r.x) / 2), y: Math.round(l.y) };
    // 百分比、中继名字这些字要对着线放，线的高度告诉样式表
    host.style.setProperty("--gd-y", `${m.y * CELL + CELL / 2}px`);
    toL = new Float32Array(cols * rows);
    toR = new Float32Array(cols * rows);
    toM = new Float32Array(cols * rows);
    for (let i = 0; i < cols * rows; i++) {
      const x = i % cols;
      const y = Math.floor(i / cols);
      toL[i] = Math.hypot(x - l.x, (y - l.y) * 1.15);
      toR[i] = Math.hypot(x - r.x, (y - r.y) * 1.15);
      toM[i] = Math.hypot(x - m.x, (y - m.y) * 1.15);
    }
    if (state) layGlyph(state, false);
    wake();
  };

  const around = (spot: Spot): Spot => {
    const turn = Math.random() * Math.PI * 2;
    const far = 6 + Math.random() * 9;
    return { x: spot.x + Math.cos(turn) * far, y: spot.y + Math.sin(turn) * far * .8 };
  };
  /** 文件夹：放得下就放大一倍。建好的那一下，像素从四周飞来，从下往上垒起来 */
  const layFolder = (fly: boolean) => {
    const zoom = rows >= FOLDER_ROWS * 2 + 6 && cols >= FOLDER_COLS * 2 + 8 ? 2 : 1;
    const x0 = Math.round(m.x - FOLDER_COLS * zoom / 2);
    const y0 = Math.max(1, Math.round(m.y - FOLDER_ROWS * zoom / 2));
    const mask = new Uint8Array(cols * rows);
    glyph = FOLDER_DOTS.flatMap((dot) => Array.from({ length: zoom * zoom }, (_, i) => {
      const to = { x: x0 + dot.x * zoom + i % zoom, y: y0 + dot.y * zoom + Math.floor(i / zoom) };
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (to.x + dx >= 0 && to.x + dx < cols) mask[(to.y + dy) * cols + to.x + dx] = 1;
      const turn = Math.random() * Math.PI * 2;
      const from = { x: to.x + Math.cos(turn) * cols * .5, y: to.y + Math.sin(turn) * rows * .9 };
      return { from: fly ? from : to, to, delay: fly ? (FOLDER_ROWS - dot.y) * 26 + Math.random() * 220 : 0, folder: dot };
    }));
    taken = mask;
    glyphAt = performance.now();
  };
  const layGlyph = (now: FieldState, fly: boolean) => {
    taken = null;
    if (now.mode === "folder") { layFolder(fly && now.built === true); return; }
    const key = now.mode === "key";
    const text = key ? PIXEL_KEY : now.code ? layoutPixelText(now.code) : null;
    if (!text) { glyph = []; return; }
    // 两台设备之间放得下就放大一倍：一个笔画点用 2×2 格
    const zoom = r.x - l.x - 24 >= text.cols * 2 ? 2 : 1;
    const x0 = Math.round((l.x + r.x) / 2 - text.cols * zoom / 2);
    const y0 = Math.round(l.y - text.rows * zoom / 2);
    glyph = text.dots.flatMap((dot) => Array.from({ length: zoom * zoom }, (_, i) => {
      const to = { x: x0 + dot.x * zoom + i % zoom, y: y0 + dot.y * zoom + Math.floor(i / zoom) };
      // 配对码从两台设备身上飞出来拼到一起；钥匙从下面的输入框升上来
      const start = key ? { x: m.x + (Math.random() - .5) * 60, y: rows + Math.random() * 8 } : around(Math.random() < .5 ? l : r);
      return { from: fly ? start : to, to, delay: fly ? dot.x * 11 + Math.random() * 120 : 0 };
    }));
    glyphAt = performance.now();
  };
  const ring = (from: From, life = 1500, reach = cols * .82, wait = 0) => { rings.push({ from, born: performance.now() + wait, life, reach }); };
  const beam = () => ({ x0: Math.round(l.x + 15), x1: Math.round(r.x - 15), y: Math.round(l.y) });

  const packet = (now: number, back = false) => {
    const { x0, x1, y } = beam();
    const [start, end] = back ? [x1 + 5, x0 - 6] : [x0 - 5, x1 + 6];
    const bow = 2 - Math.random() * 16;
    // 有中继时分两跳：每个包都在中间的节点上落一下
    const hops = state?.hub ? 2 : 1;
    sparks.push({ born: now, life: 780 + Math.random() * 420, color: Math.random() < .7 ? ink.line : ink.c, big: Math.random() < .6, path: (p) => ({ x: mix(start, end, p), y: y + Math.abs(Math.sin(p * Math.PI * hops)) * bow }) });
  };
  /** 拨号：一束光沿着线冲过去，经过中继时中继亮一圈，到了对面再敲一下 */
  const comet = (now: number) => {
    const { x0, x1, y } = beam();
    for (let i = 0; i < 21; i++) sparks.push({ born: now + Math.floor(i / 3) * 34, life: 760, color: i < 9 ? ink.line : i < 15 ? ink.c : ink.b, big: true, path: (p) => ({ x: mix(x0, x1, p), y: y + (i % 3) - 1 }) });
    if (state?.hub) ring("m", 900, cols * .2, 340);
    ring("r", 900, cols * .22, 740);
  };
  /** 建好的文件夹拆成像素，飞进左边那台电脑 */
  const moveIn = (now: number) => {
    glyph.forEach(({ to, folder }, i) => {
      if (!folder || i % 3) return;
      const lift = 6 + Math.random() * 14;
      sparks.push({ born: now + Math.random() * 260, life: 560 + Math.random() * 160, color: folder.color, big: i % 2 === 0, path: (p) => ({ x: mix(to.x, l.x, p * p), y: mix(to.y, l.y, p) - Math.sin(p * Math.PI) * lift }) });
    });
    ring("l", 1000, cols * .4, 640);
  };
  const burst = (now: number) => {
    const paint = [ink.line, ink.c, ink.violet, ink.amber];
    for (let i = 0; i < 150; i++) {
      const at = i % 2 ? r : { x: (l.x + r.x) / 2, y: l.y };
      const turn = Math.random() * Math.PI * 2;
      const speed = 8 + Math.random() * 24;
      sparks.push({ born: now + Math.random() * 90, life: 800 + Math.random() * 700, color: paint[(i >> 1) % paint.length], big: i % 3 === 0, path: (p) => ({ x: at.x + Math.cos(turn) * speed * easeOut(p), y: at.y + Math.sin(turn) * speed * .7 * easeOut(p) + 11 * p * p }) });
    }
  };

  const set = (next: FieldState) => {
    const before = state;
    state = next;
    const now = performance.now();
    if (before?.mode !== next.mode) {
      if (motionOn()) {
        if (before?.mode === "code" || (before?.mode === "key" && next.mode !== "search")) {
          glyph.forEach(({ to }, i) => sparks.push({ born: now + (i % 12) * 14, life: 520, color: ink.text, path: (p) => ({ x: mix(to.x, r.x, p * p), y: mix(to.y, r.y, p) }) }));
        }
        if (before?.mode === "folder" && before.built) moveIn(now);
        if (before?.mode === "off" && next.mode !== "folder") flipAt = now;
        if (next.mode === "search") nextRing = now + (before?.mode === "folder" ? 900 : before?.mode === "off" ? 420 : 0);
        if (next.mode === "found") { ring("r", 1100, cols * .45, before?.mode === "key" ? 480 : 0); nextRing = now + 2200; }
        if (next.mode === "dial") nextRing = now + 120;
        if (next.mode === "linked" && before) { ring("l", 1000, cols * .5); ring("r", 1000, cols * .5); }
      }
      if (next.mode !== "code") { glyph = []; taken = null; }
    }
    if (before && motionOn() && ((next.mode === "done" && before.mode !== "done") || (next.cheers ?? 0) > (before.cheers ?? 0))) burst(now);
    const opened = (mode: FieldMode) => next.mode === mode && before?.mode !== mode;
    const built = next.mode === "folder" && next.built === true && !before?.built;
    if ((next.code && next.code !== before?.code) || opened("key") || opened("folder") || built) layGlyph(next, motionOn());
    if (built && motionOn()) ring("m", 1300, cols * .6, 980);
    wake();
  };

  const dot = (x: number, y: number, color: string) => {
    if (!ctx) return;
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x) * CELL + 1, Math.round(y) * CELL + 1, DOT, DOT);
  };

  /** 中继节点：一颗菱形，外圈有一段亮光绕着转 */
  const drawHub = (now: number, size: number, animated: boolean) => {
    for (let dy = -size; dy <= size; dy++) for (let dx = -size; dx <= size; dx++) {
      const far = Math.abs(dx) + Math.abs(dy);
      if (far > size || (far < size - 1 && far > 2)) continue;
      const turn = (Math.atan2(dy, dx) / (Math.PI * 2) + 2 - (now / 1600) % 1) % 1;
      dot(m.x + dx, m.y + dy, far <= 2 || !animated || turn > .55 ? ink.violet : ink.b);
    }
  };

  /** 收件关着：中间一个大开关，滑块隔一会儿往右探一下。打开后滑到底，再散成像素点 */
  const drawSwitch = (now: number, animated: boolean) => {
    const off = state?.mode === "off";
    const p = off ? 0 : (now - flipAt) / FLIP_MS;
    if (p >= 1) return;
    const nudge = animated && off ? Math.max(0, Math.sin(now / 420)) ** 6 * .12 : 0;
    const slide = off ? nudge : easeOut(Math.min(1, p / .4));
    const fade = Math.max(0, (p - .5) / .5);
    const on = slide > .5;
    const x0 = Math.round(m.x - SWITCH_COLS / 2);
    const y0 = Math.round(m.y - SWITCH_ROWS / 2);
    for (let y = 0; y < SWITCH_ROWS; y++) for (let x = 0; x < SWITCH_COLS; x++) {
      const part = switchPart(x, y, slide);
      if (!part || (part === "fill" && !on) || BAYER[(y % 8) * 8 + (x % 8)] < fade) continue;
      dot(x0 + x, y0 + y, part === "knob" ? (on ? ink.knob : ink.edge) : on ? ink.on : ink.edge);
    }
  };

  const draw = (now: number, animated: boolean) => {
    if (!ctx || !state) return;
    ctx.clearRect(0, 0, cols * CELL, rows * CELL);
    const gx = glyph.map((g) => g.to.x);
    const gy = glyph.map((g) => g.to.y);
    const quiet = glyph.length && !taken ? { x0: Math.min(...gx) - 2, x1: Math.max(...gx) + 2, y0: Math.min(...gy) - 2, y1: Math.max(...gy) + 2 } : null;
    const live = rings.filter((item) => item.born <= now).map((item) => { const p = (now - item.born) / item.life; return { far: item.from === "l" ? toL : item.from === "r" ? toR : toM, r: p * item.reach, a: (1 - p) * .8 }; });
    const hub = Math.round(HUB * glow[3]);
    const inHub = (x: number, y: number, pad: number) => hub > 1 && Math.abs(x - m.x) + Math.abs(y - m.y) <= hub + pad;
    for (let i = 0; i < cols * rows; i++) {
      const x = i % cols;
      const y = Math.floor(i / cols);
      if (quiet && x >= quiet.x0 && x <= quiet.x1 && y >= quiet.y0 && y <= quiet.y1) continue;
      if (taken?.[i] || inHub(x, y, 2)) continue;
      let v = glow[0] * Math.exp(-((toL[i] / 14) ** 2)) + glow[1] * Math.exp(-((toR[i] / 14) ** 2)) + (glow[4] > .01 ? glow[4] * Math.exp(-((toM[i] / 27) ** 2)) : 0);
      for (const wave of live) {
        const off = (wave.far[i] - wave.r) / 2.6;
        if (off > -3 && off < 3) v += wave.a * Math.exp(-off * off);
      }
      if (v <= BAYER[(y % 8) * 8 + (x % 8)]) continue;
      dot(x, y, v > .72 ? ink.c : v > .36 ? ink.b : ink.a);
    }
    if (glow[2] > .02) {
      const { x0, x1, y } = beam();
      const reach = x0 + (x1 - x0) * glow[2];
      const back = state.mode === "take";
      const done = fill > .004 ? (x1 - x0) * fill : -1;
      // 等对方发过来：一串「<」朝这边走
      const march = state.mode === "wait" ? Math.floor(now / 70) % 14 : null;
      for (let x = x0; x <= Math.min(x1, reach); x++) for (let row = -1; row <= 1; row++) {
        if (inHub(x, y + row, 1)) continue;
        const lit = (back ? x1 - x : x - x0) <= done;
        const arrow = march !== null && (x - Math.abs(row) + march) % 14 < 3;
        dot(x, y + row, lit ? ink.line : arrow ? ink.c : ink.track);
      }
    }
    for (const spark of sparks) {
      const p = (now - spark.born) / spark.life;
      if (p < 0 || p >= 1) continue;
      const at = spark.path(p);
      dot(at.x, at.y, spark.color);
      if (spark.big) { dot(at.x + 1, at.y, spark.color); dot(at.x, at.y + 1, spark.color); dot(at.x + 1, at.y + 1, spark.color); }
    }
    if (hub > 1) drawHub(now, hub, animated);
    if (state.mode === "off" || (animated && now - flipAt < FLIP_MS)) drawSwitch(now, animated);
    // 钥匙在等人：上下浮一格，一道亮光扫过去
    const key = state.mode === "key" && animated;
    const bob = key ? Math.round(Math.sin(now / 520)) : 0;
    const age = now - glyphAt;
    const built = state.built === true;
    glyph.forEach((g) => {
      const p = animated ? Math.max(0, Math.min(1, (age - g.delay) / FLY_MS)) : 1;
      if (g.folder) {
        const sketch = !built || p < 1 ? sketchInk(g.folder, g.to.x, g.to.y, now, animated) : null;
        if (sketch) dot(g.to.x, g.to.y, ink[sketch]);
        if (built && p > 0) dot(mix(g.from.x, g.to.x, easeOut(p)), mix(g.from.y, g.to.y, easeOut(p)), folderInk(g.folder, now, animated));
        return;
      }
      const shine = key && (now / 28 - g.to.x - g.to.y + 4000) % 90 < 9;
      dot(mix(g.from.x, g.to.x, easeOut(p)), mix(g.from.y, g.to.y, easeOut(p)) + bob, shine ? ink.c : ink.text);
    });
  };

  const step = (now: number) => {
    raf = 0;
    if (!state) return;
    if (now - last < FRAME_MS - 2) { raf = requestAnimationFrame(step); return; }
    // 过渡按经过的时间走，掉帧时不会拖着残影慢慢退
    const dt = Math.min(now - last, 120);
    last = now;
    const target = TARGET[state.mode];
    // 收的那一头随进度亮起来
    const part = state.pct / 100;
    const mid = state.mode !== "folder" ? 0 : state.built ? 1.1 : .5;
    const goal = [state.mode === "take" ? mix(.3, 1, part) : target[0], state.mode === "send" ? mix(.3, 1, part) : target[1], target[2], state.hub ? 1 : 0, mid];
    // 线先是空的（找到了、还没配对），配对成功填满，发文件时按真实进度走
    const full = state.mode === "send" || state.mode === "take" ? part : state.mode === "linked" || state.mode === "done" ? 1 : 0;
    if (!motionOn()) {
      glow = goal;
      fill = full;
      rings = [];
      sparks = [];
      nextRing = 0;
      nextPacket = 0;
      glyphAt = -Infinity;
      flipAt = -Infinity;
      draw(now, false);
      return;
    }
    glow = glow.map((value, i) => value + (goal[i] - value) * (1 - Math.exp(-dt / 240)));
    fill += (full - fill) * (1 - Math.exp(-dt / 190));
    if (state.mode === "search" && now >= nextRing) { ring("l", 2100, cols * .95); nextRing = now + 1050; }
    if (state.mode === "found" && now >= nextRing) { ring("r", 1900, cols * .3); nextRing = now + 2400; }
    if (state.mode === "code" && now >= nextRing) { ring("l", 1700, cols * .3); ring("r", 1700, cols * .3); nextRing = now + 1700; }
    if (state.mode === "dial" && now >= nextRing) { comet(now); nextRing = now + 1250; }
    if (state.mode === "wait" && now >= nextRing) { ring("r", 1900, cols * .3); nextRing = now + 2400; }
    if ((state.mode === "send" || state.mode === "take") && now >= nextPacket) { for (let i = 0; i < 2; i++) packet(now, state.mode === "take"); nextPacket = now + 70; }
    rings = rings.filter((item) => now - item.born < item.life);
    sparks = sparks.filter((item) => now - item.born < item.life);
    draw(now, true);
    const settling = glow.some((value, i) => Math.abs(value - goal[i]) > .004) || Math.abs(fill - full) > .004 || (glyph.length > 0 && now - glyphAt < 1600) || now - flipAt < FLIP_MS;
    if (LOOPING.has(state.mode) || settling || rings.length || sparks.length) raf = requestAnimationFrame(step);
  };
  function wake() { if (!raf) raf = requestAnimationFrame(step); }

  const theme = new MutationObserver(() => { readInk(); wake(); });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-motion"] });
  // 减少动效时没有下一帧。系统切回正常动效并不会修改页面属性，需要主动唤醒。
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  reducedMotion?.addEventListener("change", wake);
  // 刚挂上时观察器会先报一次同样的尺寸，那次不重排，免得打断正在飞的像素
  let seen = "";
  const size = new ResizeObserver(() => {
    const box = host.getBoundingClientRect();
    const next = `${box.width}x${box.height}`;
    if (next !== seen) measure();
    seen = next;
  });
  size.observe(host);
  readInk();
  measure();
  const start = host.getBoundingClientRect();
  seen = `${start.width}x${start.height}`;

  function destroy() {
    reducedMotion?.removeEventListener("change", wake);
    cancelAnimationFrame(raf);
    theme.disconnect();
    size.disconnect();
    state = null;
  }

  return { set, measure, destroy };
}
