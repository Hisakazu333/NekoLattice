/* 只存在本机界面里的偏好：外观是否跟随系统、动态效果、收完后要不要打开所在文件夹。
   外观的浅色 / 深色仍由 AppContext 的 appearance 落地；选「跟随系统」时这里盯着系统主题，变了就同步过去。
   动态效果写到 <html data-motion>，motion.css 和 nav.tsx 的 motionOn() 都读它。 */
import { useEffect, useSyncExternalStore } from "react";
import type { AppearanceMode } from "../context/helpers";

export type ThemePref = "system" | "light" | "dark";
export type MotionPref = "system" | "reduce";

const FOLLOW_SYSTEM_KEY = "nekolattice.themeFollowSystem";
const MOTION_KEY = "nekolattice.motion";
// Keep the preference from the previous desktop layout. New profiles start with the panel closed.
const INBOX_KEY = "nekodrop.inspectorOpen";
const OPEN_AFTER_RECEIVE_KEY = "nekolattice.openAfterReceive";

function readFlag(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeFlag(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* localStorage 不可用时只在本次运行里生效 */ }
}

let inboxOpen = readFlag(INBOX_KEY) === "1";
let followSystem = readFlag(FOLLOW_SYSTEM_KEY) === "1";
let motion: MotionPref = readFlag(MOTION_KEY) === "reduce" ? "reduce" : "system";
let openAfterReceive = readFlag(OPEN_AFTER_RECEIVE_KEY) === "1";
const listeners = new Set<() => void>();
let snapshot = { followSystem, motion, openAfterReceive, inboxOpen };

function publish() {
  snapshot = { followSystem, motion, openAfterReceive, inboxOpen };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function systemTheme(): AppearanceMode {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function useLocalPrefs() {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

export function themePrefOf(follow: boolean, appearance: AppearanceMode): ThemePref {
  return follow ? "system" : appearance;
}

/** 选外观：跟随系统时立刻按系统主题切一次，之后由 useApplyLocalPrefs 跟着系统变 */
export function setThemePref(next: ThemePref, setAppearance: (mode: AppearanceMode) => void) {
  followSystem = next === "system";
  writeFlag(FOLLOW_SYSTEM_KEY, followSystem ? "1" : "0");
  setAppearance(next === "system" ? systemTheme() : next);
  publish();
}

export function setInboxOpen(open: boolean) {
  inboxOpen = open;
  writeFlag(INBOX_KEY, open ? "1" : "0");
  publish();
}

export function setMotionPref(next: MotionPref) {
  motion = next;
  writeFlag(MOTION_KEY, next);
  publish();
}

/** 收完一批文件后自动在访达 / 资源管理器里打开它们所在的文件夹 */
export function setOpenAfterReceive(next: boolean) {
  openAfterReceive = next;
  writeFlag(OPEN_AFTER_RECEIVE_KEY, next ? "1" : "0");
  publish();
}

/** 挂在主窗口上：应用动态效果偏好，并在「跟随系统」时监听系统主题 */
export function useApplyLocalPrefs(setAppearance: (mode: AppearanceMode) => void) {
  const prefs = useLocalPrefs();

  useEffect(() => {
    if (prefs.motion === "reduce") document.documentElement.dataset.motion = "reduce";
    else delete document.documentElement.dataset.motion;
  }, [prefs.motion]);

  useEffect(() => {
    if (!prefs.followSystem || !window.matchMedia) return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    setAppearance(query.matches ? "dark" : "light");
    const onChange = (event: MediaQueryListEvent) => setAppearance(event.matches ? "dark" : "light");
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [prefs.followSystem, setAppearance]);
}
