/* 远程工作区用到的宿主返回结构，字段与 src-tauri/src/commands/remote_access.rs 的 DTO 一一对应。 */

export interface RemoteEntry {
  name: string;
  /** 相对共享文件夹的路径，用 / 分隔 */
  path: string;
  is_directory: boolean;
  /** False for sockets, devices and other special entries. */
  is_file?: boolean;
  is_symlink: boolean;
  size: number;
  modified_at_ms: number | null;
}

export interface RemoteDirectory {
  /** 相对共享文件夹的路径，根是 "." */
  path: string;
  entries: RemoteEntry[];
  truncated: boolean;
}

/** 共享文件夹由对方在自己的设置里选，这里只拿到名称，拿不到对方的绝对路径。 */
import type { AccessLevel, RequestReceipt, Lifetime } from "../../shell/workspaceAccess";

export interface RemoteWorkspaceInfo {
  kind: "granted";
  grant_id: string;
  level: AccessLevel;
  terminal_enabled: boolean;
  expires_at_ms: number | null;
  lifetime?: Lifetime;
  server_time_ms?: number;
  root_label: string;
  current_path: string;
}

export type WorkspaceReply = RemoteWorkspaceInfo | { kind: "locked"; pending: RequestReceipt | null; retry_after_ms: number };

export interface RemoteTextFile {
  version: string;
  path: string;
  content: string;
  size: number;
}

export interface TerminalSession {
  session_id: string;
  cwd: string;
  shell_label: string;
}

export interface TerminalPoll {
  chunks: Array<{ stream: "stdout" | "stderr"; bytes: number[] }>;
  exited: boolean;
  exit_code: number | null;
  dropped_bytes: number;
}

/** 预览栏顶部的确认：删除，或者有没保存的修改时先问一下 */
export type WsConfirm =
  | { kind: "delete"; entry: RemoteEntry }
  | { kind: "discard"; proceed: () => void }
  | { kind: "conflict"; remote: RemoteTextFile };

/** 文件列表里正在改名字的那一行：新建文件夹或重命名 */
export type WsNameEdit =
  | { mode: "create" }
  | { mode: "rename"; entry: RemoteEntry };

export type Translate = (text: string, vars?: Record<string, string | number>) => string;
