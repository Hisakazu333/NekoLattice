import { useEffect, useSyncExternalStore } from "react";
import { isTauriRuntime, invokeCommand } from "../tauri";
import { liveCopy, type CopyControl, type CopyTask } from "../pages/workspace/copy";
import { createCopyMonitor } from "./copyMonitor";

const monitor = createCopyMonitor(() => invokeCommand<CopyTask[]>("workspace_copy_tasks"));

export function useWorkspaceTaskMonitor() {
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const stop = monitor.connect();
    window.addEventListener("focus", monitor.refresh);
    return () => {
      window.removeEventListener("focus", monitor.refresh);
      stop();
    };
  }, []);
}

export function useWorkspaceTasks() {
  return useSyncExternalStore(monitor.subscribe, monitor.get);
}

export function useWorkspaceCount() {
  return useSyncExternalStore(monitor.subscribe, () => monitor.get().filter(liveCopy).length);
}

export function useCopyPicker() {
  return useSyncExternalStore(monitor.subscribe, monitor.picking);
}

export function submitCopy(request: { id: string } & Record<string, unknown>) {
  return monitor.start(request.id, () => invokeCommand<string | null>("remote_access_copy_file", { request }));
}

export async function controlCopy(id: string, action: CopyControl) {
  try {
    return await invokeCommand<boolean>("control_workspace_copy", { id, action });
  } finally {
    monitor.refresh();
  }
}
