/* 「在线的设备各自共享了什么」只记这一份，侧栏、设备页和远程工作区总览都读它。
   这里是纯逻辑：怎么问由外面传进来，什么时候问由 remoteShares.ts 决定。 */

/** 打不开的原因：对方说没打开 / 对方说没选文件夹 / 连不上（没打开或被防火墙挡住，这边分不出）/ 其他 */
export type ShareGap = "off" | "folder" | "unreachable" | "other";

import type { WorkspaceReply } from "../pages/workspace/types";
import { grantDeadline } from "./timeLeft.ts";
import type { AccessLevel, RequestReceipt, Lifetime } from "./workspaceAccess";

export type ShareState =
  | { phase: "loading" }
  | { phase: "none"; gap: ShareGap; reason: string }
  | { phase: "locked"; pending: RequestReceipt | null; retryAt: number }
  | { phase: "open"; label: string; level: AccessLevel; grantId: string; terminal: boolean; lifetime?: Lifetime; end: number | null };

export type ShareMap = Readonly<Record<string, ShareState>>;

/** 宿主给的是写给人看的一句话（commands/remote_access.rs、remote_access/runtime.rs），按关键字归类 */
export function gapOf(reason: string): ShareGap {
  if (reason.includes("无法连接远程工作区")) return "unreachable";
  if (reason.includes("尚未选择共享文件夹")) return "folder";
  if (reason.includes("未开启远程工作区")) return "off";
  return "other";
}

const same = (a: ShareState | undefined, b: ShareState) => JSON.stringify(a) === JSON.stringify(b);

export function createShareStore(ask: (deviceId: string) => Promise<WorkspaceReply>) {
  let states: ShareMap = {};
  const misses = new Map<string, number>();
  const asking = new Map<string, symbol>();
  const listeners = new Set<() => void>();

  const commit = (next: ShareMap) => {
    states = next;
    listeners.forEach((listener) => listener());
  };
  const put = (id: string, next: ShareState) => {
    if (!same(states[id], next)) commit({ ...states, [id]: next });
  };

  /** 在线名单变了：新上线的先记成「正在问」，下线的忘掉 */
  const setOnline = (ids: readonly string[]) => {
    const known = Object.keys(states);
    if (known.length === ids.length && ids.every((id) => id in states)) return;
    known.filter((id) => !ids.includes(id)).forEach((id) => { misses.delete(id); asking.delete(id); });
    commit(Object.fromEntries(ids.map((id) => [id, states[id] ?? { phase: "loading" }])));
  };

  /** 问一台；同一台上一次还没回来就不重复问，回来时它已经下线就不记 */
  const probe = async (id: string, force = false) => {
    if (!Object.hasOwn(states, id) || (!force && asking.has(id))) return;
    const token = Symbol();
    asking.set(id, token);
    try {
      const label = await ask(id);
      if (asking.get(id) !== token) return;
      misses.delete(id);
      if (label.kind === "locked") {
        put(id, { phase: "locked", pending: label.pending, retryAt: label.retry_after_ms ? Date.now() + label.retry_after_ms : 0 });
      } else if (label.kind === "granted" && label.grant_id && label.root_label
        && ["read", "read_write", "read_write_delete"].includes(label.level)) {
        const end = grantDeadline(label);
        if (end !== null && end <= Date.now() || end === null && label.lifetime === "hour") {
          put(id, { phase: "locked", pending: null, retryAt: 0 });
          return;
        }
        put(id, { phase: "open", label: label.root_label, level: label.level, grantId: label.grant_id,
          terminal: label.terminal_enabled === true, lifetime: label.lifetime, end });
      } else {
        put(id, { phase: "none", gap: "other", reason: "请将两台电脑都升级到支持分设备授权的版本" });
      }
    } catch (cause) {
      if (asking.get(id) !== token) return;
      const reason = cause instanceof Error ? cause.message : String(cause);
      const gap = gapOf(reason);
      const missed = (misses.get(id) ?? 0) + 1;
      misses.set(id, missed);
      // 对方明确说没开放就立刻收起；只是这一次没连上，已经打开的先留着，连续两次才算
      const told = gap === "off" || gap === "folder";
      if (states[id].phase === "open" && !told && missed < 2) return;
      put(id, { phase: "none", gap, reason });
    } finally {
      if (asking.get(id) === token) asking.delete(id);
    }
  };

  return {
    get: () => states,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setOnline,
    expire(at: number) {
      for (const [id, value] of Object.entries(states)) {
        if (value.phase === "open" && value.end !== null && at >= value.end) {
          put(id, { phase: "locked", pending: null, retryAt: 0 });
        }
      }
    },
    probe,
    probeAll: async () => { await Promise.all(Object.keys(states).map(id => probe(id))); }
  };
}
