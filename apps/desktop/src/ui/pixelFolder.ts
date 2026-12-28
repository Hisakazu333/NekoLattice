/* 带猫脸的像素文件夹，和访达里 NekoLattice 文件夹的图标是同一个形象（src-tauri/icons/folder）。
   引导里先是一张虚线草图，建好以后由像素拼出来；拼好的小号挂在这台电脑旁边（ui/HomeFolder.tsx）。 */

// b 后片 r 亮边 f 前片 w 毛 e 耳朵和鼻子 k 眼睛和嘴
const ROWS = [
  "..bbbbbbbb..............",
  ".bbbbbbbbbb.............",
  ".bbbbbbbbbbbbbbbbbbbbbb.",
  ".bbbbbbbbbbbbbbbbbbbbbb.",
  "rrrrrrrrrrrrrrrrrrrrrrrr",
  "ffffffffffffffffffffffff",
  "fffffwwffffffffffwwfffff",
  "fffffwewffffffffwewfffff",
  "fffffweewwwwwwwweewfffff",
  "fffffwwwwwwwwwwwwwwfffff",
  "ffffwwwwwwwwwwwwwwwwffff",
  "ffffwwwkkwwwwwwkkwwwffff",
  "ffffwwkwwkwwwwkwwkwwffff",
  "ffffwwwwwwweewwwwwwwffff",
  "ffffwwwwwkwkkwkwwwwwffff",
  "fffffwwwwwkwwkwwwwwfffff",
  "ffffffwwwwwwwwwwwwffffff",
  "ffffffffffffffffffffffff",
  ".ffffffffffffffffffffff."
];
const PAINT: Record<string, string> = { b: "#7467D6", r: "#A99DF6", f: "#4F43B0", w: "#F0EBFF", e: "#A48FF0", k: "#241B62" };
/** 前片和脸的下半截暗一档，有点体积 */
const SHADE: Record<string, string> = { f: "#40358F", w: "#DDD4FB" };
const SHADE_FROM = 13;
/** 眨眼：弯弯的眼睛压成一条线 */
const BLINK: Record<string, string> = {};
for (const x of [7, 8, 15, 16]) { BLINK[`${x},11`] = PAINT.w; BLINK[`${x},12`] = PAINT.k; }

export interface FolderDot { x: number; y: number; color: string; blink: string; edge: boolean; face: boolean }

const at = (x: number, y: number) => ROWS[y]?.[x] ?? ".";
export const FOLDER_COLS = ROWS[0].length;
export const FOLDER_ROWS = ROWS.length;
export const FOLDER_DOTS: FolderDot[] = ROWS.flatMap((row, y) => [...row].flatMap((kind, x) => {
  if (kind === ".") return [];
  const color = (y >= SHADE_FROM && SHADE[kind]) || PAINT[kind];
  const edge = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].includes(".");
  return [{ x, y, color, blink: BLINK[`${x},${y}`] ?? color, edge, face: kind === "w" || kind === "e" }];
}));

/** 草图：外框的虚线慢慢往前走，猫脸淡淡透出来，一道亮光扫过去。返回用第几档浅色，null 就不画 */
export function sketchInk(dot: FolderDot, x: number, y: number, now: number, animated: boolean): "a" | "b" | "c" | null {
  if (dot.edge) return (dot.x + dot.y * 2 + (animated ? 600 - Math.floor(now / 110) % 6 : 0)) % 6 < 4 ? "c" : null;
  if (animated && (now / 24 - x - y + 9000) % 150 < 10) return "b";
  if (dot.face) return "b";
  return (x + y) % 2 === 0 ? "a" : null;
}

/** 建好的文件夹每隔一会儿眨一下眼 */
export function folderInk(dot: FolderDot, now: number, animated: boolean): string {
  return animated && now % 2900 < 150 ? dot.blink : dot.color;
}
