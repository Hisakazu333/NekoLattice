/* 别的设备共享给你的文件夹。在线的可信设备隔一会儿问一遍：对方后来才打开共享、换了文件夹或者关掉，
   侧栏都会自己跟上；窗口回到前面、打开远程工作区总览或设备页时马上再问。窗口藏着时不问。 */
import { useEffect, useSyncExternalStore } from "react";
import type { WorkspaceReply } from "../pages/workspace/types";
import { invokeCommand, isTauriRuntime } from "../tauri";
import { createShareStore, type ShareState } from "./shareProbe";

export interface RemoteShare {
  deviceId: string;
  rootLabel: string;
}


/** 平时 15 秒问一遍；停在总览页等对方打开时 4 秒 */
const CALM_MS = 15_000;
const EAGER_MS = 4_000;

const ASKING: ShareState = { phase: "loading" };
const AWAY: ShareState = { phase: "none", gap: "other", reason: "" };

const store = createShareStore(deviceId => invokeCommand<WorkspaceReply>("remote_access_get_workspace", { deviceId }));

export const refreshDeviceShare = (id: string) => store.probe(id, true);

/** 整个窗口只在 Shell 里挂一次：负责定时去问，返回已经开放的那些 */
export function useRemoteShares(onlineIds: string[], eager: boolean): RemoteShare[] {
  const states = useSyncExternalStore(store.subscribe, store.get);
  const key = [...onlineIds].sort().join(",");
  const earliest = Math.min(...Object.values(states).map(s => s.phase === "open" && s.end !== null ? s.end : Infinity));
  useEffect(() => {
    if (!Number.isFinite(earliest)) return;
    let timer = 0;
    const expire = () => {
      window.clearTimeout(timer);
      const now = Date.now();
      if (now >= earliest) store.expire(now);
      else timer = window.setTimeout(expire, Math.min(86_400_000, earliest - now + 1));
    };
    expire();
    document.addEventListener("visibilitychange", expire);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [earliest]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    store.setOnline(key ? key.split(",") : []);
    if (!key) return;
    let active = true;
    let timer = 0;
    const round = async () => {
      if (!document.hidden) await store.probeAll();
      if (!active) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void round(), eager ? EAGER_MS : CALM_MS);
    };
    const wake = () => { if (!document.hidden) void round(); };
    void round();
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [key, eager]);

  return onlineIds.flatMap((deviceId) => {
    const state = states[deviceId];
    return state?.phase === "open" ? [{ deviceId, rootLabel: state.label }] : [];
  });
}

/** 一台设备现在共享了什么；打开它的页面时马上再问一次。离线时不问 */
export function useDeviceShare(deviceId: string, online: boolean): ShareState {
  const states = useSyncExternalStore(store.subscribe, store.get);
  useEffect(() => {
    if (online) void store.probe(deviceId);
  }, [deviceId, online]);
  if (!online || !isTauriRuntime()) return AWAY;
  return states[deviceId] ?? ASKING;
}
