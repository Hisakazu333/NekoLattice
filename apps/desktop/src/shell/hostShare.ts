/* 本机作为被控端的共享状态（Rust `RemoteAccessHostStatus`）。「这台电脑」的共享磁贴、设备页「你给它的」
   和设置里的远程工作区读同一份，任何一处改了其余立刻跟上。默认全部关闭（#296）：配对不授予远程访问。 */
import { useEffect, useSyncExternalStore } from "react";
import { invokeCommand, isTauriRuntime } from "../tauri";

export interface HostShare {
  enabled: boolean;
  listening: boolean;
  port: number;
  shared_root: string | null;
  shared_root_label: string | null;
  terminal_enabled: boolean;
  active_terminals: number;
  error: string | null;
}

export type HostShareCommand =
  | "set_remote_access_enabled"
  | "select_remote_access_shared_root"
  | "clear_remote_access_shared_root"
  | "set_remote_access_terminal_enabled";

let current: HostShare | null = null;
const listeners = new Set<() => void>();

function publish(next: HostShare) {
  current = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export async function refreshHostShare(): Promise<HostShare | null> {
  if (!isTauriRuntime()) return null;
  const next = await invokeCommand<HostShare>("get_remote_access_host_status");
  publish(next);
  return next;
}

/** 执行一条共享设置命令，宿主回的新状态直接发给所有读它的地方 */
export async function runHostShare(command: HostShareCommand, args?: Record<string, unknown>): Promise<HostShare> {
  const next = await invokeCommand<HostShare>(command, args);
  publish(next);
  return next;
}

export function useHostShare(): HostShare | null {
  const status = useSyncExternalStore(subscribe, () => current, () => null);
  useEffect(() => {
    refreshHostShare().catch(() => undefined);
  }, []);
  return status;
}
