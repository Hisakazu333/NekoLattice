/* 首页和设备页粘贴纯文字只打开草稿，确认前不暂存、不入队。 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { useAppContext } from "../../context/AppContext";
import { dropBlocked } from "../../context/helpers";
import { pinRecipient } from "../../context/sendDraft";
import { useNav } from "../../shell/nav";
import type { DeviceView } from "../../shell/model";

const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";

/** Leave native paste alone inside editors, popovers and settings. */
export function usePasteText(device: DeviceView | null | "self") {
  const ctx = useAppContext();
  const nav = useNav();
  const latest = useRef({ ctx, nav, device });
  useLayoutEffect(() => {
    latest.current = { ctx, nav, device };
  });
  const enabled = device === "self" || Boolean(device?.nearby);

  useEffect(() => {
    if (!enabled) return;
    const onPaste = (event: ClipboardEvent) => {
      const { ctx: app, nav: shell, device: current } = latest.current;
      if (!current || shell.prefsOpen || shell.paletteOpen || dropBlocked() || event.defaultPrevented) return;
      if (event.clipboardData?.files.length) return;
      if (event.target instanceof Element && event.target.closest(EDITABLE)) return;
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (!text.trim()) return;
      const target = current === "self" ? null : current.nearby;
      const recipient = target ? pinRecipient(target, app.trustedDevices) : null;
      if (current !== "self" && !recipient) return;
      event.preventDefault();
      app.composer.open({ recipient, text });
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [enabled]);
}
