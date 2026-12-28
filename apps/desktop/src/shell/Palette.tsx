/* 命令面板（⌘K / Ctrl+K）：照原型 palCommands() / palResults()。设备、共享位置、任务、操作、设置、记录一处搜。 */
import { activeGrants } from "../pages/access/grants";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAppContext } from "../context/AppContext";
import { useWorkspaceCount } from "../context/workspaceTasks";
import { Art, FolderIc, Ic, LogoMark, Thumb, type IconName } from "../ui/icons";
import { keyLabel } from "./Sidebar";
import { useLocalPrefs, setInboxOpen, setThemePref } from "../prefs/localPrefs";
import { PANES, useNav } from "./nav";
import { ago, buildDevices, osLabel, pendingCount, runningCount, unpairedNearby, when } from "./model";
import type { RemoteShare } from "./remoteShares";
import { pickForDraft, toggleReceive } from "./actions";
import { transferStateText } from "../pages/device/deviceData";

interface Cmd {
  g: string;
  t: string;
  s: string;
  icon: ReactNode;
  run: () => void;
  kw?: string;
  onlyQuery?: boolean;
  sendChoice?: boolean;
}

const PAL_ORDER = ["设备", "共享位置", "能力", "接入", "任务", "操作", "设置", "记录"];

export function Palette({ shares }: { shares: RemoteShare[] }) {
  const ctx = useAppContext();
  const nav = useNav();
  const { t } = ctx;
  const copies = useWorkspaceCount();
  const [q, setQ] = useState(nav.paletteSeed);
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const { inboxOpen } = useLocalPrefs();
  const close = () => nav.setPaletteOpen(false);
  const go = (page: string) => nav.go(page);

  const commands = useMemo(() => {
    const cmds: Cmd[] = [];
    const add = (g: string, title: string, s: string, icon: ReactNode, run: () => void, opts: Partial<Cmd> = {}) =>
      cmds.push({ g, t: title, s, icon, run, ...opts });
    const devices = buildDevices(ctx.trustedDevices, ctx.nearbyDevices);
    devices.forEach((d) => add("设备", d.name, d.online ? t("局域网") : t("离线 · {when}在线", { when: ago(d.lastSeenMs, t) }), <Art id={d.art} />, () => go(`dev:${d.id}`), { kw: d.os }));
    unpairedNearby(ctx.trustedDevices, ctx.nearbyDevices).forEach((d) =>
      add("设备", d.name, t("在附近 · 未配对"), <Art id={osLabel(d.platform) === "Windows" ? "art-monitor" : "art-laptop-air"} />, () => go(`near:${d.id}`), { kw: "配对 pair" }));
    add("共享位置", t("远程工作区"), shares.length ? t("{n} 个能打开", { n: shares.length }) : "", <Ic name="screen" />, () => go("remote"), { kw: "文件夹 共享 远程 终端 remote workspace" });
    shares.forEach((share) => {
      const owner = devices.find((d) => d.id === share.deviceId)?.name ?? "";
      add("共享位置", share.rootLabel, t("{name} 的共享文件夹", { name: owner }), <FolderIc />, () => go(`ws:${share.deviceId}`), { kw: "文件夹 共享 远程 终端 terminal" });
    });
    add("能力", t("算力与工具"), t("规划中"), <Ic name="chip" />, () => go("caps"), { onlyQuery: true, kw: "算力 推理 分布式 模型 GPU 显卡 inference compute 工具 能力" });
    add("接入", t("AI 与应用"), t("{n} 个应用已授权", { n: activeGrants(ctx.localBridgeAuthorizations).length }), <Ic name="bot" />, () => go("access"), { kw: "claude mcp agent ai 授权 撤销 接入 bridge" });
    devices.filter((d) => d.nearby).forEach((d) => add("操作", t("发送文件给 {name}…", { name: d.name }), "", <Ic name="send" />, () => {
      const target = d.nearby;
      if (target) nav.go(`dev:${d.id}`, () => void pickForDraft(ctx, target));
    }, { kw: "发送 传 send", sendChoice: true }));
    add("操作", t("用收件码"), t("无需配对，发送一次"), <Ic name="link" />, () => go("pair-code"),
      { kw: "发送 收件码 连接码 send code", sendChoice: true });
    add("操作", t(ctx.composer.draft ? "草稿" : "新传输"), keyLabel("N"), <Ic name="send" />, () => ctx.composer.open(), { kw: "发送 传 send", sendChoice: true });
    const pending = pendingCount(ctx);
    const running = runningCount(ctx) + copies;
    add("任务", t("等你决定"), pending ? t("{n} 项待处理", { n: pending }) : t("没有待处理"), <Ic name="inbox" />, () => go("activity"), { kw: "请求 决定 授权 审批" });
    add("任务", t("正在运行"), running ? t("{n} 项", { n: running }) : t("没有"), <Ic name="pulse" />, () => go("running"), { kw: `${t("进行中")} ${t("传输")} ${t("工作区")} 进度 取消 队列 任务` });
    add("任务", t("记录"), t("文件往来和 AI 调用"), <Ic name="clock" />, () => go("history"), { kw: "历史 往来 审计 日志 log" });
    add("操作", t(ctx.receiveSession ? "关闭收件" : "打开收件"), t("这台电脑"), <Ic name="inbox" />, () => void toggleReceive(ctx), { kw: "收件 接收" });
    if (ctx.receiveSession) {
      add("操作", t("复制局域网收件码"), `${t("局域网")} :${ctx.snapshot?.receive_port ?? ctx.bindPort}`, <Ic name="copy" />, () => void ctx.copyConnectionCode(), { kw: "收件码 连接码 code" });
    }
    add("操作", t("配对新设备"), t("核对 6 位配对码"), <Ic name="plus" />, () => go("pair"), { kw: "配对 pair", sendChoice: true });
    add("操作", t("开始使用"), t("再看一遍"), <Ic name="spark" />, () => go("tour"), { onlyQuery: true, kw: "引导 教程 步骤 新手 帮助 guide tutorial help" });
    add("操作", t("收件栏"), keyLabel("\\"), <Ic name="inbox" />, () => {
      nav.closePrefs();
      setInboxOpen(nav.prefsOpen || !inboxOpen);
    }, { kw: "收件箱 接收端 收件 归档 限速 inbox inspector" });
    add("设置", t("语言"), t("通用"), <Ic name="globe" />, () => nav.openPrefs("general"), { kw: "language locale" });
    add("设置", t("快捷键"), t("通用"), <Ic name="info" />, () => {
      nav.openPrefs("general");
      requestAnimationFrame(() => {
        const keys = document.querySelector<HTMLDetailsElement>("#prefs .shortcut-list");
        if (!keys) return;
        keys.open = true;
        keys.querySelector("summary")?.focus({ preventScroll: true });
        keys.scrollIntoView({ block: "nearest" });
      });
    }, { kw: "帮助 shortcuts help" });
    const dark = ctx.appearance === "dark";
    add("操作", t(dark ? "切换到浅色外观" : "切换到深色外观"), "", <Ic name={dark ? "sun" : "moon"} />, () => setThemePref(dark ? "light" : "dark", ctx.setAppearance), { kw: "外观 主题 dark light 深色 浅色" });
    PANES.forEach(([k, label, icon]) => add("设置", t(label), t("设置"), icon === "logo" ? <LogoMark size={20} radius={5} /> : <Ic name={icon as IconName} />, () => nav.openPrefs(k), { kw: k === "workspace" ? `${t("远程工作区")} ${t("隔离终端")} ${t("访问记录")} ${t("设备权限")}` : "设置 偏好" }));
    ctx.transfers.slice(0, 200).forEach((item) => {
      const out = item.direction === "send";
      add("记录", item.root_name, `${t(out ? "发给" : "来自")} ${item.peer_name ?? item.target_host ?? ""} · ${when(item.created_at_ms, t)}`, <Thumb name={item.root_name} />,
        () => go(devices.some(d => d.id === item.peer_device_id) ? `dev:${item.peer_device_id}` : "history"),
        // 记录按名称、对方、状态都能搜到（"失败"、"对方拒绝"…），中文和当前语言的状态词都算
        { onlyQuery: true, kw: `${transferStateText(item)} ${t(transferStateText(item))}` });
    });
    return cmds;
  }, [ctx, shares, nav, copies, inboxOpen]);

  const needle = q.trim().toLowerCase();
  const results = useMemo(() => {
    // Do not let an unrelated history match or the six-row search cap hide a send option.
    if (q === nav.paletteSeed && q === t("发送文件给")) return commands.filter(c => c.sendChoice);
    const list = commands.filter((c) => (needle ? `${c.t} ${c.s} ${c.kw ?? ""} ${c.g} ${t(c.g)}`.toLowerCase().includes(needle) : !c.onlyQuery && c.g !== "设置"));
    list.sort((a, b) => PAL_ORDER.indexOf(a.g) - PAL_ORDER.indexOf(b.g));
    const per: Record<string, number> = {};
    return list.filter((c) => (per[c.g] = (per[c.g] ?? 0) + 1) <= (needle ? 6 : 5));
  }, [commands, needle, q, nav.paletteSeed, t]);
  const active = Math.min(sel, Math.max(0, results.length - 1));

  const run = (i: number) => { const c = results[i]; if (!c) return; close(); c.run(); };
  const move = (delta: number) => {
    if (!results.length) return;
    const next = (active + delta + results.length) % results.length;
    setSel(next);
    listRef.current?.querySelector(`#pal-${next}`)?.scrollIntoView({ block: "nearest" });
  };

  const hl = (text: string) => {
    const i = needle ? text.toLowerCase().indexOf(needle) : -1;
    if (i < 0) return text;
    return <>{text.slice(0, i)}<mark>{text.slice(i, i + needle.length)}</mark>{text.slice(i + needle.length)}</>;
  };

  let group = "";
  return (
    <div className="palette" id="palette" onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="pal-box" role="dialog" aria-modal="true" aria-label={t("命令面板")}>
        <label className="pal-in">
          <Ic name="search" /><span className="sr">{t("搜索")}</span>
          <input
            ref={inputRef}
            id="palInput"
            role="combobox"
            aria-expanded="true"
            aria-controls="palList"
            aria-autocomplete="list"
            aria-activedescendant={results.length ? `pal-${active}` : undefined}
            placeholder={t("搜索设备、共享文件夹、文件或设置…")}
            autoComplete="off"
            spellCheck={false}
            value={q}
            onChange={(event) => { setQ(event.target.value); setSel(0); }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") { event.preventDefault(); close(); }
              else if (event.key === "Tab") { event.preventDefault(); move(event.shiftKey ? -1 : 1); }
              else if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
              else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
              else if (event.key === "Enter") { event.preventDefault(); run(active); }
            }}
          />
        </label>
        <div className="pal-list" id="palList" role="listbox" aria-label={t("结果")} ref={listRef}>
          {results.length ? results.map((c, i) => {
            const head = c.g !== group ? <div className="pal-g" role="presentation">{t(c.g)}</div> : null;
            group = c.g;
            return (
              <div key={`${c.g}-${i}`} style={{ display: "contents" }}>
                {head}
                <button type="button" className="pal-item" role="option" tabIndex={-1} id={`pal-${i}`} aria-selected={i === active} onMouseMove={() => { if (i !== active) setSel(i); }} onClick={() => run(i)}>
                  <span className="pal-ic">{c.icon}</span>
                  <span className="pal-txt"><span className="pal-t">{hl(c.t)}</span>{c.s ? <span className="pal-s">{c.s}</span> : null}</span>
                </button>
              </div>
            );
          }) : (
            <div className="pal-empty"><strong>{t("没有找到「{q}」", { q: q.trim() })}</strong>{t("试试设备名、共享文件夹、文件名或设置项")}</div>
          )}
        </div>
        <footer className="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> {t("选择")}</span><span><kbd>↵</kbd> {t("打开")}</span><span><kbd>esc</kbd> {t("关闭")}</span></footer>
      </div>
    </div>
  );
}
