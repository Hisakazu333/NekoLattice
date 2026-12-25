import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { invokeCommand } from "../../tauri";
import type { ToastOptions } from "../../shell/nav";
import { canDownload, copyAction, type CopyProgress, type CopyStatus } from "./copy";
import type { RemoteDirectory, RemoteEntry, Translate } from "./types";
import { errText } from "./utils";

interface Options {
  deviceId: string;
  deviceName: string;
  fingerprint: string;
  grantId?: string;
  writable: boolean;
  rootLabel: string;
  dir: RemoteDirectory | null;
  dirtyPath: string | null;
  blocked: boolean;
  online: boolean;
  mutating: RefObject<boolean>;
  writing: RefObject<boolean>;
  tRef: RefObject<Translate>;
  toast: (msg: string, opts?: ToastOptions) => void;
  refresh: (path: string) => Promise<void>;
}

function stop(id: string) {
  return invokeCommand<boolean>("cancel_workspace_copy", { id });
}

export function useWorkspaceCopy(opts: Options) {
  const { deviceId, deviceName, fingerprint, rootLabel, dir, dirtyPath, blocked, online,
    mutating, writing, tRef, toast, refresh } = opts;
  const [copying, setCopying] = useState<CopyProgress | null>(null);
  const active = useRef<string | null>(null);
  const cancelCopy = useCallback(async () => {
    const id = active.current;
    if (!id) return;
    try {
      if (await stop(id) && id === active.current) {
        setCopying(prev => prev && { ...prev, cancelling: true });
      }
    } catch (error) {
      if (id === active.current) toast(tRef.current(errText(error)), { tone: "error", icon: "alert" });
    }
  }, [tRef, toast]);

  useEffect(() => {
    if (!online) void cancelCopy();
  }, [online, cancelCopy]);

  useEffect(() => () => {
    const id = active.current;
    active.current = null;
    if (id) void stop(id).catch(() => undefined);
  }, [deviceId]);

  const copyDisabled = !opts.grantId || !online || !dir || !rootLabel || !fingerprint || blocked || !!copying;
  const downloadAllowed = (entry: RemoteEntry) =>
    !copyDisabled && !!dir && canDownload(dir.entries, entry, dirtyPath);

  const copy = async (entry?: RemoteEntry) => {
    if (!dir || copyDisabled || writing.current || mutating.current || active.current) return;
    if (entry ? !downloadAllowed(entry) : !opts.writable) return;
    const id = crypto.randomUUID();
    active.current = id;
    mutating.current = true;
    setCopying({ phase: "pick", name: entry?.name ?? "", bytes: 0, total: 0, upload: !entry, cancelling: false });
    const title = entry
      ? tRef.current("选择下载位置") + " · " + entry.name
      : tRef.current("选择要上传的文件") + " → " + deviceName + " / " + rootLabel + (dir.path === "." ? "" : "/" + dir.path);
    let timer: number | undefined;
    const poll = async () => {
      if (id !== active.current) return;
      const status = await invokeCommand<CopyStatus | null>("workspace_copy_status", { id }).catch(() => null);
      if (id !== active.current) return;
      if (status) setCopying(prev => prev && { ...prev, ...status });
      timer = window.setTimeout(poll, 240);
    };
    timer = window.setTimeout(poll, 120);
    try {
      const name = await invokeCommand<string | null>("remote_access_copy_file", {
        request: { id, device_id: deviceId, grant_id: opts.grantId, fingerprint, root_label: rootLabel, title, action: copyAction(dir.path, entry) }
      });
      if (!name || id !== active.current) return;
      toast(tRef.current(entry ? "已下载「{name}」" : "已上传「{name}」", { name }));
      if (!entry) await refresh(dir.path);
    } catch (cause) {
      if (id !== active.current) return;
      const message = errText(cause);
      toast(tRef.current(message), message === "传输已取消" ? { icon: "info" } : { tone: "error", icon: "alert" });
      if (!entry) await refresh(dir.path);
    } finally {
      window.clearTimeout(timer);
      if (id === active.current) {
        active.current = null;
        mutating.current = false;
        setCopying(null);
      }
    }
  };
  return { copy, copying, cancelCopy, copyDisabled, downloadAllowed };
}
