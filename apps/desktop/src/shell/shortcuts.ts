/** Keep the established desktop key bindings. Names are displayed in Settings and the palette. */
export const shortcuts = {
  n: "新传输", "1": "新传输", "2": "设备与配对", "3": "记录", "4": "远程工作区", "5": "设置",
  "\\": "收件栏", k: "搜索或跳转", ",": "设置", "[": "后退", "]": "前进"
} as const;
export type Shortcut = keyof typeof shortcuts;

export function shortcutFor(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "isComposing" | "repeat">): Shortcut | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing || event.repeat) return null;
  const key = event.key.toLowerCase();
  return Object.hasOwn(shortcuts, key) ? key as Shortcut : null;
}
