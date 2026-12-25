/* Local file names and folders are selected only in the native window. */
import type { RemoteEntry } from "./types.ts";

export interface CopyStatus {
  phase: "pick" | "transfer" | "verify" | "publish";
  name: string;
  bytes: number;
  total: number;
}

export type CopyProgress = CopyStatus & { upload: boolean; cancelling: boolean };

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

export function copyPercent({ phase, bytes, total }: CopyStatus): number | null {
  if (phase === "pick" || !total) return null;
  if (phase === "publish") return 100;
  // One write and one verification pass. The host reports offsets in each pass.
  return Math.max(0, Math.min(99, Math.floor((phase === "verify" ? 50 : 0) + 50 * bytes / total)));
}
