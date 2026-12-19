/* 原型的 state.page / prev / prefsOpen / pane / toast() 搬成 React 状态。
   页面 id 沿用原型：self、activity、running、history、caps、access、welcome，
   可信设备是 dev:<设备 id>，附近未配对的是 near:<设备 id>，配对页是 pair，远程共享位置是 ws:<设备 id>。 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { IconName } from "../ui/icons";

export type PageId = string;

export const PANES = [
  ["general", "通用", "gear"],
  ["transfer", "收发文件", "down"],
  ["network", "网络与连接", "globe"],
  ["devices", "设备与配对", "link"],
  ["workspace", "远程工作区", "folderOpen"],
  ["bridge", "AI 与应用", "bot"],
  ["caps", "算力与工具", "chip"],
  ["notify", "通知", "bell"],
  ["privacy", "隐私与安全", "lock"],
  ["storage", "存储", "disk"],
  ["advanced", "高级", "sliders"],
  ["about", "关于 NekoLattice", "logo"]
] as const;
export type PaneId = (typeof PANES)[number][0];

export interface ToastItem {
  id: number;
  msg: string;
  icon?: IconName;
  tone?: "error";
  undo?: () => void;
  leaving?: boolean;
}

/** 离开当前页面前的守卫：返回 true 表示页面自己拦下来了（比如先问要不要放弃没保存的修改），
    用户确认后由页面调用 proceed 继续离开；返回 false 照常离开。 */
export type LeaveGuard = (proceed: () => void) => boolean;

export interface ToastOptions {
  icon?: IconName;
  tone?: "error";
  undo?: () => void;
}

interface NavState {
  page: PageId;
  canBack: boolean;
  prefsOpen: boolean;
  pane: PaneId;
  paletteOpen: boolean;
  /** 打开命令面板时预先填进搜索框的字 */
  paletteSeed: string;
  toasts: ToastItem[];
  go: (page: PageId) => void;
  back: () => void;
  openPrefs: (pane?: PaneId) => void;
  closePrefs: () => void;
  setPane: (pane: PaneId) => void;
  setPaletteOpen: (open: boolean, seed?: string) => void;
  toast: (msg: string, opts?: ToastOptions) => void;
  dismissToast: (id: number) => void;
  /** 页面挂上 / 摘掉离开守卫；同一时间只有当前页面的一个 */
  setLeaveGuard: (guard: LeaveGuard | null) => void;
}

const NavContext = createContext<NavState | null>(null);

export function motionOn(): boolean {
  if (document.documentElement.dataset.motion === "reduce") return false;
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function NavProvider({ initialPage, children }: { initialPage: PageId; children: ReactNode }) {
  const [page, setPage] = useState<PageId>(initialPage);
  const [prev, setPrev] = useState<PageId[]>([]);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [pane, setPaneState] = useState<PaneId>("general");
  const [palette, setPalette] = useState({ open: false, seed: "" });
  const paletteOpen = palette.open;
  const setPaletteOpen = useCallback((open: boolean, seed = "") => setPalette({ open, seed }), []);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const pageRef = useRef(page);
  pageRef.current = page;
  const prevRef = useRef(prev);
  prevRef.current = prev;
  const guardRef = useRef<LeaveGuard | null>(null);
  const setLeaveGuard = useCallback((guard: LeaveGuard | null) => { guardRef.current = guard; }, []);
  /** 要换页面时先过守卫；守卫拦下就等它确认后再走 */
  const leave = useCallback((proceed: () => void) => {
    const guard = guardRef.current;
    if (guard && guard(() => { guardRef.current = null; proceed(); })) return;
    proceed();
  }, []);

  const go = useCallback((next: PageId) => {
    setPrefsOpen(false);
    if (next === pageRef.current) return;
    leave(() => {
      setPrev((stack) => [...stack, pageRef.current]);
      setPage(next);
      document.getElementById("content")?.scrollTo({ top: 0 });
    });
  }, [leave]);

  const back = useCallback(() => {
    if (prefsOpen) { setPrefsOpen(false); return; }
    const last = prevRef.current[prevRef.current.length - 1];
    if (last === undefined) return;
    leave(() => {
      setPrev((stack) => stack.slice(0, -1));
      setPage(last);
    });
  }, [leave, prefsOpen]);

  const dismissToast = useCallback((id: number) => {
    if (!motionOn()) { setToasts((list) => list.filter((item) => item.id !== id)); return; }
    setToasts((list) => list.map((item) => (item.id === id ? { ...item, leaving: true } : item)));
    window.setTimeout(() => setToasts((list) => list.filter((item) => item.id !== id)), 170);
  }, []);

  const toast = useCallback((msg: string, opts: ToastOptions = {}) => {
    const id = ++seq.current;
    setToasts((list) => [...list.slice(-3), { id, msg, ...opts }]);
    window.setTimeout(() => dismissToast(id), opts.undo ? 6000 : opts.tone === "error" ? 6000 : 2800);
  }, [dismissToast]);

  const value = useMemo<NavState>(() => ({
    page, canBack: prefsOpen || prev.length > 0, prefsOpen, pane, paletteOpen, paletteSeed: palette.seed, toasts,
    go, back,
    openPrefs: (next) => { if (next) setPaneState(next); setPrefsOpen(true); setPaletteOpen(false); },
    closePrefs: () => setPrefsOpen(false),
    setPane: setPaneState,
    setPaletteOpen,
    toast, dismissToast, setLeaveGuard
  }), [page, prev.length, prefsOpen, pane, paletteOpen, palette.seed, setPaletteOpen, toasts, go, back, toast, dismissToast, setLeaveGuard]);

  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}

export function useNav(): NavState {
  const value = useContext(NavContext);
  if (!value) throw new Error("useNav must be used inside NavProvider");
  return value;
}
