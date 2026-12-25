import { useLayoutEffect, useRef, type RefObject } from "react";
import { submitCopy, useCopyPicker, useWorkspaceTasks } from "../../context/workspaceTasks";
import { useAppContext } from "../../context/AppContext";
import { normalizeLocale, readInitialLocale, translate } from "../../i18n";
import type { ToastOptions } from "../../shell/nav";
import { canDownload, copyAction, liveCopy } from "./copy";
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

export function useWorkspaceCopy(opts: Options) {
  const { deviceId, deviceName, fingerprint, rootLabel, dir, dirtyPath, blocked, online,
    mutating, writing, tRef, toast, refresh } = opts;
  const { refreshTransfers, setError } = useAppContext();
  const tasks = useWorkspaceTasks().filter(task =>
    task.device_id === deviceId && task.grant_id === opts.grantId && liveCopy(task));
  const picking = useCopyPicker();
  const view = useRef<Options | null>(opts);
  useLayoutEffect(() => {
    view.current = opts;
    return () => { view.current = null; };
  }, [opts]);

  // A transfer can finish after this page unmounted and the user switched
  // languages. Read the current document locale at notification time.
  const notifyText: Translate = (key, vars) => view.current
    ? tRef.current(key, vars)
    : translate(normalizeLocale(document.documentElement.lang) ?? readInitialLocale(), key, vars);

  const copyDisabled = !opts.grantId || !online || !dir || !rootLabel || !fingerprint || blocked || picking;
  const downloadAllowed = (entry: RemoteEntry) =>
    !copyDisabled && !!dir && canDownload(dir.entries, entry, dirtyPath);

  const copy = async (entry?: RemoteEntry) => {
    if (!dir || copyDisabled || writing.current || mutating.current) return;
    if (entry ? !downloadAllowed(entry) : !opts.writable) return;
    const title = entry
      ? tRef.current("选择下载位置") + " · " + entry.name
      : tRef.current("选择要上传的文件") + " → " + deviceName + " / " + rootLabel + (dir.path === "." ? "" : "/" + dir.path);
    try {
      const name = await submitCopy({
        id: crypto.randomUUID(), device_id: deviceId, grant_id: opts.grantId,
        fingerprint, root_label: rootLabel, title, action: copyAction(dir.path, entry)
      });
      if (!name) return;
      toast(notifyText(entry ? "已下载「{name}」" : "已上传「{name}」", { name }));
      // Never navigate back to an old directory, replace a draft or refresh a new grant.
      const current = view.current;
      if (!entry && current?.online && current.deviceId === deviceId && current.grantId === opts.grantId
        && current.dir?.path === dir.path && !current.blocked && !mutating.current && !writing.current) {
        await refresh(dir.path);
      }
    } catch (cause) {
      const message = errText(cause);
      toast(notifyText(message), message === "传输已取消" ? { icon: "info" } : { tone: "error", icon: "alert" });
    } finally {
      void refreshTransfers().catch(error => setError(errText(error)));
    }
  };
  return { copy, tasks, copyDisabled, downloadAllowed };
}
