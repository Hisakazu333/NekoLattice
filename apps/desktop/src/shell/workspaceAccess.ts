/** The same three levels on both sides. Missing and legacy permissions fail closed. */
export const LEVELS = ["read", "read_write", "read_write_delete"] as const;
export type AccessLevel = typeof LEVELS[number];
export const LIFETIMES = ["session", "hour", "standing"] as const;
export type Lifetime = typeof LIFETIMES[number];
export const levelLabel = { read: "只读", read_write: "读写", read_write_delete: "读写和删除" };
export const lifetimeLabel = { session: "本次运行", hour: "1 小时", standing: "长期有效" };

export interface LocalGrant {
  id: string;
  name: string;
  device_id: string;
  fingerprint: string;
  folder: string;
  level: AccessLevel;
  lifetime: Lifetime;
  expires_at_ms: number | null;
  active: boolean;
}

export interface RequestReceipt {
  request_id: string;
  expires_at_ms: number;
}

export interface PendingRequest extends RequestReceipt {
  level: AccessLevel;
  reason: string;
  grant_id: string | null;
  device_id: string;
  name: string;
  fingerprint: string;
  paired_at_ms: number;
}

export interface HostedSession {
  session_id: string;
  device_id: string;
  name: string;
  fingerprint: string;
  ready: boolean;
  started_at_ms: number;
}

export const operations = {
  grant: "授权", revoke: "撤销授权", request: "访问申请", list: "浏览目录", read: "读取文件",
  save: "保存文件", upload: "上传", create_directory: "新建文件夹", rename: "重命名", delete: "删除",
  terminal_request: "终端申请", terminal_start: "启动终端", terminal_end: "结束终端", access: "访问"
};
export const outcomes = {
  allowed: "已允许", denied: "已拒绝", pending: "等待确认", expired: "已过期", cancelled: "已取消",
  conflict: "版本冲突", failed: "失败", revoked: "已撤销", disconnected: "已断开"
};

export interface AccessEvent {
  at_ms: number;
  device_id: string;
  name: string;
  fingerprint: string;
  operation: keyof typeof operations;
  outcome: keyof typeof outcomes;
  level: AccessLevel | null;
  path: string | null;
  previous_path?: string;
}

export interface Permissions {
  epoch: string;
  grants: LocalGrant[];
  pending: PendingRequest[];
  sessions: HostedSession[];
  audit_count: number;
  last_change: AccessEvent | null;
}

export function grantFor(host: Permissions | null, deviceId: string, fingerprint: string) {
  return host?.grants.find(g => g.device_id === deviceId && g.fingerprint === fingerprint);
}

export const canWrite = (level?: AccessLevel) => level === "read_write" || level === "read_write_delete";
export const canDelete = (level?: AccessLevel) => level === "read_write_delete";
