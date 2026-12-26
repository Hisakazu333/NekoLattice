/* 原型的 state.page / prev / prefsOpen / pane / toast() 搬成 React 状态，另加前进。
   页面 id：self、activity（进行中：等你决定 + 正在传 + 排队）、history、caps、access、welcome（引导）、tour（从头再看一遍引导），
   可信设备是 dev:<设备 id>，附近未配对的是 near:<设备 id>，配对页是 pair，收件码入口是 pair-code，
   远程工作区总览是 remote，打开某台设备的共享文件夹是 ws:<设备 id>。
   旧 id running 并进了 activity，命令面板或旧链接跳 running 时落到 activity。 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { IconName } from "../ui/icons";

export type PageId = string;

/** 设置分类：只放现在真能改的东西。原型里的 AI 与应用在侧栏「接入」页管理；
    算力与工具、通知、高级还没有后端，等做了再加回来，不放一页灰掉的开关。 */
export const PANES = [
  ["general", "通用", "gear"],
  ["transfer", "收发文件", "down"],
  ["network", "网络与连接", "globe"],
  ["devices", "设备与配对", "link"],
  ["workspace", "本机共享", "folderOpen"],
  ["privacy", "隐私与安全", "lock"],
  ["storage", "存储与记录", "disk"],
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
    无论是否拦截，守卫自己调用 proceed；调用方不能重复执行。 */
export type LeaveGuard = (proceed: () => void) => boolean;

export interface ToastOptions {
  icon?: IconName;
  tone?: "error";
  undo?: () => void;
}

interface NavState {
  page: PageId;
  canBack: boolean;
  canForward: boolean;
  prefsOpen: boolean;
  pane: PaneId;
  paletteOpen: boolean;
  /** 打开命令面板时预先填进搜索框的字 */
  paletteSeed: string;
  toasts: ToastItem[];
  go: (page: PageId, onProceed?: () => void) => void;
  /** 换掉当前页面，不留后退记录（启动时才知道该停在哪一页） */
  replace: (page: PageId) => void;
  back: () => void;
  forward: () => void;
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
  const [next, setNext] = useState<PageId[]>([]);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const closePrefs = useCallback(() => setPrefsOpen(false), []);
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
  const nextRef = useRef(next);
  nextRef.current = next;
  const guardRef = useRef<LeaveGuard | null>(null);
  const setLeaveGuard = useCallback((guard: LeaveGuard | null) => { guardRef.current = guard; }, []);
  /** 要换页面时先过守卫；守卫拦下就等它确认后再走 */
  const leave = useCallback((proceed: () => void) => {
    const guard = guardRef.current;
    if (!guard) { proceed(); return; }
    guard(() => {
      if (guardRef.current !== guard) return;
      guardRef.current = null;
      proceed();
    });
  }, []);

  const go = useCallback((target: PageId, onProceed?: () => void) => {
    setPrefsOpen(false);
    const dest = target === "running" ? "activity" : target;
    if (dest === pageRef.current) { onProceed?.(); return; }
    leave(() => {
      setPrev((stack) => [...stack, pageRef.current]);
      setNext([]);
      setPage(dest);
      document.getElementById("content")?.scrollTo({ top: 0 });
      onProceed?.();
    });
  }, [leave]);

  const replace = useCallback((target: PageId) => setPage(target), []);

  const back = useCallback(() => {
    if (prefsOpen) { setPrefsOpen(false); return; }
    const last = prevRef.current[prevRef.current.length - 1];
    if (last === undefined) return;
    leave(() => {
      setPrev((stack) => stack.slice(0, -1));
      setNext((stack) => [...stack, pageRef.current]);
      setPage(last);
      document.getElementById("content")?.scrollTo({ top: 0 });
    });
  }, [leave, prefsOpen]);

  const forward = useCallback(() => {
    const ahead = nextRef.current[nextRef.current.length - 1];
    if (ahead === undefined) return;
    setPrefsOpen(false);
    leave(() => {
      setNext((stack) => stack.slice(0, -1));
      setPrev((stack) => [...stack, pageRef.current]);
      setPage(ahead);
      document.getElementById("content")?.scrollTo({ top: 0 });
    });
  }, [leave]);

  const dismissToast = useCallback((id: number) => {
    if (!motionOn()) { setToasts((list) => list.filter((item) => item.id !== id)); return; }
    setToasts((list) => list.map((item) => (item.id === id ? { ...item, leaving: true } : item)));
    window.setTimeout(() => setToasts((list) => list.filter((item) => item.id !== id)), 170);
  }, []);

  const toast = useCallback((msg: string, opts: ToastOptions = {}) => {
    const id = ++seq.current;
    setToasts(list => {
      // New routine status replaces the previous one. Retain errors and undo actions.
      const retained = list.filter(item => item.undo || (item.tone === "error" && item.msg !== msg));
      return [...retained.slice(-2), { id, msg, ...opts }];
    });
    window.setTimeout(() => dismissToast(id), opts.undo ? 6000 : opts.tone === "error" ? 6000 : 2800);
  }, [dismissToast]);

  const value = useMemo<NavState>(() => ({
    page, canBack: prefsOpen || prev.length > 0, canForward: !prefsOpen && next.length > 0,
    prefsOpen, pane, paletteOpen, paletteSeed: palette.seed, toasts,
    go, replace, back, forward,
    openPrefs: (next) => { if (next) setPaneState(next); setPrefsOpen(true); setPaletteOpen(false); },
    closePrefs,
    setPane: setPaneState,
    setPaletteOpen,
    toast, dismissToast, setLeaveGuard
  }), [page, prev.length, next.length, prefsOpen, pane, paletteOpen, palette.seed, setPaletteOpen, closePrefs, toasts, go, replace, back, forward, toast, dismissToast, setLeaveGuard]);

  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}

export function useNav(): NavState {
  const value = useContext(NavContext);
  if (!value) throw new Error("useNav must be used inside NavProvider");
  return value;
}
