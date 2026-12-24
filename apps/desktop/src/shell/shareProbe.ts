/* 「在线的设备各自共享了什么」只记这一份，侧栏、设备页和远程工作区总览都读它。
   这里是纯逻辑：怎么问由外面传进来，什么时候问由 remoteShares.ts 决定。 */

/** 打不开的原因：对方说没打开 / 对方说没选文件夹 / 连不上（没打开或被防火墙挡住，这边分不出）/ 其他 */
export type ShareGap = "off" | "folder" | "unreachable" | "other";

export type ShareState =
  | { phase: "loading" }
  | { phase: "none"; gap: ShareGap; reason: string }
  | { phase: "open"; label: string };

export type ShareMap = Readonly<Record<string, ShareState>>;

/** 宿主给的是写给人看的一句话（commands/remote_access.rs、remote_access/runtime.rs），按关键字归类 */
export function gapOf(reason: string): ShareGap {
  if (reason.includes("无法连接远程工作区")) return "unreachable";
  if (reason.includes("尚未选择共享文件夹")) return "folder";
  if (reason.includes("未开启远程工作区")) return "off";
  return "other";
}

const same = (a: ShareState | undefined, b: ShareState) => JSON.stringify(a) === JSON.stringify(b);

export function createShareStore(ask: (deviceId: string) => Promise<string>) {
  let states: ShareMap = {};
  const misses = new Map<string, number>();
  const asking = new Set<string>();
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
    known.filter((id) => !ids.includes(id)).forEach((id) => misses.delete(id));
    commit(Object.fromEntries(ids.map((id) => [id, states[id] ?? { phase: "loading" }])));
  };

  /** 问一台；同一台上一次还没回来就不重复问，回来时它已经下线就不记 */
  const probe = async (id: string) => {
    if (!(id in states) || asking.has(id)) return;
    asking.add(id);
    try {
      const label = await ask(id);
      if (!(id in states)) return;
      misses.delete(id);
      put(id, label ? { phase: "open", label } : { phase: "none", gap: "folder", reason: "" });
    } catch (cause) {
      if (!(id in states)) return;
      const reason = cause instanceof Error ? cause.message : String(cause);
      const gap = gapOf(reason);
      const missed = (misses.get(id) ?? 0) + 1;
      misses.set(id, missed);
      // 对方明确说没开放就立刻收起；只是这一次没连上，已经打开的先留着，连续两次才算
      const told = gap === "off" || gap === "folder";
      if (states[id].phase === "open" && !told && missed < 2) return;
      put(id, { phase: "none", gap, reason });
    } finally {
      asking.delete(id);
    }
  };

  return {
    get: () => states,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setOnline,
    probe,
    probeAll: async () => { await Promise.all(Object.keys(states).map(probe)); }
  };
}
