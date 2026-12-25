/* 设备页的副作用：⌘V 粘贴文字直接发给这台设备。只调用宿主已有的命令。 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { useAppContext } from "../../context/AppContext";
import { dropBlocked, errorMessage } from "../../context/helpers";
import { invokeCommand } from "../../tauri";
import { useNav } from "../../shell/nav";
import type { DeviceView } from "../../shell/model";

const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";

/** 原型投递区的「或按 ⌘V 粘贴文字」：在这台在线设备的页面上粘贴纯文字，存成文字片段直接发给它。
    焦点在输入框里、设置或命令面板开着时不接管。 */
export function usePasteText(device: DeviceView | null) {
  const ctx = useAppContext();
  const nav = useNav();
  const latest = useRef({ ctx, nav, device });
  useLayoutEffect(() => {
    latest.current = { ctx, nav, device };
  });
  const online = Boolean(device?.nearby);

  useEffect(() => {
    if (!online) return;
    const onPaste = (event: ClipboardEvent) => {
      const { ctx: app, nav: shell, device: current } = latest.current;
      const target = current?.nearby;
      if (!current || !target || shell.prefsOpen || shell.paletteOpen || dropBlocked() || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest(EDITABLE)) return;
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (!text.trim()) return;
      event.preventDefault();
      void (async () => {
        try {
          const path = await invokeCommand<string>("stage_text_snippet", { text });
          shell.toast(app.t("开始把文字发给 {name}", { name: current.name }));
          await app.sendDroppedPathsTo(target, [path]);
        } catch (error) {
          app.setError(errorMessage(error));
        }
      })();
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [online]);
}
