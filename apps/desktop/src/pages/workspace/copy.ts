/* Local file names and folders are selected only in the native window. */
import type { RemoteEntry } from "./types.ts";

export interface CopyStatus {
  phase: "pick" | "prepare" | "transfer" | "verify" | "publish";
  name: string;
  bytes: number;
  total: number;
}

export interface CopyTask extends CopyStatus {
  id: string;
  device_id: string;
  device_name: string;
  grant_id: string;
  root_label: string;
  upload: boolean;
  state: "running" | "paused" | "reconnecting" | "cancelling" | "cancelled" | "failed" | "completed";
  wait_until_ms: number | null;
  error: string | null;
}

export type CopyControl = "pause" | "resume" | "cancel" | "dismiss";

export function liveCopy(task: CopyTask): boolean {
  return !["completed", "cancelled", "failed"].includes(task.state);
}

export function copyControls(task: CopyTask): CopyControl[] {
  if (!liveCopy(task)) return ["dismiss"];
  if (task.state === "cancelling" || task.phase === "pick") return [];
  if (task.phase === "publish") return task.state === "reconnecting" ? ["resume"] : [];
  if (task.state === "paused") return ["resume", "cancel"];
  if (task.state === "reconnecting") return ["resume", "pause", "cancel"];
  return ["pause", "cancel"];
}

export function copyPhase(task: CopyTask): string {
  if (task.state === "paused") return "已暂停";
  if (task.state === "reconnecting") return "连接断了，正在重试…";
  if (task.state === "cancelling") return "正在取消…";
  if (task.state === "cancelled") return "已取消";
  if (task.state === "failed") return "失败";
  if (task.state === "completed") return "已送达 · SHA-256 已校验";
  if (task.phase === "pick") return task.upload ? "选择要上传的文件" : "选择下载位置";
  if (task.phase === "prepare") return "正在准备…";
  if (task.phase === "verify") return "正在校验…";
  if (task.phase === "publish") return "正在保存…";
  return task.upload ? "正在上传…" : "正在下载…";
}

export const copyAction = (directory: string, entry?: RemoteEntry) => entry
  ? { direction: "download" as const, path: entry.path, size: entry.size, modified_at_ms: entry.modified_at_ms }
  : { direction: "upload" as const, directory };

export function canDownload(
  entries: RemoteEntry[], entry: RemoteEntry, dirtyPath: string | null
): boolean {
  // A menu can outlive the directory listing that created it. Don't silently
  // switch to the replacement file, or download an old copy of an edited draft.
  return !entry.is_directory && !entry.is_symlink && entry.is_file !== false &&
    entry.path !== dirtyPath && Number.isSafeInteger(entry.size) && entry.size >= 0 &&
    entries.some(row => row.path === entry.path && row.name === entry.name && row.size === entry.size &&
      !row.is_directory && !row.is_symlink && row.is_file !== false && row.modified_at_ms === entry.modified_at_ms);
}

export function copyPercent({ phase, bytes, total, state }: CopyStatus & { state?: CopyTask["state"] }): number | null {
  if (state === "completed") return 100;
  if (phase === "pick" || phase === "prepare" || !total) return null;
  if (phase === "publish") return 99;
  // One write and one verification pass. The host reports offsets in each pass.
  return Math.max(0, Math.min(99, Math.floor((phase === "verify" ? 50 : 0) + 50 * bytes / total)));
}
