/* 本机作为被控端的共享状态（Rust `RemoteAccessHostStatus`）。「这台电脑」的共享磁贴、设备页「你给它的」
   和设置里的远程工作区读同一份，任何一处改了其余立刻跟上。默认全部关闭（#296）：配对不授予远程访问。 */
import { useEffect, useSyncExternalStore } from "react";
import { invokeCommand, isTauriRuntime } from "../tauri";

import { availableFolder, createHostShareState, type HostShare, type HostShareCommand } from "./hostShareState";
export type { HostShareCommand, HostShare } from "./hostShareState";
export { availableFolder } from "./hostShareState";

const store = createHostShareState();
let mounted = 0;

export function refreshHostShare() {
  if (!isTauriRuntime()) return;
  return store.refresh(() => invokeCommand<HostShare>("get_remote_access_host_status"));
}

export function runHostShare(command: HostShareCommand, args?: Record<string, unknown>) {
  return store.change(() => invokeCommand<HostShare>(command, args));
}

export function useHostShare() {
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  useEffect(() => {
    if (!isTauriRuntime()) return;
    if (++mounted === 1) window.addEventListener("focus", refreshHostShare);
    void refreshHostShare();
    return () => {
      if (--mounted === 0) window.removeEventListener("focus", refreshHostShare);
    };
  }, []);
  const shared = availableFolder(state.host);
  const unavailable = !!state.host?.enabled && (!state.host.listening || !!state.host.error);
  return { ...state, shared, unavailable };
}
