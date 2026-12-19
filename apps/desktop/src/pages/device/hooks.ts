/* 设备页的三个副作用：问对方开放了哪个共享文件夹、读本机共享状态、⌘V 粘贴文字直接发给这台设备。
   都只调用宿主已有的命令。 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { errorMessage } from "../../context/helpers";
import { invokeCommand, isTauriRuntime } from "../../tauri";
import { useNav } from "../../shell/nav";
import type { DeviceView } from "../../shell/model";

export type ShareState =
  | { phase: "loading" }
  | { phase: "none" }
  | { phase: "open"; label: string };

/** 对方有没有开放共享文件夹：只在它在线时问；没开放、出错都算没有 */
export function useDeviceShare(id: string, online: boolean): ShareState {
  const [state, setState] = useState<ShareState>(online ? { phase: "loading" } : { phase: "none" });

  useEffect(() => {
    if (!online || !isTauriRuntime()) {
      setState({ phase: "none" });
      return;
    }
    let active = true;
    setState({ phase: "loading" });
    invokeCommand<{ root_label: string }>("remote_access_get_workspace", { deviceId: id })
      .then((info) => {
        if (active) setState(info.root_label ? { phase: "open", label: info.root_label } : { phase: "none" });
      })
      .catch(() => {
        if (active) setState({ phase: "none" });
      });
    return () => { active = false; };
  }, [id, online]);

  return state;
}

/** 本机作为被控端的共享状态，对应 Rust `RemoteAccessHostStatus` 里用得到的几项 */
export interface HostShare {
  enabled: boolean;
  shared_root_label: string | null;
  terminal_enabled: boolean;
}

export function useHostShare(): HostShare | null {
  const [status, setStatus] = useState<HostShare | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    invokeCommand<HostShare>("get_remote_access_host_status")
      .then((next) => { if (active) setStatus(next); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  return status;
}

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
      if (!current || !target || shell.prefsOpen || shell.paletteOpen) return;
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
