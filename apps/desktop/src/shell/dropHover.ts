/* 原生拖文件经过可投递的位置时高亮它（原型 dragover → .is-over）：侧栏的在线设备行、设备页的投递区。
   松手发送仍由 AppContext 的拖放处理（同样按 data-device-drop-id 命中）；这里只管「经过时」的视觉提示。
   Tauri 给的是物理像素坐标，要按 devicePixelRatio 换算成 CSS 像素再找元素。 */
import { useEffect } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { isTauriRuntime } from "../tauri";

export function dropZoneAt(position: { x: number; y: number }, ratio: number): Element | null {
  const scale = ratio || 1;
  return document.elementFromPoint(position.x / scale, position.y / scale)?.closest("[data-device-drop-id]") ?? null;
}

export function useDropHover() {
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    let current: Element | null = null;
    const clear = () => { current?.classList.remove("is-over"); current = null; };

    getCurrentWebview().onDragDropEvent((event) => {
      const payload = event.payload;
      if (payload.type === "enter" || payload.type === "over") {
        const zone = dropZoneAt(payload.position, window.devicePixelRatio);
        if (zone === current) return;
        clear();
        if (zone) { zone.classList.add("is-over"); current = zone; }
        return;
      }
      clear();
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    }).catch(() => undefined);

    return () => {
      disposed = true;
      unlisten?.();
      clear();
    };
  }, []);
}
