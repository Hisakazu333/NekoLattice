/* 「先打开收件」那一幕中间的大开关，样子和侧栏底部的收件开关一样，让人认得出是同一个。 */
export const SWITCH_COLS = 36;
export const SWITCH_ROWS = 18;
const KNOB = 10;

/** 圆角方块：r 是圆角占几格 */
const inside = (x: number, y: number, w: number, h: number, r: number) => {
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const dx = Math.max(r - x, x - (w - 1 - r), 0);
  const dy = Math.max(r - y, y - (h - 1 - r), 0);
  return dx * dx + dy * dy <= (r + .5) ** 2;
};

/** slide：滑块从左（0）滑到右（1）；返回这一格属于哪个部件 */
export function switchPart(x: number, y: number, slide: number): "edge" | "fill" | "knob" | null {
  if (!inside(x, y, SWITCH_COLS, SWITCH_ROWS, 6)) return null;
  const left = 4 + Math.round((SWITCH_COLS - 8 - KNOB) * slide);
  if (inside(x - left, y - 4, KNOB, KNOB, 2)) return "knob";
  return inside(x - 2, y - 2, SWITCH_COLS - 4, SWITCH_ROWS - 4, 4) ? "fill" : "edge";
}
